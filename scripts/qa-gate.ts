// file: scripts/qa-gate.ts
// Vendored verbatim from the web-design-architect skill (scripts/qa-gate.ts) so CI can run the studio gate.
/**
 * Studio QA gate (R-TIER-04): one command, exit 0 only when every check passes.
 *
 *   npx tsx scripts/qa-gate.ts --dir out --repo .            # serves ./out like Workers Static Assets
 *   npx tsx scripts/qa-gate.ts --url http://localhost:8787   # or test a running `wrangler dev`
 *
 * Flags: --dir <static export> | --url <base>; --repo <repo root> (default cwd); --config <path>
 *        (default <repo>/studio.config.json); --json <report path>; --no-lighthouse (Lighthouse rows
 *        become BLOCKED, so the gate still fails: use only while debugging).
 * Exit:  0 = GATE PASS, 1 = at least one FAIL or BLOCKED check, 2 = studio.config.json invalid (R-TIER-01).
 *
 * Assembled from the Phase 3 sources: tests/helpers/gate.ts (console, axe, CLS), tests/helpers/
 * reduced-motion-probe.ts, the inline probes of gpu-budget / scenes / reveal / typography / calculator
 * specs, and the qa-gate-run.xml matrix (375x812 + 1280x800, light + dark, no-preference + reduce).
 * Gaps filled per PHASE_4_HANDOFF.md section 2: LCP at 4x CPU via CDP (R-LAW-10), Lighthouse >= 90,
 * 375 target scan (R-MOBILE-02), scrollWidth (R-MOBILE-07), accent share (R-LAW-05), shadow tokens
 * (R-BAN-05), copy lint (R-LAW-12), JSON-LD mirror (R-CONV-09), /llms.txt (R-CONV-10).
 */
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

// ---------------------------------------------------------------------------------------------
// Thresholds. [VERIFIED] = stated in a Phase 3 dispatch template / blueprint. [INFERRED] values carry
// [MERGE_FROM_PHASE_2_ON_MAC]: confirm against 02-governing-rules/*.md when the Mac is back online.
// ---------------------------------------------------------------------------------------------
export const THRESHOLDS = {
  cls: 0.01, // [VERIFIED] R-TIER-04
  lcpMs: { 1: 1500, 2: 2500 } as Record<1 | 2, number>, // [VERIFIED] R-LAW-10 at 4x CPU
  cpuThrottle: 4, // [VERIFIED]
  lighthouse: 0.9, // [VERIFIED] all four categories
  tapMin: 44, // [VERIFIED] R-MOBILE-02
  tapPrimaryTier1: 48, // [VERIFIED] R-MOBILE-02 Tier 1 primary
  revealCapTier1: 3, // [VERIFIED] R-BAN-02
  revealShareTier2: 0.6, // [VERIFIED] R-BAN-02 Tier 2
  willChangeBudget: 32, // [VERIFIED] R-MOTION-09
  sceneCap: 3, // [VERIFIED] R-MOTION-06
  sceneCapCompact: 2, // [VERIFIED] R-MOBILE-09
  trackRatio: [1.5, 3.0] as const, // [VERIFIED] R-MOTION-07
  trackRatioCompact: 2.0, // [VERIFIED] R-MOBILE-09
  writesOutsideScenes: 5, // [VERIFIED] R-MOTION-06
  mediaBytes375: 5 * 1024 * 1024, // [VERIFIED] R-MOTION-13
  trackingDisplay: -0.022, // [VERIFIED] typography.spec.ts
  trackingDisplayCompact: -0.011, // [VERIFIED] R-TYPE-09
  trackingTolerance: 0.0011, // [VERIFIED]
  leadingDisplay: [0.85, 1.15] as const, // [VERIFIED]
  purposeMinChars: 12, // [VERIFIED] reduced-motion.spec.ts /.{12,}/
  accentShareMax: 0.15, // [INFERRED] [MERGE_FROM_PHASE_2_ON_MAC] R-LAW-05 accent budget: fold area share
  viewportMeta: "width=device-width, initial-scale=1, viewport-fit=cover", // [VERIFIED] R-MOBILE-06
} as const;

/** [INFERRED] [MERGE_FROM_PHASE_2_ON_MAC] R-LAW-12 copy lint: replace with the 06-conversion-and-trust.md list. */
export const COPY_BANNED: ReadonlyArray<RegExp> = [
  /\bsleek\b/i, /\bseamless(ly)?\b/i, /\bcutting[- ]edge\b/i, /\brevolutioni[sz]e|\brevolutionary\b/i,
  /\bgame[- ]chang(er|ing)\b/i, /\bnext[- ]level\b/i, /\bworld[- ]class\b/i, /\bbest[- ]in[- ]class\b/i,
  /\bunlock (your|the)\b/i, /\belevate your\b/i, /\bsupercharge\b/i, /\bsynerg(y|ies)\b/i,
  /\bclick here\b/i, /\blearn more\b/i, /\bl[o]rem\s+ipsum\b/i,
];

