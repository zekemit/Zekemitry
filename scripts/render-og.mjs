// Renders public/og.png (1200x630) and public/apple-touch-icon.png from HTML with the site font.
// Provenance: render (R-LAW-02). Run after changing the copy: node scripts/render-og.mjs
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";

const font = readFileSync("public/fonts/inter-opsz.woff2").toString("base64");
const face = `@font-face{font-family:I;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}`;
const og = `<!doctype html><html><head><style>${face}
html,body{margin:0}body{width:1200px;height:630px;background:#000;color:#f5f5f7;font-family:I,sans-serif;display:flex;flex-direction:column;justify-content:space-between;padding:84px 96px;box-sizing:border-box;-webkit-font-smoothing:antialiased}
.e{font:500 22px ui-monospace,Menlo,monospace;letter-spacing:.04em;text-transform:uppercase;color:#a1a1a6}
h1{margin:0;font-weight:600;font-size:132px;letter-spacing:-.045em;line-height:.92}
p{margin:20px 0 0;font-weight:600;font-size:54px;letter-spacing:-.025em;color:#a1a1a6;line-height:1}
.r{display:flex;gap:56px;border-top:1px solid #2c2c2e;padding-top:28px;font:500 22px ui-monospace,Menlo,monospace;color:#a1a1a6}
.r b{color:#f5f5f7;font-weight:500}
</style></head><body><div class="e">Pittsburgh, PA</div><div><h1>Zeke Mitry.</h1><p>I build things that hold up.</p></div>
<div class="r"><span><b>InnoCloud</b> Web Studio</span><span><b>Mac</b> systems and AI</span><span><b>Trained to Be Obsolete</b></span></div></body></html>`;
const icon = `<!doctype html><html><head><style>${face}html,body{margin:0}body{width:180px;height:180px;background:#1d1d1f;color:#f5f5f7;display:grid;place-items:center;font:600 112px I,sans-serif;letter-spacing:-.05em}</style></head><body>Z</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(og);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "public/og.png" });
await page.setViewportSize({ width: 180, height: 180 });
await page.setContent(icon);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "public/apple-touch-icon.png" });
await browser.close();
console.log("wrote public/og.png, public/apple-touch-icon.png");
