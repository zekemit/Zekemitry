/**
 * Hero chapter index. Run after `npm run build:both`.
 * - four real anchors, in page order, each pointing at a section id that exists
 * - the old stat strip is gone from the hero; the verified metrics still live inside their chapters
 * - the nav bar opens on the light surface the page opens on (JS re-points it over dark chapters)
 * - index copy stays free of banned buzzwords
 */
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const builds = { preview: "dist-preview", production: "dist-production" } as const;
const IDS = ["innocloud", "mac", "book", "athletics"];
const BANNED = /visionary|disrupt|synergy|elevate|seamless|game-?changer|10x|bespoke/i;

for (const [name, dir] of Object.entries(builds)) {
  test.describe(name, () => {
    const html = readFileSync(join(dir, "index.html"), "utf8");
    const hero = html.slice(html.indexOf('id="hero-title"'), html.indexOf('id="thesis-title"'));
    const indexHtml = hero.slice(hero.indexOf('class="toc"'));

    test("index: four anchors in page order, targets exist", () => {
      const hrefs = [...indexHtml.matchAll(/class="toc-row" href="#([a-z]+)"/g)].map((m) => m[1]);
      expect(hrefs).toEqual(IDS);
      let last = -1;
      for (const id of IDS) {
        const at = html.indexOf(`id="${id}"`);
        expect(at, `section #${id} exists`).toBeGreaterThan(-1);
        expect(at, `#${id} follows the previous chapter`).toBeGreaterThan(last);
        last = at;
      }
    });

    test("hero no longer carries the stat strip; chapters keep the verified metrics", () => {
      expect(hero).not.toContain('class="proof"');
      expect(hero).not.toContain("Lighthouse performance, desktop");
      for (const fact of ["A+", "SecurityHeaders grade", "875 passed, 0 failed", "14/14 caught", "0/90 worked", "manuscript is complete"]) {
        expect(html, `chapter keeps ${fact}`).toContain(fact);
      }
    });

    test("nav opens on the light surface, index copy has no banned words or handicap", () => {
      expect(html).toMatch(/<header class="nav" data-surface="light-1"/);
      expect(indexHtml).not.toMatch(BANNED);
      expect(indexHtml).not.toMatch(/handicap/i);
    });
  });
}
