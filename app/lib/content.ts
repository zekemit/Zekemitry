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
    "Zeke Mitry builds websites and software, wrote Trained to Be Obsolete, and competes in golf, hockey and cross country. Based in Pittsburgh, PA.",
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
    { value: "A+", label: "SecurityHeaders grade" },
    { value: "0", label: "Search-data errors (Schema.org)" },
    { value: "3/3", label: "AI-agent browsing checks" },
    { value: "50/50", label: "Quality checks before launch" },
    { value: "21/21", label: "Security checks" },
  ],
  stack: [
    ["Pages", "Built ahead of time with Next.js and TypeScript, so they load fast"],
    ["Hosting", "Cloudflare, served from servers around the world"],
    ["Content", "Optional page where owners edit their own text, with a saved backup copy if live data cannot load"],
    ["Forms", "Spam protection (Cloudflare Turnstile) and email delivery (Resend)"],
    ["Quality checks", "Automated browser tests (Playwright), accessibility checks (axe-core) and Google Lighthouse"],
    ["Design system", "About 95 written design rules"],
  ],
} as const;

export const mac = {
  layers: [
    { tag: "L5", title: "Choosing the AI model", detail: "Requests go to Google Gemini (Interactions API), set so no copy is kept." },
    { tag: "L4", title: "Spending limit", detail: "A warning at $5 a month and a full stop at $10, counting the AI's thinking too." },
    { tag: "L3", title: "Removing personal details", detail: "Personal details are stripped out before anything is sent. If that step fails, nothing is sent." },
    { tag: "L2", title: "Health data", detail: "Stays on the machine. Nothing is sent to the cloud." },
    { tag: "L1", title: "Walled-off services", detail: "Each part runs in its own separate space on the operating system. 12 background services, all managed." },
  ],
  checks: [
    { name: "tests", result: "875 passed, 0 failed" },
    { name: "checks", result: "129/129 passing" },
    { name: "planted bugs", result: "14/14 caught: security, model choice, cost" },
    { name: "attacks", result: "0/90 worked" },
    { name: "code rules", result: "0 broken" },
    { name: "services", result: "12 running and managed" },
  ],
  next: "a limited, offline way for it to improve itself. Its tests are split 50/30/20 into ones it can see, ones hidden from it, and ones that never change. Only a person can approve a change.",
} as const;

export const book = {
  title: "Trained to Be Obsolete",
  subtitle: ["Escaping the Assembly Line and Architecting the Future", "Why Schools Are Training Bricklayers in an Age of AI Architects"],
  thesis:
    "A direct, constructive case against schooling designed for the factory era, and against AI rules that focus only on compliance, not teaching. It respects the educators doing the work, and it argues for teaching students how AI works.",
  status: "The manuscript is complete and laid out for print.",
  badge: "Forthcoming on Amazon",
} as const;

export const golfLoop = [
  { step: "Measure", detail: "Radar data from every shot" },
  { step: "Review", detail: "High-speed swing video" },
  { step: "Adjust", detail: "Numbers checked on TrackMan" },
  { step: "Coach", detail: "Private coaching on what the data shows" },
] as const;

/** Hero chapter index: one verified line per chapter, in page order. Metrics live inside the chapters. */
export const chapterIndex = [
  { id: "innocloud", eyebrow: "Studio · Live", title: "InnoCloud Web Studio", line: "Fast custom websites that small businesses actually own." },
  { id: "mac", eyebrow: "Systems · AI", title: "Mac", line: "A personal AI assistant I run on my own computer, kept separate from everything else on it." },
  { id: "book", eyebrow: "Book · Forthcoming", title: "Trained to Be Obsolete", line: "A direct case for teaching students how AI works." },
  { id: "athletics", eyebrow: "Athletics", title: "Golf, hockey and cross country", line: "Working toward scratch golf, club and school hockey, national cross country." },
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