// ---------------------------------------------------------------------------------------------
// Detector registry: the self-test asserts every detector in scope fires on the broken fixtures.
// ---------------------------------------------------------------------------------------------
export type Scope = "config" | "common" | "tier1" | "tier2";
export const DETECTORS = {
  "config.tier": { rule: "R-TIER-01", scope: "config", check: "studio.config.json tier is 1 or 2" },
  "console.errors": { rule: "R-TIER-04", scope: "common", check: "console + hydration errors = 0" },
  "axe.violations": { rule: "R-TIER-04", scope: "common", check: "axe-core violations = 0" },
  cls: { rule: "R-TIER-04", scope: "common", check: "CLS < 0.01 (no input, no scroll)" },
  "lcp.time": { rule: "R-LAW-10", scope: "common", check: "LCP at 4x CPU under tier budget" },
  "lcp.static": { rule: "R-MOTION-10", scope: "common", check: "LCP element has no animation/transition" },
  lighthouse: { rule: "R-TIER-04", scope: "common", check: "Lighthouse perf/a11y/BP/SEO >= 90" },
  "headers.security": { rule: "R-TIER-05", scope: "common", check: "CSP (no external script hosts) + HSTS" },
  "parity.styleWrites": { rule: "R-LAW-09", scope: "common", check: "reduce: 0 style writes over 40-step scroll" },
  "parity.infinite": { rule: "R-LAW-09", scope: "common", check: "reduce: 0 running infinite animations" },
  "parity.video": { rule: "R-MOTION-11", scope: "common", check: "reduce: 0 playing video" },
  "parity.sceneStatic": { rule: "R-MOTION-12", scope: "common", check: "reduce: every scene shows its still, no sticky" },
  "parity.lenis": { rule: "R-MOTION-08", scope: "common", check: "reduce: html.lenis absent" },
  "reveal.noJs": { rule: "R-MOTION-05", scope: "common", check: "no-JS: every [data-reveal] visible" },
  "reveal.fold": { rule: "R-MOTION-10", scope: "common", check: "0 [data-reveal] in the first viewport" },
  "reveal.once": { rule: "R-MOTION-05", scope: "common", check: "reveals run once (down/up/down)" },
  "reveal.reduceFinal": { rule: "R-LAW-09", scope: "common", check: "reduce: reveals final on load, 0s transition" },
  "gpu.layoutKeyframes": { rule: "R-BAN-08", scope: "common", check: "0 animations on layout properties" },
  "gpu.promoted": { rule: "R-MOTION-09", scope: "common", check: "will-change promoted <= 32" },
  "gpu.scrubbedFilter": { rule: "R-MOTION-09", scope: "common", check: "0 scroll-linked filter animations" },
  "easing.keyword": { rule: "R-BAN-03", scope: "common", check: "0 keyword easings on running motion" },
  "type.band": { rule: "R-LAW-03", scope: "common", check: "display tracking band, leading 0.85-1.15, 1 weight" },
  "type.wrap": { rule: "R-TYPE-10", scope: "common", check: "h1-h3 balance, main p pretty" },
  "type.tension": { rule: "R-TYPE-04", scope: "common", check: "0 [data-tension-rejected]" },
  "mobile.targets": { rule: "R-MOBILE-02", scope: "common", check: "375: targets >= 44x44" },
  "mobile.scrollWidth": { rule: "R-MOBILE-07", scope: "common", check: "scrollWidth <= viewport width" },
  "mobile.viewportMeta": { rule: "R-MOBILE-06", scope: "common", check: "viewport meta exact (no zoom lock, R-BAN-09)" },
  "accent.share": { rule: "R-LAW-05", scope: "common", check: "accent fill <= 15% of the fold" },
  "shadow.tokens": { rule: "R-BAN-05", scope: "common", check: "box-shadow only from elevation tokens" },
  "copy.lint": { rule: "R-LAW-12", scope: "common", check: "0 banned hype/filler phrases" },
  "repo.determinism": { rule: "R-TIER-04", scope: "common", check: "no Math.random/Date.now/Intl/toLocaleString in render code" },
  "repo.scrollListener": { rule: "R-MOTION-08", scope: "common", check: "scroll listeners only in lib/scroll-engine.ts" },
  "repo.cssTokens": { rule: "R-COLOR-01", scope: "common", check: "CSS: no colour literals, raw durations or keyword easings outside tokens (R-BAN-03)" },
  "repo.hygiene": { rule: "R-TIER-04", scope: "common", check: ".gitignore covers .env* + .dev.vars, 0 tracked .env, 0 secret strings" },
  "tier1.scenes": { rule: "R-TIER-06", scope: "tier1", check: "Tier 1: [data-scene] = 0" },
  "tier1.reveals": { rule: "R-BAN-02", scope: "tier1", check: "Tier 1: [data-reveal] <= 3" },
  "tier1.autoplay": { rule: "R-TIER-06", scope: "tier1", check: "Tier 1: 0 video[autoplay]" },
  "tier1.smoothScroll": { rule: "R-TIER-06", scope: "tier1", check: "Tier 1: no JS smooth scroll (html.lenis)" },
  "tier1.thirdParty": { rule: "R-TIER-05", scope: "tier1", check: "Tier 1: 0 third-party scripts before load" },
  "tier1.primaryTarget": { rule: "R-MOBILE-02", scope: "tier1", check: "Tier 1, 375: primary CTA >= 48px" },
  "tier1.jsonld": { rule: "R-CONV-09", scope: "tier1", check: "LocalBusiness JSON-LD mirrors visible name/phone/city" },
  "tier1.llms": { rule: "R-CONV-10", scope: "tier1", check: "/llms.txt 200 text/plain with business name" },
  "tier2.sceneCount": { rule: "R-MOTION-06", scope: "tier2", check: "Tier 2: <= 3 scenes" },
  "tier2.scenePurpose": { rule: "R-MOTION-06", scope: "tier2", check: "Tier 2: every scene has a purpose (>= 12 chars)" },
  "tier2.trackDesktop": { rule: "R-MOTION-07", scope: "tier2", check: "1280: scene track 1.5-3.0 viewports" },
  "tier2.compact": { rule: "R-MOBILE-09", scope: "tier2", check: "375: <= 2 active scenes, track <= 2.0" },
  "tier2.writesOutside": { rule: "R-MOTION-06", scope: "tier2", check: "<= 5 style writes per element outside scenes" },
  "tier2.mediaBytes": { rule: "R-MOTION-13", scope: "tier2", check: "375: media bytes over full scroll <= 5MB" },
  "tier2.lenisLive": { rule: "R-LAW-09", scope: "tier2", check: "Lenis torn down live on switch to reduce" },
  "tier2.revealShare": { rule: "R-BAN-02", scope: "tier2", check: "<= 60% of sections share the reveal recipe" },
} as const satisfies Record<string, { rule: string; scope: Scope; check: string }>;
export type DetectorId = keyof typeof DETECTORS;

type Status = "PASS" | "FAIL" | "BLOCKED";
type Vp = "375" | "1280" | "all";
export interface Row { detector: DetectorId; rule: string; vp: Vp; ctx: string; value: string; threshold: string; status: Status }
export interface Report { tier: 1 | 2 | null; verdict: "PASS" | "FAIL"; failed: DetectorId[]; blocked: DetectorId[]; rows: Row[]; base: string; generatedBy: string }

const VIEWPORTS = [
  { vp: "375" as const, width: 375, height: 812 },
  { vp: "1280" as const, width: 1280, height: 800 },
];
const HYDRATION = /hydrat|#418|#423|#425|did not match/i;
/** tsx/esbuild keepNames wraps inner functions in __name(); page.evaluate serialises them, so define it in-page. */
const NAME_SHIM = { content: "globalThis.__name = globalThis.__name || ((f) => f);" };

// ---------------------------------------------------------------------------------------------
// CLI + config (R-TIER-01)
// ---------------------------------------------------------------------------------------------
function args(argv: string[]) {
  const get = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const repo = resolve(get("--repo") ?? process.cwd());
  return {
    dir: get("--dir") ? resolve(get("--dir") as string) : undefined,
    url: get("--url"),
    repo,
    config: resolve(get("--config") ?? join(repo, "studio.config.json")),
    json: get("--json") ? resolve(get("--json") as string) : undefined,
    lighthouse: !argv.includes("--no-lighthouse"),
  };
}

export function readConfig(path: string): { ok: true; tier: 1 | 2; tracking: string } | { ok: false; reason: string } {
  if (!existsSync(path)) return { ok: false, reason: `missing ${path}` };
  try {
    const c = JSON.parse(readFileSync(path, "utf8")) as { tier?: unknown; tracking?: unknown };
    if (c.tier !== 1 && c.tier !== 2) return { ok: false, reason: `tier must be 1 or 2, got ${JSON.stringify(c.tier)}` };
    const tracking = typeof c.tracking === "string" ? c.tracking : "constant";
    if (!["constant", "slide", "tension"].includes(tracking)) return { ok: false, reason: `tracking must be constant|slide|tension, got ${tracking}` };
    return { ok: true, tier: c.tier, tracking };
  } catch (e) {
    return { ok: false, reason: `unparseable: ${(e as Error).message}` };
  }
}

