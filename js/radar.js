import { RULES } from "./scoring.js";
import { REDUCED, el, setText } from "./ui.js";

const SIZE = 800;
const CENTRE = SIZE / 2;
const SWEEP_MS = 8000;
const RINGS = { High: 110, Medium: 200, Potential: 290, Low: 365 };
// The centre carries the High count, so the High band starts here rather than at the middle.
const INNER = 64;
const BAND_PAD = 6;
const MIN_GAP = 14;
const NUDGE_DEG = 5;
const NUDGE_TRIES = 72;
const LABEL_ANGLE = 35;
const NAME_FLIP_X = 640;
const TRAIL_MS = 900;
const PING_MS = 900;
const MOVED_MS = 3000;

const t = RULES.buckets;
const ANCHORS = [[100, INNER], [t.High, RINGS.High], [t.Medium, RINGS.Medium], [t.Potential, RINGS.Potential], [0, RINGS.Low]];
const BANDS = {
  High: [INNER, RINGS.High - BAND_PAD],
  Medium: [RINGS.High + BAND_PAD, RINGS.Medium - BAND_PAD],
  Potential: [RINGS.Medium + BAND_PAD, RINGS.Potential - BAND_PAD],
  Low: [RINGS.Potential + BAND_PAD, RINGS.Low - BAND_PAD],
};
const RING_LABELS = [
  ["High", `High ${t.High}+`],
  ["Medium", `Medium ${t.Medium}-${t.High - 1}`],
  ["Potential", `Potential ${t.Potential}-${t.Medium - 1}`],
  ["Low", `Low 0-${t.Potential - 1}`],
];

export function radiusFor(score, bucket) {
  let r = RINGS.Low;
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    const [s1, r1] = ANCHORS[i], [s2, r2] = ANCHORS[i + 1];
    if (score <= s1 && score >= s2) { r = r1 + (r2 - r1) * (s1 - score) / (s1 - s2); break; }
  }
  const [lo, hi] = BANDS[bucket];
  return Math.min(hi, Math.max(lo, r));
}

