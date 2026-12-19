/**
 * The only first-party script on the page (< 1KB gz). No scroll listeners (R-MOTION-08):
 * 1. Arms [data-reveal] (R-MOTION-05): IntersectionObserver, threshold 0.2, trigger-once.
 *    Only when JS runs AND motion is allowed; reduce and no-JS keep the final state.
 * 2. Marks the nav link of the chapter in view with aria-current (attribute, never style).
 * 3. Re-points the nav bar's data-surface to the section under it (light hero, dark chapters). Attribute only;
 *    without JS the bar stays on the light surface the page opens on.
 */
const root = document.documentElement;
const motionOk = matchMedia("(prefers-reduced-motion: no-preference)").matches;

if (motionOk && "IntersectionObserver" in window) {
  const reveals = document.querySelectorAll("[data-reveal]");
  if (reveals.length) {
    root.classList.add("js");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-revealed");
          io.unobserve(e.target);
        }
      },
      { threshold: 0.2 },
    );
    reveals.forEach((el) => io.observe(el));
  }
}

const navLinks = new Map<string, HTMLAnchorElement>();
document.querySelectorAll<HTMLAnchorElement>("[data-nav-link]").forEach((a) => navLinks.set(a.hash.slice(1), a));
if (navLinks.size && "IntersectionObserver" in window) {
  const spy = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const link = navLinks.get(e.target.id);
        if (!link) continue;
        if (e.isIntersecting) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      }
    },
    { rootMargin: "-45% 0px -50% 0px" },
  );
  navLinks.forEach((_, id) => {
    const section = document.getElementById(id);
    if (section) spy.observe(section);
  });
}

const bar = document.querySelector<HTMLElement>("[data-nav]");
if (bar && "IntersectionObserver" in window) {
  const sections = [...document.querySelectorAll<HTMLElement>("[data-surface]")].filter((el) => el !== bar);
  let surfaceIo: IntersectionObserver | undefined;
  const watchSurface = () => {
    surfaceIo?.disconnect();
    // A 1px band at the bar's vertical centre: exactly one section is ever in it, so the bar follows what is under it.
    const mid = Math.floor(bar.offsetHeight / 2);
    const bottom = Math.max(0, innerHeight - mid - 1);
    surfaceIo = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const next = (e.target as HTMLElement).dataset.surface;
          if (next && bar.dataset.surface !== next) bar.dataset.surface = next;
        }
      },
      { rootMargin: `-${mid}px 0px -${bottom}px 0px` },
    );
    sections.forEach((el) => surfaceIo!.observe(el));
  };
  watchSurface();
  addEventListener("resize", watchSurface);
}
