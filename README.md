# zekemitry.com

Personal site for Zeke Mitry. Astro static output on Cloudflare Workers Static Assets: no Worker code, $0/mo.

| Env | URL | Indexing |
|---|---|---|
| preview | https://zeke.innocloud.net | `noindex, nofollow` in meta + `X-Robots-Tag` + `robots.txt Disallow: /`, no sitemap |
| production | https://zekemitry.com | indexable, canonical + `sitemap.xml` |

One build-time switch, `SITE_ENV=preview|production`, drives canonical, robots meta, `robots.txt`, `sitemap.xml` and `_headers` (`scripts/emit-env-files.mjs` refuses to emit if the HTML and env disagree).

## Commands

```bash
npm ci
npm run dev                 # local dev
npm run build:both          # dist-preview/ + dist-production/
npm test                    # env/header/content invariants against both builds
npm run lint:css            # token-only CSS, GPU-only keyframes
npm run check               # astro check + tsc
node scripts/privacy-scan.mjs dist-preview
npx tsx scripts/qa-gate.ts --dir dist-production --repo .   # studio QA gate, must exit 0
npm run deploy:preview      # needs CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
```

## Where things live

- `app/lib/content.ts`: every fact on the site. Edit copy here only; each claim must stay verifiable.
- `app/components/Ch*.astro`: chapters. The three scroll scenes (InnoCloud, Mac, Book) are pure CSS scroll-driven animations in `app/styles/scenes.scroll.css`, each with a designed still for reduced motion and phones.
- `app/styles/tokens.css`: studio tokens + project layer. No raw colours, durations or easings outside it (stylelint enforces).
- `scripts/privacy-scan.mjs`: blocks handicap numbers, phone numbers, street addresses, private IPs/hosts, `$` pricing, unapproved external links, EXIF in images, and any term in `PRIVACY_DENYLIST`.

## Privacy rules (enforced in CI)

No home address, phone, handicap index, client names, pricing, internal hosts, campus/rink details or health telemetry. Approved by the owner: school name (Shady Side Academy) and club team (Pittsburgh Vengeance), so neither may appear in `PRIVACY_DENYLIST`. External links only to innocloud.com, mac.innocloud.net and LinkedIn. Contact is `mailto:` only.

Set the repo secret `PRIVACY_DENYLIST` (comma-separated: street, client names, anything else that must never ship; not the approved school/club names). It stays out of git and the scan fails the build on any match.

## Photos

Circular avatar beside the name in the hero (`zeke-mitry-avatar-<w>`, a 1.15x head-and-shoulders crop sized to the name; the claim text is the LCP, so the avatar is lazy with no fetchpriority and never animates), hockey action shot in Athletics (`zeke-mitry-hockey-<w>`), and the full square `zeke-mitry-portrait-1200.webp` for Person JSON-LD. All live in `public/media/`. Originals never enter the repo: keep them outside it and run

```bash
node scripts/build-photos.mjs --portrait <path/to/portrait.jpg> --hockey <path/to/hockey.jpg>
```

The script only resizes and crops (avatar square, hockey 4:3). No grading, retouching or generative edits. Sharp drops all metadata (EXIF, XMP, IPTC, GPS, device tags, timestamps) and the script re-reads every output to prove it. `tests/photos.spec.ts` and `privacy-scan` fail the build if any derivative carries metadata or if a raw original (`IMG_*`, HEIC, camera JPEG) is tracked or shipped. Own or commissioned photos only; no school crests.

## Deploy

CI (`.github/workflows/ci.yml`) on every PR: stylelint, type check, both builds, privacy scan, tests, QA gate. Push to `main` deploys preview when Cloudflare secrets exist. Production deploys only via manual `workflow_dispatch` with `deploy_production`.

Launch checklist for zekemitry.com:
1. Add `zekemitry.com` zone to Cloudflare; SSL Full (strict), Always Use HTTPS.
2. Redirect Rule: `www.zekemitry.com/*` → `https://zekemitry.com/$1` (301).
3. Run the production workflow; confirm `curl -sI https://zekemitry.com | grep -i x-robots` is empty and `/sitemap.xml` returns 200.
4. Add HSTS `preload` only after a few weeks of clean HTTPS on every subdomain.

Font: Inter (SIL OFL 1.1), self-hosted subset, licence in `public/fonts/LICENSE-inter.txt`.
