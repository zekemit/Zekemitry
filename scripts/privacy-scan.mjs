// Privacy and link gate over a built site. Exit 1 on any finding.
//   node scripts/privacy-scan.mjs dist
// Checks every text file for: handicap numbers, phone numbers, street addresses, private IPs and
// internal hostnames, dollar pricing (only the approved Mac budget-cap sentence may contain "$"),
// and every term in the PRIVACY_DENYLIST secret (school name, client names: kept out of the repo).
// Checks every external link against the approved list, and every image for EXIF/GPS metadata.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import sharp from "sharp";

const dir = process.argv[2] ?? "dist";
const findings = [];

const APPROVED_LINKS = new Set([
  "https://innocloud.com", "https://innocloud.com/",
  "https://mac.innocloud.net", "https://mac.innocloud.net/",
  "https://www.linkedin.com/in/zekemitry",
  "mailto:zeke@innocloud.com",
]);
const SELF = /^https:\/\/(zekemitry\.com|zeke\.innocloud\.net)(\/|$)/;
const ALLOWED_DOLLAR = /A warning at \$5 a month and a full stop at \$10/g;

const PATTERNS = [
  ["handicap number", /\b(handicap|hcp|index)\b[^.<\n]{0,24}?[+-]?\d{1,2}(\.\d)?\b/i],
  ["phone number", /(?<![\d.])(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/],
  ["tel: link", /href="tel:/i],
  ["street address", /\b\d{1,5}\s+[A-Z][a-z]+(\s[A-Z][a-z]+)*\s(Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Boulevard|Blvd|Way)\b/],
  ["private IP", /\b(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/],
  ["internal hostname", /\b[a-z0-9-]+\.(local|lan|internal|home\.arpa|ts\.net)\b/i],
  ["dollar pricing", /\$\s?\d/],
];
const deny = (process.env.PRIVACY_DENYLIST ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

function walk(d) {
  return readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(dir);
for (const f of files) {
  const ext = extname(f).toLowerCase();
  if ([".html", ".css", ".js", ".txt", ".xml", ".json", ".svg", ""].includes(ext) || f.endsWith("_headers")) {
    if (f.endsWith("LICENSE-inter.txt")) continue;
    const text = readFileSync(f, "utf8");
    const scrubbed = text.replace(ALLOWED_DOLLAR, "");
    for (const [name, re] of PATTERNS) {
      const m = scrubbed.match(re);
      if (m) findings.push(`${f}: ${name}: "${m[0]}"`);
    }
    for (const term of deny) if (text.toLowerCase().includes(term.toLowerCase())) findings.push(`${f}: denylisted term (${term.length} chars)`);
    if (ext === ".html") {
      for (const [, href] of text.matchAll(/href="([^"]+)"/g)) {
        if (href.startsWith("#") || href.startsWith("/") || SELF.test(href)) continue;
        if (!APPROVED_LINKS.has(href)) findings.push(`${f}: unapproved link ${href}`);
      }
    }
  } else if ([".png", ".jpg", ".jpeg", ".webp", ".avif"].includes(ext)) {
    const meta = await sharp(f).metadata();
    if (meta.exif || meta.xmp || meta.iptc) findings.push(`${f}: image carries ${["EXIF", "XMP", "IPTC"].filter((k) => meta[k.toLowerCase()]).join("/")} metadata (strip GPS/camera data)`);
  }
}

if (!deny.length) console.warn("privacy-scan: PRIVACY_DENYLIST is empty (set it as a CI secret: street, client names; not the approved school/club names)");
if (findings.length) {
  console.error(`privacy-scan: ${findings.length} finding(s)\n` + findings.map((x) => `  - ${x}`).join("\n"));
  process.exit(1);
}
console.log(`privacy-scan: ${files.length} files clean (${deny.length} denylist terms)`);
