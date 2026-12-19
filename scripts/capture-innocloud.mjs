// Captures the innocloud.com fold for Chapter 1 (provenance: screenshot, R-LAW-02).
// Crops to the first 700 CSS px so no client project names (below the fold) are ever shown.
// Usage: node scripts/capture-innocloud.mjs
import { chromium } from "playwright-core";
import sharp from "sharp";

const OUT = "public/media";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
await page.goto("https://innocloud.com/", { waitUntil: "networkidle" });
await page.waitForTimeout(800);
const png = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 700 } });
await browser.close();

for (const w of [720, 1440]) {
  const base = sharp(png).resize({ width: w });
  await base.clone().avif({ quality: 55, effort: 6 }).toFile(`${OUT}/innocloud-fold-${w}.avif`);
  await base.clone().webp({ quality: 78 }).toFile(`${OUT}/innocloud-fold-${w}.webp`);
}
console.log("wrote", OUT);