export function angleFor(phone) {
  let hash = 2166136261;
  for (const ch of String(phone)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return (hash >>> 0) % 360;
}

const point = (r, deg) => {
  const rad = deg * Math.PI / 180;
  return { x: CENTRE + r * Math.sin(rad), y: CENTRE - r * Math.cos(rad) };
};

const firstName = lead => (lead.name || lead.phone).trim().split(/\s+/)[0];

function glintDelay(angle) {
  const due = angle / 360 * SWEEP_MS - performance.now();
  return `${((due % SWEEP_MS) + SWEEP_MS) % SWEEP_MS - SWEEP_MS}ms`;
}

export function createRadar(stage, { onOpen }) {
  const svg = stage.querySelector(".radar-svg");
  const trails = stage.querySelector("#radar-trails");
  const layer = stage.querySelector("#blips");
  const count = stage.querySelector("#radar-count");
  const tip = stage.querySelector("#radar-tip");
  const tipName = stage.querySelector("#radar-tip-name");
  const tipScore = stage.querySelector("#radar-tip-score");
  const tipAction = stage.querySelector("#radar-tip-action");
  const blips = new Map();
  let first = true;

  stage.querySelector("#radar-labels").append(...RING_LABELS.map(([bucket, text]) => {
    const p = point(RINGS[bucket], LABEL_ANGLE);
    const label = el("span", "ring-label label", text);
    label.dataset.bucket = bucket;
    label.style.left = `${p.x / SIZE * 100}%`;
    label.style.top = `${p.y / SIZE * 100}%`;
    return label;
  }));

  function place(key, r, preferred) {
    let angle = preferred;
    for (let i = 0; i < NUDGE_TRIES; i++) {
      const p = point(r, angle);
      const clash = [...blips.entries()].some(([other, b]) => other !== key && Math.hypot(b.x - p.x, b.y - p.y) < MIN_GAP);
      if (!clash) break;
      angle = (angle + NUDGE_DEG) % 360;
    }
    return angle;
  }

  function showTip(blip) {
    setText(tipName, blip.lead.name || blip.lead.phone);
    setText(tipScore, `${blip.result.bucket} · ${blip.result.score}`);
    setText(tipAction, blip.result.nextAction.title);
    tip.style.left = `${blip.x / SIZE * 100}%`;
    tip.style.top = `${blip.y / SIZE * 100}%`;
    tip.classList.toggle("is-below", blip.y < 160);
    tip.classList.toggle("is-left", blip.x > SIZE - 140);
    tip.classList.toggle("is-right", blip.x < 140);
    tip.hidden = false;
  }

  function hideTip() { tip.hidden = true; }

  function create(key) {
    const button = el("button", "blip");
    button.type = "button";
    button.dataset.key = key;
    const dot = el("span", "blip-dot");
    const name = el("span", "blip-name");
    const moved = el("span", "blip-moved label");
    button.append(dot, name, moved);
    const blip = { button, dot, name, moved, x: 0, y: 0 };
    button.addEventListener("click", () => onOpen(key, button));
    button.addEventListener("pointerenter", () => showTip(blip));
    button.addEventListener("pointerleave", hideTip);
    button.addEventListener("focus", () => showTip(blip));
    button.addEventListener("blur", hideTip);
    layer.append(button);
    return blip;
  }

  function trail(from, to) {
    if (REDUCED) return;
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("class", "trail");
    line.setAttribute("x1", from.x); line.setAttribute("y1", from.y);
    line.setAttribute("x2", to.x); line.setAttribute("y2", to.y);
    line.setAttribute("pathLength", "1");
    trails.append(line);
    setTimeout(() => line.remove(), TRAIL_MS);
  }

  function ping(blip) {
    if (REDUCED) return;
    const ring = el("span", "blip-ping");
    blip.button.append(ring);
    setTimeout(() => ring.remove(), PING_MS);
  }

  function render(items, filter) {
    const keys = new Set(items.map(i => i.lead.phone));
    for (const [key, blip] of blips) {
      if (!keys.has(key)) { blip.button.remove(); blips.delete(key); }
    }

    const ordered = first ? [...items].sort((a, b) => a.lead.phone.localeCompare(b.lead.phone)) : items;
    for (const item of ordered) {
      const { lead, result } = item;
      const key = lead.phone;
      let blip = blips.get(key);
      const isNew = !blip;
      if (isNew) {
        blip = create(key);
        blips.set(key, blip);
      }
      const r = radiusFor(result.score, result.bucket);
      if (isNew) {
        blip.angle = place(key, r, angleFor(key));
        blip.dot.style.setProperty("--delay", glintDelay(blip.angle));
      }
      const p = point(r, blip.angle);
      const before = { x: blip.x, y: blip.y, bucket: blip.result && blip.result.bucket };
      blip.lead = lead;
      blip.result = result;

      if (blip.x !== p.x || blip.y !== p.y) {
        blip.x = p.x; blip.y = p.y;
        blip.button.style.setProperty("--x", p.x.toFixed(1));
        blip.button.style.setProperty("--y", p.y.toFixed(1));
        blip.button.classList.toggle("is-left", p.x > NAME_FLIP_X);
        if (!isNew) trail(before, p);
      }
      if (blip.button.dataset.bucket !== result.bucket) {
        blip.button.dataset.bucket = result.bucket;
        if (!isNew && before.bucket) {
          blip.moved.textContent = `${before.bucket} → ${result.bucket}`;
          blip.button.classList.add("is-moved");
          clearTimeout(blip.movedTimer);
          blip.movedTimer = setTimeout(() => blip.button.classList.remove("is-moved"), MOVED_MS);
        }
      }
      setText(blip.name, firstName(lead));
      const label = `${lead.name || lead.phone}, ${result.bucket}, score ${result.score}`;
      if (blip.button.getAttribute("aria-label") !== label) blip.button.setAttribute("aria-label", label);
      const dimmed = filter !== "All" && result.bucket !== filter;
      if (blip.button.classList.contains("is-dimmed") !== dimmed) blip.button.classList.toggle("is-dimmed", dimmed);

      if (isNew && !first) {
        blip.button.classList.add("is-new");
        ping(blip);
      }
    }

    const high = String(items.filter(i => i.result.bucket === "High").length);
    setText(count, high);
    first = false;
  }

  function show() {
    svg.style.setProperty("--sweep-delay", `${-(performance.now() % SWEEP_MS)}ms`);
    for (const blip of blips.values()) blip.dot.style.setProperty("--delay", glintDelay(blip.angle));
  }

  return { render, show, hideTip };
}