// ---------------------------------------------------------------------------------------------
// Static server that behaves like Workers Static Assets: public/_headers, auto-trailing-slash,
// 404-page. Lets the gate run with no wrangler; pass --url to test `wrangler dev` instead.
// ---------------------------------------------------------------------------------------------
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".avif": "image/avif", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff",
  ".webm": "video/webm", ".mp4": "video/mp4", ".xml": "application/xml", ".webmanifest": "application/manifest+json",
};

type HeaderRule = { pattern: RegExp; headers: Array<[string, string]> };
export function parseHeadersFile(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let cur: HeaderRule | null = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      const src = raw.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/:[A-Za-z]\w*/g, "[^/]+");
      cur = { pattern: new RegExp(`^${src}$`), headers: [] };
      rules.push(cur);
    } else if (cur) {
      const i = raw.indexOf(":");
      if (i > 0) cur.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
    }
  }
  return rules;
}

function serveStatic(root: string): Promise<{ server: Server; base: string }> {
  const rules = existsSync(join(root, "_headers")) ? parseHeadersFile(readFileSync(join(root, "_headers"), "utf8")) : [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    let pathname = decodeURIComponent(url.pathname);
    const send = (status: number, file: string | null, extra: Record<string, string> = {}) => {
      const headers: Record<string, string> = {};
      for (const r of rules) if (r.pattern.test(pathname)) for (const [k, v] of r.headers) headers[k] = v;
      Object.assign(headers, extra);
      if (file) {
        const body = readFileSync(file);
        headers["Content-Type"] ??= MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
        headers["Content-Length"] = String(body.length);
        res.writeHead(status, headers);
        res.end(req.method === "HEAD" ? undefined : body);
      } else {
        res.writeHead(status, headers);
        res.end();
      }
    };
    const abs = normalize(join(root, pathname));
    if (!abs.startsWith(root)) return send(400, null);
    const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
    if (pathname.endsWith("/") && isFile(join(abs, "index.html"))) return send(200, join(abs, "index.html"));
    if (isFile(abs) && !pathname.endsWith("/")) {
      if (pathname.endsWith("/index.html")) return send(308, null, { Location: pathname.slice(0, -10) });
      return send(200, abs);
    }
    if (!pathname.endsWith("/") && isFile(join(abs, "index.html"))) return send(308, null, { Location: `${pathname}/${url.search}` });
    if (isFile(`${abs}.html`)) return send(200, `${abs}.html`);
    pathname = "/404.html";
    const nf = join(root, "404.html");
    return isFile(nf) ? send(404, nf) : send(404, null);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })));
}

// ---------------------------------------------------------------------------------------------
// Recorder
// ---------------------------------------------------------------------------------------------
const rows: Row[] = [];
function rec(detector: DetectorId, vp: Vp, ctx: string, pass: boolean | "blocked", value: string, threshold: string) {
  rows.push({ detector, rule: DETECTORS[detector].rule, vp, ctx, value, threshold, status: pass === "blocked" ? "BLOCKED" : pass ? "PASS" : "FAIL" });
}

// ---------------------------------------------------------------------------------------------
// In-page probes (serialised by page.evaluate; keep them self-contained)
// ---------------------------------------------------------------------------------------------
const INIT_SCRIPT = () => {
  const w = window as unknown as { __cls: number; __lcp: Array<{ t: number; el: Element | null }>; __runs: Map<Element, number>; __played: Set<EventTarget> };
  w.__played = new Set();
  // Media events do not bubble, but a capturing listener on document sees them: any video that ever
  // started counts, even if Chrome later pauses it offscreen (hardens the Phase 3 end-of-scroll check).
  document.addEventListener("playing", (e) => { if (e.target instanceof HTMLVideoElement) w.__played.add(e.target); }, true);
  w.__cls = 0;
  w.__lcp = [];
  w.__runs = new Map();
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const s = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!s.hadRecentInput) w.__cls += s.value;
    }
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const l = e as PerformanceEntry & { element?: Element | null; renderTime?: number; loadTime?: number };
      w.__lcp.push({ t: l.renderTime || l.loadTime || l.startTime, el: l.element ?? null });
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  document.addEventListener("transitionrun", (e) => {
    const te = e as TransitionEvent;
    const t = te.target as Element;
    if (te.propertyName === "opacity" && t.hasAttribute?.("data-reveal")) w.__runs.set(t, (w.__runs.get(t) ?? 0) + 1);
  }, true);
};

type StaticAudit = {
  type: { offenders: string[]; weights: string[]; tension: number; wrap: string[] };
  targets: string[]; primaryMin: number | null; scrollWidth: number; innerWidth: number; viewportMeta: string | null;
  accent: { defined: boolean; share: number }; shadows: string[]; copy: string;
  jsonld: unknown[]; visibleText: string; tels: string[];
  reveals: { total: number; inFold: number }; scenes: number; autoplay: number; lenis: boolean; easing: string[];
  sections: { total: number; withReveal: number };
};

