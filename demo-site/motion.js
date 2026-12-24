// Home page motion, presentation only: nothing here talks to the tracker or the network.
// With prefers-reduced-motion nothing moves.

const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");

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
  setupStreet();
  setupPausing(document.querySelector(".hero"));
}
