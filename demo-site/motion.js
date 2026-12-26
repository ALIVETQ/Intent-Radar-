// Home page motion, presentation only: nothing here talks to the tracker or the network.
// With prefers-reduced-motion nothing moves. Phones show only the city behind the words, so the walk is skipped there.

const still = matchMedia("(prefers-reduced-motion: reduce), (max-width: 639px)");

// The hero map: the route draws itself from the room to campus, then a student walks it with live directions.
// Every part shares one looping timeline, so they stay in step. The route and pins come from tools/hero-map.py.
const LOOP = 26000;
const DRAWN = 0.07;     // the route has finished drawing
const LEAVE = 0.085;
const ARRIVE = 0.86;
const FADE = 0.96;
const TURNS = [0.58, 0.934];   // how far along the route the bridge ends and the turn comes
const SAMPLES = 90;
const STRIDE = 0.63;    // how far one full step carries the student, as a part of their height
const ROLL = 0.006;     // how long a number or direction takes to roll over

const onWalk = t => LEAVE + (ARRIVE - LEAVE) * t;

// Keyframes that roll a stacked list up one line at each of the given moments.
function rolling(moments, lines) {
  const at = i => `translateY(${(-100 * i) / lines}%)`;
  const frames = [{ offset: 0, transform: at(0) }];
  moments.forEach((t, i) => frames.push(
    { offset: onWalk(t), transform: at(i), easing: "ease-out" },
    { offset: onWalk(t) + ROLL, transform: at(i + 1) },
  ));
  return [...frames, { offset: 1, transform: at(moments.length) }];
}

function animateRoute(map) {
  const $ = selector => map.querySelector(selector);
  const route = $(".route-line");
  const { width, height } = route.ownerSVGElement.viewBox.baseVal;
  const length = route.getTotalLength();

  const move = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const here = route.getPointAtLength((length * i) / SAMPLES);
    // The mover is as big as the map, so percentages stay right at every screen size.
    move.push({ offset: onWalk(i / SAMPLES), transform: `translate(${(here.x / width) * 100}%, ${(here.y / height) * 100}%)` });
  }
  // Steps are timed from the real walking speed, so the feet do not slide.
  const speed = (length * map.querySelector(".map-world").offsetWidth) / width / (LOOP * (ARRIVE - LEAVE));
  map.style.setProperty("--step", `${Math.round(($(".walker-face").offsetHeight * STRIDE) / speed)}ms`);
  const corner = onWalk(TURNS[1]);
  const hold = frames => [{ ...frames[0], offset: 0 }, ...frames, { ...frames.at(-1), offset: 1 }];
  const draw = [
    { offset: 0, strokeDashoffset: 1, opacity: 1, easing: "cubic-bezier(.65, 0, .35, 1)" },
    { offset: DRAWN, strokeDashoffset: 0, opacity: 1 },
    { offset: FADE, strokeDashoffset: 0, opacity: 1 },
    { offset: 1, strokeDashoffset: 0, opacity: 0 },
  ];
  const whileWalking = [
    { offset: 0, opacity: 0 }, { offset: DRAWN, opacity: 0 }, { offset: LEAVE, opacity: 1 },
    { offset: ARRIVE, opacity: 1 }, { offset: ARRIVE + 0.015, opacity: 0 }, { offset: 1, opacity: 0 },
  ];
  const parts = [
    [".route-edge", draw],
    [".route-line", draw],
    [".route-done", [
      { offset: 0, strokeDashoffset: 1, opacity: 1 }, { offset: LEAVE, strokeDashoffset: 1, opacity: 1 },
      { offset: ARRIVE, strokeDashoffset: 0, opacity: 1 }, { offset: FADE, strokeDashoffset: 0, opacity: 1 },
      { offset: 1, strokeDashoffset: 0, opacity: 0 },
    ]],
    [".map-mover", hold(move)],
    [".map-mover", whileWalking],
    // The last street runs up and to the left, so the student turns with it.
    [".walker-face", [
      { offset: 0, transform: "scaleX(1)" }, { offset: corner, transform: "scaleX(1)" },
      { offset: corner + 0.006, transform: "scaleX(-1)" }, { offset: 1, transform: "scaleX(-1)" },
    ]],
    [".trip-mins", rolling([1, 2, 3, 4, 5].map(n => n / 6), 6)],
    [".trip-icons .trip-steps", rolling(TURNS, TURNS.length + 1)],
    [".trip-names .trip-steps", rolling(TURNS, TURNS.length + 1)],
    // The directions sit ahead of the student at the start and behind it at the end, so they stay on screen.
    [".trip", hold([{ offset: LEAVE, transform: "translateX(-20%)" }, { offset: ARRIVE, transform: "translateX(-80%)" }])],
    [".is-campus > span", [
      { offset: 0, transform: "translate(-50%, 0)" }, { offset: ARRIVE, transform: "translate(-50%, 0)", easing: "ease-out" },
      { offset: ARRIVE + 0.016, transform: "translate(-50%, -12px) scale(1.12)", easing: "ease-in-out" },
      { offset: ARRIVE + 0.036, transform: "translate(-50%, 0) scale(1.06)" }, { offset: FADE, transform: "translate(-50%, 0) scale(1.06)" },
      { offset: 1, transform: "translate(-50%, 0)" },
    ]],
    [".stop-ring", [
      { offset: 0, transform: "scale(.2)", opacity: 0 }, { offset: ARRIVE, transform: "scale(.2)", opacity: 0 },
      { offset: ARRIVE + 0.004, transform: "scale(.3)", opacity: .5, easing: "ease-out" },
      { offset: ARRIVE + 0.09, transform: "scale(1)", opacity: 0 }, { offset: 1, transform: "scale(1)", opacity: 0 },
    ]],
  ];
  map.classList.add("is-live");
  parts.forEach(([selector, frames]) => $(selector).animate(frames, { duration: LOOP, iterations: Infinity }));
  return map.getAnimations({ subtree: true });   // with the CSS walk cycle, so that pauses too
}

export function setupMotion() {
  const map = document.getElementById("route-map");
  let running = [];
  let inView = true;
  // Paused while the tab is hidden or the map is scrolled away; a still map with reduced motion or on a phone.
  const sync = () => {
    if (still.matches) {
      running.forEach(a => a.cancel());
      running = [];
      map.classList.remove("is-live");
      return;
    }
    if (!running.length) running = animateRoute(map);
    running.forEach(a => (inView && !document.hidden ? a.play() : a.pause()));
  };
  document.addEventListener("visibilitychange", sync);
  still.addEventListener("change", sync);
  new IntersectionObserver(entries => { inView = entries.at(-1).isIntersecting; sync(); }, { rootMargin: "250px" }).observe(map);
  sync();
}