function staticAudit(o: { width: number; tracking: string }): StaticAudit {
  const vis = (el: Element) => {
    const r = el.getBoundingClientRect();
    const he = el as HTMLElement;
    return r.width > 2 && r.height > 2 && (typeof he.checkVisibility !== "function" || he.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }));
  };
  const sel = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${Array.from(el.classList).slice(0, 2).join(".")}` : ""}`;
  const all = Array.from(document.querySelectorAll<HTMLElement>("body *"));

  // Typography bands (R-LAW-03, R-TYPE-02/09/10, R-TYPE-04)
  const disp = Array.from(document.querySelectorAll<HTMLElement>(".t-display-xl, .t-display, .t-section, .t-title")).filter((el) => !el.classList.contains("t-tension"));
  const expected = o.width <= 640 ? -0.011 : -0.022;
  const offenders: string[] = [];
  for (const el of disp) {
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    const track = (parseFloat(cs.letterSpacing) || 0) / size;
    const lead = parseFloat(cs.lineHeight) / size;
    const bad = (o.tracking !== "slide" && Math.abs(track - expected) > 0.0011) || !(lead >= 0.85 && lead <= 1.15);
    if (bad) offenders.push(`${sel(el)} track=${track.toFixed(4)} lead=${Number.isFinite(lead) ? lead.toFixed(2) : "normal"}`);
  }
  const weights = Array.from(new Set(disp.map((el) => getComputedStyle(el).fontWeight)));
  const wrap: string[] = [];
  const tw = (el: Element) => { const cs = getComputedStyle(el); return `${cs.getPropertyValue("text-wrap-style")} ${cs.getPropertyValue("text-wrap")}`; };
  for (const el of Array.from(document.querySelectorAll("h1, h2, h3"))) if (!/balance/.test(tw(el))) wrap.push(sel(el));
  for (const el of Array.from(document.querySelectorAll("main p"))) if (!/pretty|balance/.test(tw(el))) wrap.push(sel(el));
  const tension = document.querySelectorAll("[data-tension-rejected]").length;

  // Touch targets (R-MOBILE-02): WCAG inline-link exception for links inside running text
  const targets: string[] = [];
  let primaryMin: number | null = null;
  if (o.width <= 640) {
    const q = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(q))) {
      if (el.tabIndex < 0 || el.closest('[aria-hidden="true"]') || !vis(el)) continue;
      if (el.tagName === "A" && el.parentElement && /^(P|LI|SPAN|SMALL|BLOCKQUOTE)$/.test(el.parentElement.tagName) && (el.parentElement.textContent ?? "").trim().length > (el.textContent ?? "").trim().length + 1) continue;
      const box = (el as HTMLInputElement).type === "radio" || (el as HTMLInputElement).type === "checkbox" ? el.closest("label") ?? el : el;
      const r = box.getBoundingClientRect();
      if (Math.min(r.width, r.height) < 44 - 0.5) targets.push(`${sel(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const prim = Array.from(document.querySelectorAll<HTMLElement>('[data-cta="primary"]')).filter(vis).map((e) => e.getBoundingClientRect().height);
    primaryMin = prim.length ? Math.min(...prim) : null;
  }

  // Accent share in the fold (R-LAW-05)
  const rootCs = getComputedStyle(document.documentElement);
  const accentDefined = rootCs.getPropertyValue("--accent").trim() !== "";
  const probe = document.createElement("div");
  probe.style.color = "var(--accent)";
  document.body.appendChild(probe);
  const accent = getComputedStyle(probe).color;
  let area = 0;
  for (const el of all) {
    if (!vis(el)) continue;
    if (getComputedStyle(el).backgroundColor !== accent) continue;
    if (el.parentElement && getComputedStyle(el.parentElement).backgroundColor === accent) continue;
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    area += w * h;
  }

  // Shadow tokens (R-BAN-05)
  const names = new Set<string>();
  const walk = (list: CSSRuleList) => {
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSStyleRule && /:root/.test(rule.selectorText)) {
        for (const p of Array.from(rule.style)) if (/^--(elevation|shadow|focus-ring)/.test(p)) names.add(p);
      } else if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
    }
  };
  for (const s of Array.from(document.styleSheets)) { try { walk(s.cssRules); } catch { /* cross-origin sheet */ } }
  const allowed = new Set<string>(["none"]);
  for (const n of names) { probe.style.boxShadow = `var(${n})`; allowed.add(getComputedStyle(probe).boxShadow); }
  probe.remove();
  const shadows = all.filter((el) => { const b = getComputedStyle(el).boxShadow; return b !== "none" && !allowed.has(b); }).slice(0, 10).map((el) => `${sel(el)} ${getComputedStyle(el).boxShadow.slice(0, 60)}`);

  // Running-motion easing (R-BAN-03): tokens resolve to cubic-bezier(); a bare keyword means an untokened curve.
  const split = (v: string) => { const out: string[] = []; let d = 0, cur = ""; for (const ch of v) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += ch; } out.push(cur.trim()); return out; };
  const KW = /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/;
  const easing: string[] = [];
  for (const el of all) {
    const cs = getComputedStyle(el);
    const durs = split(cs.transitionDuration), fns = split(cs.transitionTimingFunction);
    durs.forEach((d, i) => { if (parseFloat(d) > 0 && KW.test(fns[i % fns.length] ?? "")) easing.push(`${sel(el)} transition ${fns[i % fns.length]}`); });
    if (cs.animationName !== "none") {
      const ad = split(cs.animationDuration), af = split(cs.animationTimingFunction), at = split(cs.getPropertyValue("animation-timeline") || "auto");
      ad.forEach((d, i) => { if (parseFloat(d) > 0 && (at[i % at.length] ?? "auto") === "auto" && KW.test(af[i % af.length] ?? "")) easing.push(`${sel(el)} animation ${af[i % af.length]}`); });
    }
  }

  // Sections sharing the reveal recipe (Tier 2 R-BAN-02)
  const sections = Array.from(document.querySelectorAll("main section")).filter((s) => !s.parentElement?.closest("section"));

  const reveals = Array.from(document.querySelectorAll("[data-reveal]"));
  return {
    type: { offenders, weights, tension, wrap },
    targets, primaryMin,
    scrollWidth: document.documentElement.scrollWidth, innerWidth,
    viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? null,
    accent: { defined: accentDefined, share: area / (innerWidth * innerHeight) },
    shadows,
    copy: [document.title, document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "", document.body.innerText, ...Array.from(document.images).map((i) => i.alt)].join("\n"),
    jsonld: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => { try { return JSON.parse(s.textContent ?? ""); } catch { return { __invalid: true }; } }),
    visibleText: document.body.innerText,
    tels: Array.from(document.querySelectorAll('a[href^="tel:"]')).map((a) => (a.getAttribute("href") ?? "").slice(4)),
    reveals: { total: reveals.length, inFold: reveals.filter((x) => x.getBoundingClientRect().top < innerHeight).length },
    scenes: document.querySelectorAll("[data-scene]").length,
    autoplay: document.querySelectorAll("video[autoplay]").length,
    lenis: document.documentElement.classList.contains("lenis"),
    easing: easing.slice(0, 10),
    sections: { total: sections.length, withReveal: sections.filter((s) => s.matches("[data-reveal]") || s.querySelector("[data-reveal]")).length },
  };
}

const SCENE_STATS = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-scene]")).map((s) => {
    const motion = s.querySelector<HTMLElement>("[data-scene-motion]");
    const still = s.querySelector<HTMLElement>("[data-scene-static]");
    const stage = s.querySelector<HTMLElement>("[data-scene-stage]");
    const shown = (el: HTMLElement | null) => !!el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0;
    return {
      purpose: s.dataset.scenePurpose ?? "",
      ratio: s.offsetHeight / innerHeight,
      active: shown(motion),
      stillShown: shown(still),
      hasStill: !!still,
      sticky: !!stage && getComputedStyle(stage).position === "sticky",
    };
  });

const GPU_AUDIT = () => {
  const LAYOUT = /^(width|height|top|right|bottom|left|inset|margin|padding|gridTemplate|fontSize|blockSize|inlineSize)/;
  const promoted = Array.from(document.querySelectorAll("*")).filter((el) => getComputedStyle(el).willChange !== "auto").length;
  const offenders: string[] = [];
  let scrubbedFilter = 0;
  for (const a of document.getAnimations()) {
    const fx = a.effect as KeyframeEffect | null;
    if (!fx) continue;
    const keys = new Set(fx.getKeyframes().flatMap((k) => Object.keys(k)));
    keys.forEach((k) => { if (LAYOUT.test(k)) offenders.push(`${k} on ${(fx.target as Element | null)?.tagName ?? "?"}`); });
    if (a.timeline && a.timeline !== document.timeline && keys.has("filter")) scrubbedFilter++;
  }
  return { promoted, offenders, scrubbedFilter };
};

async function wheelThrough(page: Page, steps: number, dy: number, pause = 16) {
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy); await page.waitForTimeout(pause); }
}

async function probeParity(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __writes: number };
    w.__writes = 0;
    new MutationObserver((m) => { w.__writes += m.length; }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["style"] });
  });
  const height = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  await page.mouse.move(20, 20);
  await wheelThrough(page, 40, Math.max(1, Math.ceil(height / 40)));
  return page.evaluate(() => ({
    styleWrites: (window as unknown as { __writes: number }).__writes,
    infiniteRunning: document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity && a.playState === "running").length,
    playingVideos: Math.max(
      Array.from(document.querySelectorAll("video")).filter((v) => !v.paused).length,
      (window as unknown as { __played?: Set<EventTarget> }).__played?.size ?? 0,
    ),
  }));
}

// ---------------------------------------------------------------------------------------------
// Context runner: 2 viewports x 2 colour schemes x 2 motion preferences
// ---------------------------------------------------------------------------------------------
async function openPage(ctx: BrowserContext, base: string) {
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || (m.type() === "warning" && HYDRATION.test(m.text()))) errors.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await page.addInitScript(NAME_SHIM);
  await page.addInitScript(INIT_SCRIPT);
  const res = await page.goto(`${base}/`, { waitUntil: "networkidle", timeout: 45_000 });
  await page.waitForTimeout(300);
  return { page, errors, res };
}

async function runContexts(browser: Browser, base: string, tier: 1 | 2, tracking: string) {
  for (const v of VIEWPORTS) {
    for (const scheme of ["light", "dark"] as const) {
      for (const motion of ["no-preference", "reduce"] as const) {
        const label = `${scheme}/${motion}`;
        const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, colorScheme: scheme, reducedMotion: motion });
        const thirdParty: string[] = [];
        let loaded = false;
        const media: Array<Promise<number>> = [];
        ctx.on("request", (r) => { if (!loaded && r.resourceType() === "script" && new URL(r.url()).origin !== new URL(base).origin) thirdParty.push(r.url()); });
        ctx.on("response", (r) => {
          const t = r.request().resourceType();
          if (t !== "image" && t !== "media") return;
          const len = r.headers()["content-length"];
          media.push(len ? Promise.resolve(Number(len)) : r.body().then((b) => b.length, () => 0));
        });
        const { page, errors, res } = await openPage(ctx, base);
        loaded = true;

        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        rec("cls", v.vp, label, cls < THRESHOLDS.cls, cls.toFixed(4), "< 0.01");
        const axe = await new AxeBuilder({ page }).analyze();
        rec("axe.violations", v.vp, label, axe.violations.length === 0, axe.violations.length ? axe.violations.map((x) => `${x.id}(${x.nodes.length})`).join(" ") : "0", "0");

        if (scheme === "light" && motion === "no-preference") {
          if (v.vp === "1280" && res) {
            const h = res.headers();
            const csp = h["content-security-policy"] ?? "";
            const scriptSrc = /script-src([^;]*)/.exec(csp)?.[1]?.trim().split(/\s+/) ?? [];
            const externalScript = scriptSrc.filter((t) => !/^'(self|unsafe-inline|strict-dynamic|nonce-[^']+|sha(256|384|512)-[^']+)'$/.test(t));
            const okH = !!h["strict-transport-security"]?.includes("max-age=") && csp.includes("object-src 'none'") && scriptSrc.length > 0 && externalScript.length === 0;
            rec("headers.security", "all", label, okH, okH ? "CSP+HSTS ok" : `hsts=${h["strict-transport-security"] ? "yes" : "no"} csp=${csp ? "yes" : "no"} ext=${externalScript.join(" ")}`, "CSP object-src 'none', 0 script hosts, HSTS");
          }
          const a = await page.evaluate(staticAudit, { width: v.width, tracking });
          rec("type.band", v.vp, label, a.type.offenders.length === 0 && a.type.weights.length <= 1, a.type.offenders.length || a.type.weights.length > 1 ? `${a.type.offenders.slice(0, 3).join("; ")} weights=${a.type.weights.join("/")}` : "ok", "track -0.022em (-0.011em <= 640px), lead 0.85-1.15, 1 weight");
          rec("type.wrap", v.vp, label, a.type.wrap.length === 0, a.type.wrap.length ? a.type.wrap.slice(0, 4).join(" ") : "ok", "balance / pretty");
          rec("type.tension", v.vp, label, a.type.tension === 0, String(a.type.tension), "0");
          rec("mobile.scrollWidth", v.vp, label, a.scrollWidth <= v.width, `${a.scrollWidth}/${v.width}`, "<= viewport width");
          if (v.vp === "375") {
            rec("mobile.targets", "375", label, a.targets.length === 0, a.targets.length ? a.targets.slice(0, 4).join("; ") : "0 under 44px", ">= 44x44");
            if (tier === 1) rec("tier1.primaryTarget", "375", label, a.primaryMin !== null && a.primaryMin >= THRESHOLDS.tapPrimaryTier1, a.primaryMin === null ? "no [data-cta=primary]" : `${a.primaryMin}px`, ">= 48px");
          }
          if (v.vp === "1280") {
            rec("mobile.viewportMeta", "all", label, a.viewportMeta === THRESHOLDS.viewportMeta, a.viewportMeta ?? "(none)", THRESHOLDS.viewportMeta);
            const hits = COPY_BANNED.filter((r) => r.test(a.copy)).map((r) => (a.copy.match(r) ?? [""])[0]);
            rec("copy.lint", "all", label, hits.length === 0, hits.length ? hits.join(", ") : "0", "0 banned phrases");
            if (tier === 1) {
              const verdict = jsonLdMirror(a.jsonld, a.visibleText, a.tels);
              rec("tier1.jsonld", "all", label, verdict.ok, verdict.detail, "name + telephone (+ locality) mirror the page");
              const llms = await fetch(`${base}/llms.txt`).catch(() => null);
              const body = llms && llms.ok ? await llms.text() : "";
              const okL = !!llms && llms.status === 200 && /text\/plain/.test(llms.headers.get("content-type") ?? "") && body.length > 40 && (!verdict.name || body.includes(verdict.name));
              rec("tier1.llms", "all", label, okL, llms ? `${llms.status} ${llms.headers.get("content-type") ?? ""} ${body.length}B` : "fetch failed", "200 text/plain, names the business");
            }
          }
          rec("accent.share", v.vp, label, a.accent.defined && a.accent.share <= THRESHOLDS.accentShareMax, a.accent.defined ? `${(a.accent.share * 100).toFixed(1)}%` : "--accent undefined", "<= 15% [INFERRED]");
          rec("shadow.tokens", v.vp, label, a.shadows.length === 0, a.shadows.length ? a.shadows.slice(0, 2).join("; ") : "0", "elevation tokens only");
          rec("easing.keyword", v.vp, label, a.easing.length === 0, a.easing.length ? a.easing.slice(0, 3).join("; ") : "0", "0 keyword curves");
          rec("reveal.fold", v.vp, label, a.reveals.inFold === 0, String(a.reveals.inFold), "0");
          if (tier === 1) {
            rec("tier1.reveals", v.vp, label, a.reveals.total <= THRESHOLDS.revealCapTier1, String(a.reveals.total), "<= 3");
            rec("tier1.scenes", v.vp, label, a.scenes === 0, String(a.scenes), "0");
            rec("tier1.autoplay", v.vp, label, a.autoplay === 0, String(a.autoplay), "0");
            rec("tier1.smoothScroll", v.vp, label, !a.lenis, a.lenis ? "html.lenis present" : "native", "native scroll");
            rec("tier1.thirdParty", v.vp, label, thirdParty.length === 0, thirdParty.length ? thirdParty.slice(0, 2).join(" ") : "0", "0 before load");
          } else {
            const share = a.sections.total >= 3 ? a.sections.withReveal / a.sections.total : 0;
            rec("tier2.revealShare", v.vp, label, share <= THRESHOLDS.revealShareTier2, `${a.sections.withReveal}/${a.sections.total}`, "<= 60%");
            const stats = await page.evaluate(SCENE_STATS);
            if (v.vp === "1280") {
              rec("tier2.sceneCount", "1280", label, stats.length <= THRESHOLDS.sceneCap, String(stats.length), "<= 3");
              const noPurpose = stats.filter((s) => s.purpose.length < THRESHOLDS.purposeMinChars);
              rec("tier2.scenePurpose", "1280", label, noPurpose.length === 0, noPurpose.length ? `${noPurpose.length} scene(s) without purpose` : "ok", ">= 12 chars");
              const badTrack = stats.filter((s) => s.ratio < THRESHOLDS.trackRatio[0] || s.ratio > THRESHOLDS.trackRatio[1]);
              rec("tier2.trackDesktop", "1280", label, badTrack.length === 0, stats.map((s) => s.ratio.toFixed(2)).join(",") || "no scenes", "1.5-3.0");
            } else {
              const active = stats.filter((s) => s.active);
              const ok = active.length <= THRESHOLDS.sceneCapCompact && active.every((s) => s.ratio <= THRESHOLDS.trackRatioCompact);
              rec("tier2.compact", "375", label, ok, `${active.length} active, tracks ${active.map((s) => s.ratio.toFixed(2)).join(",") || "-"}`, "<= 2 active, <= 2.0");
            }
          }

          // Scroll-dependent checks
          await page.mouse.move(20, 20);
          if (tier === 2 && v.vp === "1280") {
            await page.evaluate(() => {
              const w = window as unknown as { __out: Map<Element, number> };
              w.__out = new Map();
              new MutationObserver((list) => { for (const m of list) { const el = m.target as Element; if (!el.closest("[data-scene]")) w.__out.set(el, (w.__out.get(el) ?? 0) + 1); } })
                .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["style"] });
            });
            await wheelThrough(page, 40, 200);
            const max = await page.evaluate(() => Math.max(0, ...(window as unknown as { __out: Map<Element, number> }).__out.values()));
            rec("tier2.writesOutside", "1280", label, max <= THRESHOLDS.writesOutsideScenes, String(max), "<= 5");
            await page.evaluate(() => scrollTo(0, 0));
            await page.waitForTimeout(300);
          }
          for (const dir of [1, -1, 1]) { await wheelThrough(page, 15, dir * v.height, 30); await page.waitForTimeout(700); }
          const runs = await page.evaluate(() => Array.from((window as unknown as { __runs: Map<Element, number> }).__runs.values()));
          rec("reveal.once", v.vp, label, runs.every((r) => r <= 1), runs.length ? `max ${Math.max(...runs)} run(s)` : "no reveal transitions", "<= 1 per element");
          const gpu = await page.evaluate(GPU_AUDIT);
          rec("gpu.promoted", v.vp, label, gpu.promoted <= THRESHOLDS.willChangeBudget, String(gpu.promoted), "<= 32");
          rec("gpu.layoutKeyframes", v.vp, label, gpu.offenders.length === 0, gpu.offenders.length ? gpu.offenders.slice(0, 3).join(", ") : "0", "0");
          rec("gpu.scrubbedFilter", v.vp, label, gpu.scrubbedFilter === 0, String(gpu.scrubbedFilter), "0");
          const mediaBytes = (await Promise.all(media)).reduce((x, y) => x + y, 0);
          if (tier === 2 && v.vp === "375") rec("tier2.mediaBytes", "375", label, mediaBytes <= THRESHOLDS.mediaBytes375, mediaBytes < 1048576 ? `${(mediaBytes / 1024).toFixed(1)}KB` : `${(mediaBytes / 1048576).toFixed(2)}MB`, "<= 5MB");
          if (tier === 2 && v.vp === "1280") {
            const before = await page.evaluate(() => document.documentElement.classList.contains("lenis"));
            if (before) {
              await page.emulateMedia({ reducedMotion: "reduce" });
              await page.waitForTimeout(400);
            }
            const after = await page.evaluate(() => document.documentElement.classList.contains("lenis"));
            rec("tier2.lenisLive", "1280", label, !after, before ? (after ? "html.lenis survived switch to reduce" : "removed live") : "Lenis not used", "removed on switch");
          }
        }

        if (motion === "reduce" && scheme === "light") {
          const rf = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]")).map((x) => [getComputedStyle(x).opacity, getComputedStyle(x).transitionDuration]));
          const badRf = rf.filter(([op, d]) => op !== "1" || !(d ?? "").split(",").every((s) => parseFloat(s) === 0));
          rec("reveal.reduceFinal", v.vp, label, badRf.length === 0, badRf.length ? `${badRf.length} not final` : `${rf.length} final`, "opacity 1, 0s");
          const stats = await page.evaluate(SCENE_STATS);
          const badScene = stats.filter((s) => !s.hasStill || !s.stillShown || s.active || s.sticky || s.purpose.length < THRESHOLDS.purposeMinChars);
          rec("parity.sceneStatic", v.vp, label, badScene.length === 0, stats.length ? `${stats.length - badScene.length}/${stats.length} scenes static` : "no scenes", "still shown, motion hidden, 0 sticky");
          const lenis = await page.evaluate(() => document.documentElement.classList.contains("lenis"));
          rec("parity.lenis", v.vp, label, !lenis, lenis ? "html.lenis present" : "absent", "absent");
          const p = await probeParity(page);
          rec("parity.styleWrites", v.vp, label, p.styleWrites === 0, String(p.styleWrites), "0");
          rec("parity.infinite", v.vp, label, p.infiniteRunning === 0, String(p.infiniteRunning), "0");
          rec("parity.video", v.vp, label, p.playingVideos === 0, String(p.playingVideos), "0");
        }

        await page.waitForTimeout(100);
        rec("console.errors", v.vp, label, errors.length === 0, errors.length ? `${errors.length}: ${errors[0]}` : "0", "0");
        await ctx.close();
      }
    }
    // No-JS visitors see every reveal (R-MOTION-05)
    const nojs = await browser.newContext({ viewport: { width: v.width, height: v.height }, javaScriptEnabled: false });
    const np = await nojs.newPage();
    await np.goto(`${base}/`, { waitUntil: "load" });
    const op = await np.locator("[data-reveal]").evaluateAll((n) => n.map((x) => getComputedStyle(x).opacity));
    rec("reveal.noJs", v.vp, "no-js", op.every((o) => o === "1"), op.length ? `${op.filter((o) => o !== "1").length}/${op.length} hidden` : "no reveals", "all visible");
    await nojs.close();
  }
}

export function jsonLdMirror(blocks: unknown[], visible: string, tels: string[]): { ok: boolean; detail: string; name?: string } {
  const flat: Array<Record<string, unknown>> = [];
  const push = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(push);
    else if (x && typeof x === "object") { const o = x as Record<string, unknown>; if (o["@graph"]) push(o["@graph"]); flat.push(o); }
  };
  blocks.forEach(push);
  if (flat.some((o) => o.__invalid)) return { ok: false, detail: "invalid JSON-LD" };
  const biz = flat.find((o) => typeof o.name === "string" && typeof o.telephone === "string");
  if (!biz) return { ok: false, detail: "no LocalBusiness with name + telephone" };
  const name = biz.name as string;
  const digits = (s: string) => s.replace(/\D/g, "");
  const issues: string[] = [];
  if (!visible.toLowerCase().includes(name.toLowerCase())) issues.push("name not visible");
  if (!tels.some((t) => digits(t) === digits(biz.telephone as string))) issues.push(`telephone ${String(biz.telephone)} not in any tel: link`);
  const loc = (biz.address as Record<string, unknown> | undefined)?.addressLocality;
  if (typeof loc === "string" && !visible.includes(loc)) issues.push(`locality ${loc} not visible`);
  return { ok: issues.length === 0, detail: issues.length ? issues.join("; ") : `${String(biz["@type"] ?? "Thing")} "${name}" mirrors page`, name };
}

// ---------------------------------------------------------------------------------------------
// LCP at 4x CPU via CDP (R-LAW-10) + LCP element static (R-MOTION-10)
// ---------------------------------------------------------------------------------------------
async function runLcp(browser: Browser, base: string, tier: 1 | 2) {
  for (const v of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, colorScheme: "light", reducedMotion: "no-preference" });
    const page = await ctx.newPage();
    await page.addInitScript(NAME_SHIM);
    await page.addInitScript(INIT_SCRIPT);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: THRESHOLDS.cpuThrottle });
    await page.goto(`${base}/`, { waitUntil: "load", timeout: 60_000 });
    await page.waitForTimeout(3500);
    const r = await page.evaluate(() => {
      const list = (window as unknown as { __lcp: Array<{ t: number; el: Element | null }> }).__lcp;
      const last = list[list.length - 1];
      if (!last) return null;
      const el = last.el;
      let animated = 0, opacity = "1", transitions: string[] = [];
      if (el && el.isConnected) {
        const cs = getComputedStyle(el);
        animated = el.getAnimations().length;
        opacity = cs.opacity;
        const props = cs.transitionProperty.split(",").map((s) => s.trim());
        const durs = cs.transitionDuration.split(",").map((s) => parseFloat(s));
        transitions = props.filter((p, i) => (durs[i % durs.length] ?? 0) > 0 && /^(opacity|transform|filter|all|translate|scale|rotate)$/.test(p));
        if (cs.animationName !== "none") animated = Math.max(animated, 1);
      }
      return { t: last.t, tag: el ? el.tagName.toLowerCase() : "?", animated, opacity, transitions };
    });
    await ctx.close();
    if (!r) { rec("lcp.time", v.vp, "4x CPU", false, "no LCP entry", `< ${THRESHOLDS.lcpMs[tier]}ms`); continue; }
    rec("lcp.time", v.vp, "4x CPU", r.t < THRESHOLDS.lcpMs[tier], `${Math.round(r.t)}ms <${r.tag}>`, `< ${THRESHOLDS.lcpMs[tier]}ms`);
    const okS = r.animated === 0 && r.opacity === "1" && r.transitions.length === 0;
    rec("lcp.static", v.vp, "4x CPU", okS, okS ? `<${r.tag}> static` : `<${r.tag}> anim=${r.animated} opacity=${r.opacity} transition=${r.transitions.join("/")}`, "0 animations, opacity 1, no motion transition");
  }
}

// ---------------------------------------------------------------------------------------------
// Lighthouse >= 90 in all four categories at 375 (mobile, 4x CPU) and 1280 (desktop)
// ---------------------------------------------------------------------------------------------
async function runLighthouse(base: string, enabled: boolean) {
  if (!enabled) {
    for (const v of VIEWPORTS) rec("lighthouse", v.vp, "skipped", "blocked", "--no-lighthouse", ">= 90 x4");
    return;
  }
  const { default: lighthouse } = await import("lighthouse");
  const { default: desktopConfig } = await import("lighthouse/core/config/desktop-config.js");
  const port = 9300 + Math.floor((process.pid % 600));
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`] });
  try {
    for (const v of VIEWPORTS) {
      const config = v.vp === "375"
        ? { extends: "lighthouse:default", settings: { formFactor: "mobile" as const, screenEmulation: { mobile: true, width: 375, height: 812, deviceScaleFactor: 2, disabled: false }, throttling: { rttMs: 150, throughputKbps: 1638.4, requestLatencyMs: 562.5, downloadThroughputKbps: 1474.56, uploadThroughputKbps: 675, cpuSlowdownMultiplier: THRESHOLDS.cpuThrottle } } }
        : { ...desktopConfig, settings: { ...desktopConfig.settings, screenEmulation: { mobile: false, width: 1280, height: 800, deviceScaleFactor: 1, disabled: false } } };
      const result = await lighthouse(`${base}/`, { port, output: "json", logLevel: "error", onlyCategories: ["performance", "accessibility", "best-practices", "seo"] }, config);
      const cats = result?.lhr.categories ?? {};
      const scores = Object.fromEntries(Object.entries(cats).map(([k, c]) => [k, Math.round((c.score ?? 0) * 100)]));
      const ok = Object.keys(scores).length === 4 && Object.values(scores).every((s) => s >= THRESHOLDS.lighthouse * 100);
      rec("lighthouse", v.vp, v.vp === "375" ? "mobile 4x CPU" : "desktop", ok, `P${scores.performance} A${scores.accessibility} BP${scores["best-practices"]} SEO${scores.seo}`, ">= 90 x4");
    }
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Repo scans (static): determinism, scroll listeners, CSS tokens, hygiene
// ---------------------------------------------------------------------------------------------
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".next", "out", ".git", ".wrangler", "playwright-report", "test-results"].includes(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (s.size < 512 * 1024) out.push(p);
  }
  return out;
}
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

