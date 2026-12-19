/**
 * Preview vs production switch (one build-time value, SITE_ENV). Run after `npm run build:both`.
 * Preview (zeke.innocloud.net) must be unindexable in 3 independent places; production (zekemitry.com)
 * must be indexable with a sitemap. Both must ship the strict header set and zero inline code.
 */
import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const builds = {
  preview: { dir: "dist-preview", origin: "https://zeke.innocloud.net" },
  production: { dir: "dist-production", origin: "https://zekemitry.com" },
} as const;
const read = (dir: string, f: string) => readFileSync(join(dir, f), "utf8");

for (const [env, b] of Object.entries(builds)) {
  test.describe(env, () => {
    test.beforeAll(() => {
      expect(existsSync(join(b.dir, "index.html")), `${b.dir} missing: run npm run build:both`).toBe(true);
    });

    test("canonical, og:image and JSON-LD use the env origin", () => {
      const html = read(b.dir, "index.html");
      expect(html).toContain(`<link rel="canonical" href="${b.origin}/"`);
      expect(html).toContain(`<meta property="og:image" content="${b.origin}/og.png"`);
      expect(html).toContain(`"url":"${b.origin}/"`);
      const other = env === "preview" ? builds.production.origin : builds.preview.origin;
      expect(html).not.toContain(other);
    });

    test("indexing controls", () => {
      const html = read(b.dir, "index.html");
      const robots = read(b.dir, "robots.txt");
      const headers = read(b.dir, "_headers");
      if (env === "preview") {
        expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
        expect(robots).toMatch(/^User-agent: \*\nDisallow: \/$/m);
        expect(headers).toContain("X-Robots-Tag: noindex, nofollow");
        expect(existsSync(join(b.dir, "sitemap.xml"))).toBe(false);
      } else {
        expect(html).toContain('<meta name="robots" content="index, follow">');
        expect(html).not.toContain("noindex");
        expect(robots).toContain("Allow: /");
        expect(robots).toContain(`Sitemap: ${b.origin}/sitemap.xml`);
        expect(headers).not.toContain("X-Robots-Tag");
        expect(read(b.dir, "sitemap.xml")).toContain(`<loc>${b.origin}/</loc>`);
      }
    });

    test("strict security headers, no inline code", () => {
      const headers = read(b.dir, "_headers");
      for (const h of ["Strict-Transport-Security: max-age=63072000", "X-Content-Type-Options: nosniff", "X-Frame-Options: DENY", "Referrer-Policy: strict-origin-when-cross-origin", "Permissions-Policy:", "Cross-Origin-Opener-Policy: same-origin"]) {
        expect(headers).toContain(h);
      }
      const csp = /Content-Security-Policy: (.*)/.exec(headers)?.[1] ?? "";
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).not.toContain("unsafe-inline");
      expect(csp).not.toMatch(/https?:\/\//);
      for (const page of ["index.html", "404.html"]) {
        const html = read(b.dir, page);
        const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1] ?? "");
        expect(scripts.every((a) => /type="application\/ld\+json"/.test(a) || /\bsrc="\/_astro\//.test(a))).toBe(true);
        expect(html).not.toMatch(/<style\b/);
        expect(html).not.toMatch(/\sstyle="/);
      }
    });

    test("content invariants from the dossier", () => {
      const html = read(b.dir, "index.html");
      expect(html).toContain("Zeke Mitry.");
      expect(html).toContain("Forthcoming on Amazon KDP");
      expect(html).toContain('href="mailto:zeke@innocloud.com"');
      expect(html).not.toMatch(/amazon\.com\//i); // no fabricated store link
      expect(html).not.toMatch(/handicap/i);
      expect(html).not.toMatch(/teen|\byears old\b/i);
    });
  });
}
