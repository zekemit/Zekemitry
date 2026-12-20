/**
 * Single source of truth for every public fact on the site.
 * Only facts from the approved Phase 1 dossier. No invented metrics, dates, links or quotes.
 * Privacy filter: no handicap number, client names, pricing, phone, street address, campus or rink details.
 * Owner-approved on 2026-12-19: school name (Shady Side Academy) and club team (Pittsburgh Vengeance).
 */
export const person = {
  name: "Zeke Mitry",
  locality: "Pittsburgh",
  region: "PA",
  email: "zeke@innocloud.com",
  linkedin: "https://www.linkedin.com/in/zekemitry",
  role: "Founder & Lead Engineer, InnoCloud Web Studio",
  school: "Shady Side Academy",
  club: "Pittsburgh Vengeance",
  claim: "I build things that hold up.",
  description:
    "Zeke Mitry builds websites and systems software, wrote Trained to Be Obsolete, and competes in golf, hockey and cross country. Based in Pittsburgh, PA.",
} as const;

export const links = {
  innocloud: "https://innocloud.com",
  mac: "https://mac.innocloud.net",
  linkedin: person.linkedin,
  email: `mailto:${person.email}`,
} as const;

export const innocloud = {
  lighthouse: [
    { label: "Performance", qualifier: "desktop", value: "100" },
    { label: "Performance", qualifier: "mobile", value: "99" },
    { label: "Accessibility", qualifier: "", value: "100" },
    { label: "Best Practices", qualifier: "", value: "100" },
    { label: "SEO", qualifier: "", value: "100" },
  ],
  specs: [
    { value: "A+", label: "SecurityHeaders" },
    { value: "0", label: "Schema.org errors" },
    { value: "3/3", label: "Agentic Browsing" },
    { value: "50/50", label: "Pre-deploy QA" },
    { value: "21/21", label: "Security checks" },
  ],
  stack: [
    ["Pages", "Next.js static generation, TypeScript"],
    ["Hosting", "Cloudflare Workers Static Assets"],
    ["Content", "Optional /admin editor on KV or Durable Objects, static JSON fallback"],
    ["Forms", "Turnstile and Resend"],
    ["QA gates", "Playwright, axe-core, Lighthouse"],
    ["Design system", "About 95 rules"],
  ],
} as const;

export const mac = {
  layers: [
    { tag: "L5", title: "Model routing", detail: "Gemini Interactions API, zero retention (store: false)." },
    { tag: "L4", title: "Budget governor", detail: "$5 soft and $10 hard monthly cap, thought tokens included." },
    { tag: "L3", title: "PII scrubbing", detail: "Fails closed. If scrubbing fails, nothing is sent." },
    { tag: "L2", title: "Health telemetry", detail: "Stays on the machine. Zero cloud egress." },
    { tag: "L1", title: "OS partition isolation", detail: "Services isolated at the OS level, 12 managed systemd units." },
  ],
  checks: [
    { name: "tests", result: "875 passed, 0 failed" },
    { name: "harness", result: "129/129 verification IDs green" },
    { name: "mutations", result: "14/14 killed: security, routing, cost" },
    { name: "injections", result: "0/90 accepted" },
    { name: "boundaries", result: "0 dependency violations" },
    { name: "services", result: "12 systemd units managed" },
  ],
  next: "Bounded offline self-improvement loop, gated by a 50/30/20 visible, hidden and frozen split, promoted only by a human at the CLI.",
} as const;

export const book = {
  title: "Trained to Be Obsolete",
  subtitle: ["Escaping the Assembly Line and Architecting the Future", "Why Schools Are Training Bricklayers in an Age of AI Architects"],
  thesis:
    "A direct, constructive case against industrial-era schooling and compliance-only AI rules. It respects the educators doing the work, and it argues for teaching AI literacy on principle.",
  status: "Manuscript complete and print-formatted.",
  badge: "Forthcoming on Amazon KDP",
} as const;

export const golfLoop = [
  { step: "Measure", detail: "Launch monitor data" },
  { step: "Review", detail: "High-speed swing video" },
  { step: "Calibrate", detail: "TrackMan-verified numbers" },
  { step: "Coach", detail: "Private coaching on what the data shows" },
] as const;

/** Hero chapter index: one verified line per chapter, in page order. Metrics live inside the chapters. */
export const chapterIndex = [
  { id: "innocloud", eyebrow: "Studio · Live", title: "InnoCloud Web Studio", line: "Custom static-edge websites that small businesses actually own." },
  { id: "mac", eyebrow: "Systems · AI", title: "Mac", line: "A self-hosted personal AI agent isolated at the operating-system level." },
  { id: "book", eyebrow: "Book · Forthcoming", title: "Trained to Be Obsolete", line: "A direct case for teaching AI literacy in schools." },
  { id: "athletics", eyebrow: "Athletics", title: "Golf, hockey and cross country", line: "Working toward scratch, club and school hockey, USATF Nationals." },
] as const;

export const nav = [
  { id: "innocloud", label: "Work" },
  { id: "mac", label: "Mac" },
  { id: "book", label: "Book" },
  { id: "athletics", label: "Athletics" },
] as const;

/** Responsive photo sets in public/media (built by scripts/build-photos.mjs: metadata-free, resize only). */
export const photos = {
  avatar: {
    base: "/media/zeke-mitry-avatar",
    widths: [240, 480, 800],
    fallback: 480,
    ratio: 1,
    alt: "Zeke Mitry in a navy blazer and blue tie",
  },
  hockey: {
    base: "/media/zeke-mitry-hockey",
    widths: [480, 960, 1440],
    fallback: 960,
    ratio: 3 / 4,
    alt: "Zeke Mitry on the ice wearing a Pittsburgh Vengeance Hockey jersey",
  },
} as const;
