/**
 * Photo + identity content invariants. Run after `npm run build:both`.
 * - every exported photo is metadata-free (EXIF, XMP, IPTC, ICC, GPS, device tags)
 * - raw/unstripped originals (IMG_*, HEIC, camera JPEGs) never reach git or a build
 * - hero avatar: explicit size, lazy with no fetchpriority (the claim text is the LCP at every width); hockey: explicit size, lazy
 * - Person JSON-LD carries the portrait + school affiliation and stays free of address/phone
 */
import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const builds = {
  preview: { dir: "dist-preview", origin: "https://zeke.innocloud.net" },
  production: { dir: "dist-production", origin: "https://zekemitry.com" },
} as const;
const PORTRAIT_ALT = "Zeke Mitry in a navy blazer and blue tie";
const HOCKEY_ALT = "Zeke Mitry on the ice wearing a Pittsburgh Vengeance Hockey jersey";
const RAW_MARKERS = ["Exif\0\0", "http://ns.adobe.com/xap/1.0/", "Photoshop 3.0", "ICC_PROFILE", "GPSLatitude", "GPSLongitude"];

const photoFiles = (dir: string) => readdirSync(join(dir, "media")).filter((f) => f.startsWith("zeke-mitry-")).map((f) => join(dir, "media", f));

test("source tree: derivatives exist and are metadata-free", async () => {
  const files = photoFiles("public");
  expect(files.length, "avatar 3 widths x avif+webp, hockey 3 x 2, JSON-LD portrait 1").toBe(13);
  for (const f of files) {
    const m = await sharp(f).metadata();
    expect({ f, exif: !!m.exif, xmp: !!m.xmp, iptc: !!m.iptc, icc: !!m.icc, ps: !!m.tifftagPhotoshop }).toEqual({ f, exif: false, xmp: false, iptc: false, icc: false, ps: false });
    const raw = readFileSync(f).toString("latin1");
    for (const mk of RAW_MARKERS) expect(raw.includes(mk), `${f} contains raw marker ${JSON.stringify(mk)}`).toBe(false);
  }
});

test("git never tracks raw originals", () => {
  const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
  expect(tracked.filter((f) => /IMG_\d+|\.heic$|\.heif$|\.jpe?g$/i.test(f))).toEqual([]);
  const history = execFileSync("git", ["log", "--all", "--name-only", "--pretty=format:"], { encoding: "utf8" });
  expect(/IMG_\d+|\.heic|\.heif/i.test(history)).toBe(false);
});

for (const [env, b] of Object.entries(builds)) {
  test.describe(env, () => {
    const html = () => readFileSync(join(b.dir, "index.html"), "utf8");

    test("built photos are metadata-free and no raw originals shipped", async () => {
      expect(existsSync(join(b.dir, "index.html")), `${b.dir} missing: run npm run build:both`).toBe(true);
      const files = photoFiles(b.dir);
      expect(files.length).toBe(13);
      for (const f of files) {
        const m = await sharp(f).metadata();
        expect(!!(m.exif || m.xmp || m.iptc || m.icc), f).toBe(false);
      }
      const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(d, e.name)) : [join(d, e.name)]));
      expect(all(b.dir).filter((f) => /IMG_\d+|\.heic$|\.heif$|\.jpe?g$/i.test(f))).toEqual([]);
    });

    test("photo markup: alt, explicit size, loading strategy", () => {
      const imgs = [...html().matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => t.includes("zeke-mitry-"));
      expect(imgs.length).toBe(2);
      for (const t of imgs) {
        expect(t).toMatch(/\swidth="\d+"/);
        expect(t).toMatch(/\sheight="\d+"/);
        expect(t).toContain('decoding="async"');
      }
      const avatar = imgs.find((t) => t.includes("zeke-mitry-avatar-"))!;
      expect(avatar).toContain(`alt="${PORTRAIT_ALT}"`);
      expect(avatar).toContain('loading="lazy"');
      expect(avatar).not.toContain("fetchpriority");
      const hockey = imgs.find((t) => t.includes("zeke-mitry-hockey-"))!;
      expect(hockey).toContain(`alt="${HOCKEY_ALT}"`);
      expect(hockey).toContain('loading="lazy"');
      expect(hockey).not.toContain("fetchpriority");
    });

    test("school and club copy, no handicap, no schedule or numbers", () => {
      const text = html().replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      expect(text).toContain("Student at Shady Side Academy.");
      expect(text).toContain("Club hockey for the Pittsburgh Vengeance, alongside school hockey at Shady Side Academy.");
      expect(text).toContain("Working toward scratch.");
      expect(text).toContain("USA Track &amp; Field Cross Country Nationals.");
      expect(text).not.toMatch(/handicap|\bindex\b.*\d|\+?\d\.\d\s*hcp/i);
      expect(text).not.toMatch(/jersey number|#\s?7\b|roster link|schedule/i);
    });

    test("Person JSON-LD: portrait, school affiliation, no address or phone", () => {
      const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html())![1]!);
      const person = ld["@graph"].find((n: { "@type": string }) => n["@type"] === "Person");
      expect(person.image).toBe(`${b.origin}/media/zeke-mitry-portrait-1200.webp`);
      expect(existsSync(join(b.dir, "media", "zeke-mitry-portrait-1200.webp"))).toBe(true);
      expect(person.affiliation).toEqual({ "@type": "EducationalOrganization", name: "Shady Side Academy" });
      expect(person.address).toEqual({ "@type": "PostalAddress", addressLocality: "Pittsburgh", addressRegion: "PA", addressCountry: "US" });
      const raw = JSON.stringify(ld);
      expect(raw).not.toMatch(/streetAddress|postalCode|telephone|faxNumber/);
    });
  });
}
