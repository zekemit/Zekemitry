// Builds the responsive photo derivatives in public/media from source files that live OUTSIDE the repo.
// Usage: node scripts/build-photos.mjs --portrait <path.jpg> --hockey <path.jpg>
//
// Pixels are only resized (Lanczos) and, for the hockey shot, cropped to 4:3. No colour grading,
// sharpening, retouching or generative edits. Sharp drops ALL metadata on output (EXIF, XMP, IPTC, GPS,
// camera/device tags, timestamps) and converts to sRGB; this script then re-reads every output to prove it.
import sharp from "sharp";
import { mkdirSync, statSync } from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith("--") ? [...a, [v.slice(2), all[i + 1]]] : a), []));
if (!args.portrait && !args.hockey) throw new Error("pass --portrait and/or --hockey <path>");
const OUT = "public/media";
mkdirSync(OUT, { recursive: true });

const jobs = [
  // 1:1, face centred, full headroom kept (no crop: the source is already square)
  { src: args.portrait, name: "zeke-mitry-portrait", widths: [400, 800, 1200], crop: null, webp: 80, avif: 58 },
  // 4:3, anchored to the top so helmet, crest and both stick ends stay in frame; trims ice from the bottom only
  { src: args.hockey, name: "zeke-mitry-hockey", widths: [480, 960, 1440], crop: "4:3", webp: 78, avif: 55 },
];

for (const j of jobs) {
  if (!j.src) continue;
  const { width, height } = await sharp(j.src).metadata();
  let base = sharp(j.src).rotate(); // apply any orientation tag to the pixels before it is dropped
  let h = height;
  if (j.crop === "4:3") {
    h = Math.round((width * 3) / 4);
    base = base.extract({ left: 0, top: 0, width, height: h });
  }
  const buf = await base.toBuffer();
  for (const w of j.widths) {
    const img = sharp(buf).resize({ width: w });
    const outH = Math.round((w * h) / width);
    await img.clone().webp({ quality: j.webp, effort: 6 }).toFile(`${OUT}/${j.name}-${w}.webp`);
    await img.clone().avif({ quality: j.avif, effort: 6 }).toFile(`${OUT}/${j.name}-${w}.avif`);
    for (const ext of ["webp", "avif"]) {
      const f = `${OUT}/${j.name}-${w}.${ext}`;
      const m = await sharp(f).metadata();
      const leaks = ["exif", "xmp", "iptc", "icc", "tifftagPhotoshop"].filter((k) => m[k]);
      if (leaks.length) throw new Error(`${f} still carries ${leaks.join(", ")}`);
      console.log(`${f.padEnd(46)} ${String(m.width).padStart(4)}x${String(m.height).padEnd(4)} (expect ${w}x${outH}) ${(statSync(f).size / 1024).toFixed(1).padStart(6)} KB  metadata: none`);
    }
  }
}