function runRepo(repo: string) {
  const files = walk(repo);
  const rel = (p: string) => relative(repo, p).split(sep).join("/");
  const code = files.filter((p) => /\.(tsx?|jsx?|mjs)$/.test(p) && /^(app|components|lib)\//.test(rel(p)) && !/\.(test|spec)\./.test(p));

  const DET = [/\bMath\.random\s*\(/, /\bDate\.now\s*\(/, /\.toLocaleString\s*\(/, /\bIntl\./, /new Date\(\s*\)/, /\bcrypto\.randomUUID\s*\(/];
  const det = code.flatMap((p) => { const s = stripComments(readFileSync(p, "utf8")); return DET.filter((r) => r.test(s)).map((r) => `${rel(p)} ${r.source.replace(/\\[sb(]|\\/g, "")}`); });
  rec("repo.determinism", "all", "static", det.length === 0, det.length ? det.slice(0, 3).join("; ") : `${code.length} files clean`, "0 hits");

  const scroll = code.filter((p) => rel(p) !== "lib/scroll-engine.ts" && /addEventListener\(\s*["'`]scroll["'`]/.test(stripComments(readFileSync(p, "utf8")))).map(rel);
  rec("repo.scrollListener", "all", "static", scroll.length === 0, scroll.length ? scroll.join(", ") : "0", "only lib/scroll-engine.ts");

  const css = files.filter((p) => p.endsWith(".css") && !/tokens\.css$/.test(p) && /^(app|styles|components)\//.test(rel(p)));
  const cssHits: string[] = [];
  for (const p of css) {
    const scrollFile = p.endsWith(".scroll.css");
    const src = stripComments(readFileSync(p, "utf8"));
    for (const m of src.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)[;}]/gi)) {
      const prop = (m[1] ?? "").toLowerCase(), val = m[2] ?? "";
      if (/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i.test(val)) cssHits.push(`${rel(p)} colour literal in ${prop}`);
      if (/^(transition|animation)(-duration|-delay)?$/.test(prop) && /(?<![-\w.(,])(?!0+(\.0+)?m?s\b)\d*\.?\d+m?s\b/.test(val)) cssHits.push(`${rel(p)} raw time in ${prop}`);
      if (/^(transition|animation)(-timing-function)?$/.test(prop) && (scrollFile ? /(?<![-\w])(ease|ease-in|ease-out|ease-in-out|step-start|step-end)(?![-\w(])/ : /(?<![-\w])(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?![-\w(])/).test(val)) cssHits.push(`${rel(p)} keyword easing in ${prop}`);
    }
  }
  rec("repo.cssTokens", "all", "static", cssHits.length === 0, cssHits.length ? cssHits.slice(0, 3).join("; ") : `${css.length} CSS files clean`, "tokens only");

  const issues: string[] = [];
  const gi = existsSync(join(repo, ".gitignore")) ? readFileSync(join(repo, ".gitignore"), "utf8").split(/\r?\n/).map((l) => l.trim()) : [];
  if (!gi.some((l) => l === ".env*" || l === ".env")) issues.push(".gitignore lacks .env*");
  if (!gi.includes(".dev.vars")) issues.push(".gitignore lacks .dev.vars");
  let tracked: string[] | null = null;
  try { tracked = execFileSync("git", ["-C", repo, "ls-files"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean); } catch { tracked = null; }
  const trackedEnv = (tracked ?? []).filter((f) => /(^|\/)\.env(?!\.example$)/.test(f) || /(^|\/)\.dev\.vars$/.test(f));
  if (trackedEnv.length) issues.push(`tracked: ${trackedEnv.join(", ")}`);
  const SECRET = /(api|secret|token|password)\w*\s*[:=]\s*['"]([^'"]{12,})['"]/i;
  const scanList = (tracked ? tracked.map((f) => join(repo, f)) : files).filter((p) => existsSync(p) && statSync(p).isFile() && statSync(p).size < 512 * 1024 && !/\.(png|jpe?g|webp|avif|gif|woff2?|webm|mp4|ico)$/i.test(p));
  for (const p of scanList) {
    const m = SECRET.exec(readFileSync(p, "utf8"));
    if (m && !/test-only|example|^\$\{/.test(m[2] ?? "")) issues.push(`secret-like string in ${rel(p)}`);
  }
  rec("repo.hygiene", "all", "static", issues.length === 0, issues.length ? issues.slice(0, 3).join("; ") : `${tracked ? `${tracked.length} tracked` : `${files.length}`} files clean`, ".env* + .dev.vars ignored, 0 secrets");
}

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------
export function summarise(tier: 1 | 2 | null, base: string): Report {
  const by = new Map<DetectorId, Row[]>();
  for (const r of rows) by.set(r.detector, [...(by.get(r.detector) ?? []), r]);
  const failed = [...by].filter(([, rs]) => rs.some((r) => r.status === "FAIL")).map(([d]) => d);
  const blocked = [...by].filter(([d, rs]) => !failed.includes(d) && rs.some((r) => r.status === "BLOCKED")).map(([d]) => d);
  return { tier, verdict: failed.length || blocked.length ? "FAIL" : "PASS", failed, blocked, rows, base, generatedBy: "web-design-architect/scripts/qa-gate.ts" };
}

export function renderTable(report: Report): string {
  const by = new Map<DetectorId, Row[]>();
  for (const r of report.rows) by.set(r.detector, [...(by.get(r.detector) ?? []), r]);
  const cell = (rs: Row[], vp: Vp) => {
    const sel = rs.filter((r) => r.vp === vp);
    if (!sel.length) return vp === "1280" && rs.some((r) => r.vp === "all") ? "(all)" : "—";
    const worst = sel.find((r) => r.status !== "PASS") ?? sel[0]!;
    return worst.value.replace(/\|/g, "/").slice(0, 70);
  };
  const lines = ["| check | rule | 375 | 1280 | threshold | status |", "|---|---|---|---|---|---|"];
  for (const [d, rs] of by) {
    const status = rs.some((r) => r.status === "FAIL") ? "FAIL" : rs.some((r) => r.status === "BLOCKED") ? "BLOCKED" : "PASS";
    const v375 = rs.some((r) => r.vp === "all") && !rs.some((r) => r.vp === "375") ? cell(rs, "all") : cell(rs, "375");
    lines.push(`| ${d} | ${rs[0]!.rule} | ${v375} | ${cell(rs, "1280")} | ${rs[0]!.threshold.replace(/\|/g, "/")} | ${status} |`);
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const a = args(process.argv.slice(2));
  const cfg = readConfig(a.config);
  if (!cfg.ok) {
    rec("config.tier", "all", "config", false, cfg.reason, "tier 1 or 2");
    const report = summarise(null, "");
    if (a.json) writeFileSync(a.json, JSON.stringify(report, null, 2));
    console.log(`GATE: FAIL (1 check) — R-TIER-01 ${cfg.reason}`);
    process.exit(2);
  }
  rec("config.tier", "all", "config", true, `tier ${cfg.tier}, tracking ${cfg.tracking}`, "tier 1 or 2");

  let server: Server | undefined;
  let base = a.url?.replace(/\/$/, "");
  if (!base) {
    if (!a.dir || !existsSync(a.dir)) { console.error("qa-gate: pass --dir <static export> or --url <base>"); process.exit(1); }
    ({ server, base } = await serveStatic(a.dir));
  }
  const browser = await chromium.launch();
  try {
    await runContexts(browser, base, cfg.tier, cfg.tracking);
    await runLcp(browser, base, cfg.tier);
  } finally {
    await browser.close();
  }
  await runLighthouse(base, a.lighthouse);
  if (existsSync(a.repo)) runRepo(a.repo);
  server?.close();

  const report = summarise(cfg.tier, base);
  if (a.json) writeFileSync(a.json, JSON.stringify(report, null, 2));
  console.log(renderTable(report));
  const n = report.failed.length + report.blocked.length;
  console.log(report.verdict === "PASS" ? `\nGATE: PASS (tier ${cfg.tier})` : `\nGATE: FAIL (${n} checks, tier ${cfg.tier}): ${[...report.failed, ...report.blocked].join(", ")}`);
  process.exit(report.verdict === "PASS" ? 0 : 1);
}

if (process.argv[1] && /qa-gate\.ts$/.test(process.argv[1])) {
  main().catch((e: unknown) => { console.error(e); process.exit(1); });
}
