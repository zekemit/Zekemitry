/**
 * The only first-party script on the page (< 1KB gz). No scroll listeners (R-MOTION-08):
 * 1. Arms [data-reveal] (R-MOTION-05): IntersectionObserver, threshold 0.2, trigger-once.
 *    Only when JS runs AND motion is allowed; reduce and no-JS keep the final state.
 * 2. Marks the nav link of the chapter in view with aria-current (attribute, never style).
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
