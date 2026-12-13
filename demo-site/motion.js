// Home page motion: presentation only. Nothing here talks to the tracker or the network.
//
// Every looping animation is CSS on transform or opacity, so it runs on the compositor.
// Loops pause when the tab is hidden or the hero is off screen. With prefers-reduced-motion,
// nothing moves: no count-up, no scroll reveal, no mouse parallax, and CSS turns animations off.
// Content is never hidden unless this script has started the scroll reveal (html.motion-ready).

const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = matchMedia("(hover: hover) and (pointer: fine) and (min-width: 900px)");

let revealObserver = null;

function revealAll() {
  root.classList.remove("motion-ready");
  if (revealObserver) revealObserver.disconnect();
  revealObserver = null;
}

// Elements rise into view once, staggered within each batch that enters together.
export function revealOnScroll(elements) {
  if (!revealObserver) return;
  for (const element of elements) {
    if (!element.classList.contains("is-in")) revealObserver.observe(element);
  }
}

function setupReveal() {
  if (reduce.matches || !("IntersectionObserver" in window)) return;
  revealObserver = new IntersectionObserver(entries => {
    let batch = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.style.setProperty("--reveal-i", batch++);
      entry.target.classList.add("is-in");
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -6% 0px", threshold: 0.12 });
  root.classList.add("motion-ready");
}

// The stat numbers count up from 0 once, when the strip comes into view. The HTML already holds the final values.
function setupCountUp() {
  const strip = document.getElementById("stats");
  const numbers = strip ? [...strip.querySelectorAll("[data-count-to]")] : [];
  if (!numbers.length || reduce.matches || !("IntersectionObserver" in window)) return;
  const finish = () => numbers.forEach(n => { n.textContent = n.dataset.countTo; });
  // Screen readers get the real number at once; only the visible digits count up.
  numbers.forEach(n => {
    const real = document.createElement("span");
    real.className = "visually-hidden";
    real.textContent = n.dataset.countTo;
    n.setAttribute("aria-hidden", "true");
    n.before(real);
    n.textContent = "0";
  });

  const observer = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return;
    observer.disconnect();
    const start = performance.now();
    const duration = 900;
    const step = now => {
      if (reduce.matches) { finish(); return; }
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      for (const n of numbers) {
        const value = String(Math.round(Number(n.dataset.countTo) * eased));
        if (n.textContent !== value) n.textContent = value;
      }
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, { threshold: 0.6 });
  observer.observe(strip);
  reduce.addEventListener("change", () => { if (reduce.matches) { observer.disconnect(); finish(); } }, { once: true });
}

// A few pixels of mouse parallax on the skyline layers. Mouse on a large screen only; never on touch.
function setupParallax(hero, sky) {
  let frame = 0;
  let x = 0;
  let y = 0;
  const apply = () => {
    frame = 0;
    sky.style.setProperty("--mx", x.toFixed(3));
    sky.style.setProperty("--my", y.toFixed(3));
  };
  hero.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse" || !finePointer.matches || reduce.matches) return;
    const box = hero.getBoundingClientRect();
    x = -((event.clientX - box.left) / box.width - 0.5) * 2;
    y = -((event.clientY - box.top) / box.height - 0.5) * 2;
    if (!frame) frame = requestAnimationFrame(apply);
  });
  hero.addEventListener("pointerleave", () => {
    x = 0;
    y = 0;
    if (!frame) frame = requestAnimationFrame(apply);
  });
}

// Loops pause when the tab is hidden and while the hero is scrolled out of view.
function setupPausing(hero) {
  const sync = () => root.classList.toggle("motion-paused", document.hidden);
  document.addEventListener("visibilitychange", sync);
  sync();
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => hero.classList.toggle("is-offscreen", !entry.isIntersecting)).observe(hero);
  }
}

export function setupMotion() {
  const hero = document.querySelector(".hero");
  const sky = document.getElementById("hero-sky");
  setupReveal();
  setupCountUp();
  if (hero) setupPausing(hero);
  if (hero && sky) setupParallax(hero, sky);
  reduce.addEventListener("change", () => { if (reduce.matches) revealAll(); });
  // If any later script fails, show everything rather than leave content waiting for a reveal.
  window.addEventListener("error", revealAll);
  window.addEventListener("unhandledrejection", revealAll);
}
