// Home page motion, presentation only: nothing here talks to the tracker or the network.
// With prefers-reduced-motion nothing moves; content is hidden only once the scroll reveal has started.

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
  if (reduce.matches) return;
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
  if (reduce.matches) return;
  const strip = document.getElementById("stats");
  const numbers = [...strip.querySelectorAll("[data-count-to]")];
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
  new IntersectionObserver(([entry]) => hero.classList.toggle("is-offscreen", !entry.isIntersecting)).observe(hero);
}

// The street under the search box: the student leaves their room, walks to campus, goes in, and sets off again.
// The trip time comes from the distance, so the walking speed always matches the steps and the feet do not slide.
const WALK = { stride: 0.63, step: 620 };
const WAIT = { room: 1300, there: 3200 };

function setupStreet() {
  if (reduce.matches) return;
  const street = document.getElementById("street");
  const walker = street.querySelector(".walker");

  const measure = () => {
    const room = document.getElementById("street-room").getBoundingClientRect();
    const campus = document.getElementById("street-campus").getBoundingClientRect();
    const half = walker.offsetWidth / 2;
    const from = room.left + room.width * 0.7 - half;
    const to = campus.left + campus.width / 2 - half;
    const trip = (to - from) / (walker.offsetHeight * WALK.stride) * WALK.step;
    street.style.setProperty("--from", `${from.toFixed(1)}px`);
    street.style.setProperty("--to", `${to.toFixed(1)}px`);
    street.style.setProperty("--trip", `${Math.round(trip)}ms`);
  };
  const go = (step, next, wait) => {
    street.dataset.step = step;
    if (next) setTimeout(next, wait);
  };
  const start = () => go("room", () => go("walk"), WAIT.room);

  measure();
  new ResizeObserver(measure).observe(street);
  walker.addEventListener("animationend", event => {
    if (event.animationName === "street-walk") go("there", start, WAIT.there);
  });
  start();
}

export function setupMotion() {
  const hero = document.querySelector(".hero");
  const sky = document.getElementById("hero-sky");
  setupReveal();
  setupCountUp();
  setupStreet();
  setupPausing(hero);
  setupParallax(hero, sky);
  reduce.addEventListener("change", () => { if (reduce.matches) revealAll(); });
  // If any later script fails, show everything rather than leave content waiting for a reveal.
  window.addEventListener("error", revealAll);
  window.addEventListener("unhandledrejection", revealAll);
}
