import { PROPERTIES } from "./data.js";

// Original illustrations, drawn as inline SVG. Landmarks are generic shapes, not real buildings or logos.

let uid = 0;
const nextId = () => `a${++uid}`;

// Small deterministic random so each city or property always looks the same.
function seeded(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const INK = "#ECEAE3";
const LIME = "#D4FF3C";

/* ---------- Skyline parts (baseline y = 200 in a 400 x 200 box) ---------- */

const rect = (x, y, w, h, fill, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;

function blocks(rand, fill, count, minH, maxH, y = 200, x0 = -10, x1 = 410) {
  let out = "";
  let x = x0;
  for (let i = 0; i < count && x < x1; i++) {
    const w = 14 + rand() * 26;
    const h = minH + rand() * (maxH - minH);
    out += rect(x.toFixed(1), (y - h).toFixed(1), w.toFixed(1), h.toFixed(1), fill);
    x += w + rand() * 4;
  }
  return out;
}

function windows(rand, count, area) {
  let out = "";
  for (let i = 0; i < count; i++) {
    const x = area.x + rand() * area.w;
    const y = area.y + rand() * area.h;
    out += rect(x.toFixed(1), y.toFixed(1), 2.4, 2.4, LIME, `opacity="${(.35 + rand() * .5).toFixed(2)}"`);
  }
  return out;
}

const L = {
  clockTower: (x, h, f) => `${rect(x, 200 - h, 16, h, f)}<path d="M${x - 2} ${200 - h} L${x + 8} ${176 - h} L${x + 18} ${200 - h}Z" fill="${f}"/><circle cx="${x + 8}" cy="${212 - h}" r="5" fill="none" stroke="${LIME}" stroke-opacity=".7"/>`,
  spire: (x, h, f) => `${rect(x, 200 - h * .55, 14, h * .55, f)}<path d="M${x} ${200 - h * .55} L${x + 7} ${200 - h} L${x + 14} ${200 - h * .55}Z" fill="${f}"/>`,
  dome: (x, w, h, f) => `${rect(x, 200 - h, w, h, f)}<path d="M${x + 4} ${200 - h} A${w / 2 - 4} ${w / 2 - 4} 0 0 1 ${x + w - 4} ${200 - h}Z" fill="${f}"/>${rect(x + w / 2 - 1, 200 - h - w / 2 - 6, 2, 10, f)}`,
  wheel: (x, r, f) => `<g stroke="${f}" stroke-width="2" fill="none"><circle cx="${x}" cy="${196 - r}" r="${r}"/>${[0, 45, 90, 135].map(a => { const rad = a * Math.PI / 180; return `<line x1="${x - r * Math.cos(rad)}" y1="${196 - r - r * Math.sin(rad)}" x2="${x + r * Math.cos(rad)}" y2="${196 - r + r * Math.sin(rad)}"/>`; }).join("")}<path d="M${x - 10} 200 L${x} ${196 - r} L${x + 10} 200"/></g>`,
  tower: (x, w, h, f) => `${rect(x, 200 - h, w, h, f)}${rect(x + w / 2 - 1, 186 - h, 2, 14, f)}`,
  round: (x, w, h, f) => `<rect x="${x}" y="${200 - h}" width="${w}" height="${h}" rx="${w / 2}" fill="${f}"/>`,
  chimney: (x, h, f) => rect(x, 200 - h, 7, h, f),
  crane: (x, h, f) => `<g stroke="${f}" stroke-width="2.5" fill="none"><path d="M${x} 200 V${200 - h} H${x + 60} M${x} ${200 - h} L${x - 18} ${200 - h} M${x + 44} ${200 - h} V${214 - h}"/></g>`,
  castle: (x, w, h, f) => `<path d="M${x} 200 V${200 - h} ${Array.from({ length: Math.floor(w / 8) }, (_, i) => `h4 v-5 h4 v5`).join(" ")} V200Z" fill="${f}"/>`,
  hill: (x, w, h, f) => `<path d="M${x} 200 Q${x + w / 2} ${200 - h * 2} ${x + w} 200Z" fill="${f}"/>`,
  arch: (x1, x2, y, f) => `<path d="M${x1} ${y} Q${(x1 + x2) / 2} ${y - 34} ${x2} ${y}" stroke="${f}" stroke-width="3" fill="none"/>${rect(x1, y - 3, x2 - x1, 3, f)}`,
  suspension: (x1, x2, f) => `<g stroke="${f}" fill="none" stroke-width="2"><path d="M${x1} 120 V200 M${x2} 120 V200"/><path d="M${x1} 122 Q${(x1 + x2) / 2} 176 ${x2} 122"/><path d="M${x1 - 30} 170 H${x2 + 30}" stroke-width="3"/></g>`,
};

// One recipe per city: a sky tint, a sun or moon, and a few generic landmarks.
const CITY_RECIPES = {
  london: { sky: "#1a2230", moon: [296, 50], mid: f => L.clockTower(150, 120, f) + L.wheel(240, 40, f) + L.spire(84, 96, f) + L.tower(300, 20, 104, f) },
  birmingham: { sky: "#2a1f1a", moon: [110, 54], sun: true, mid: f => L.round(200, 30, 120, f) + L.arch(70, 160, 186, f) + L.tower(290, 22, 96, f) + L.chimney(255, 70, f) },
  manchester: { sky: "#1d2420", moon: [290, 46], mid: f => L.chimney(84, 90, f) + L.chimney(102, 72, f) + L.tower(170, 26, 140, f) + L.crane(236, 110, f) },
  leeds: { sky: "#22202a", moon: [108, 46], mid: f => L.dome(150, 60, 70, f) + L.clockTower(248, 100, f) + L.spire(300, 84, f) },
  bristol: { sky: "#1a2622", moon: [296, 42], mid: f => L.hill(10, 150, 40, f) + L.hill(250, 150, 46, f) + L.suspension(120, 280, f) },
  glasgow: { sky: "#1c1f2a", moon: [104, 50], mid: f => L.crane(76, 120, f) + L.spire(196, 118, f) + L.spire(232, 92, f) + L.arch(262, 340, 188, f) },
  edinburgh: { sky: "#241c22", moon: [300, 44], mid: f => L.hill(40, 200, 44, f) + L.castle(90, 96, 74, f) + L.spire(250, 126, f) + L.dome(290, 40, 60, f) },
  nottingham: { sky: "#1f241c", moon: [108, 50], sun: true, mid: f => L.hill(150, 160, 30, f) + L.castle(186, 80, 62, f) + L.spire(86, 110, f) + L.dome(284, 46, 56, f) },
};

function skyBits(id, sky, moon, sun) {
  const [mx, my] = moon;
  const body = sun ? LIME : INK;
  return `<defs>
      <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1010"/><stop offset="1" stop-color="${sky}"/></linearGradient>
      <radialGradient id="${id}g"><stop offset="0" stop-color="${body}" stop-opacity=".3"/><stop offset="1" stop-color="${body}" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}h"><stop offset="0" stop-color="${LIME}" stop-opacity=".12"/><stop offset="1" stop-color="${LIME}" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="400" height="200" fill="url(#${id}s)"/>
    <circle cx="${mx}" cy="${my}" r="40" fill="url(#${id}g)"/>
    <circle cx="${mx}" cy="${my}" r="${sun ? 11 : 9}" fill="${body}" opacity="${sun ? .75 : .9}"/>
    <ellipse cx="200" cy="200" rx="230" ry="60" fill="url(#${id}h)"/>`;
}

export function citySkyline(slug, name) {
  const recipe = CITY_RECIPES[slug] || { sky: "#1c2224", moon: [300, 46], mid: () => "" };
  const rand = seeded(slug);
  const id = nextId();
  const far = blocks(rand, "#273133", 24, 30, 80);
  const mid = recipe.mid("#3b4a4a", rand);
  const front = blocks(rand, "#131718", 20, 14, 40);
  const lights = windows(rand, 26, { x: 0, y: 150, w: 400, h: 44 });
  return `<svg class="art" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" role="img" aria-label="Illustrated skyline of ${name}">
    ${skyBits(id, recipe.sky, recipe.moon, recipe.sun)}
    <g opacity=".85">${far}</g>${mid}${front}${lights}</svg>`;
}

// A wide panorama drawn twice side by side, so the hero can scroll it in a seamless loop.
export function heroSkyline(layer) {
  const rand = seeded(`hero-${layer}`);
  const fill = layer === "far" ? "#1d2426" : "#151a1b";
  let panel = "";
  const slugs = Object.keys(CITY_RECIPES);
  for (let i = 0; i < 4; i++) {
    panel += `<g transform="translate(${i * 400} 0)">${blocks(rand, fill, 22, layer === "far" ? 40 : 18, layer === "far" ? 110 : 60)}${layer === "far" ? CITY_RECIPES[slugs[i * 2 % slugs.length]].mid(fill) : windows(rand, 18, { x: 0, y: 160, w: 400, h: 34 })}</g>`;
  }
  return `<svg viewBox="0 0 3200 200" preserveAspectRatio="xMinYMax slice" aria-hidden="true">${panel}<g transform="translate(1600 0)">${panel}</g></svg>`;
}

/* ---------- Room interiors (400 x 250) ---------- */

// Five colour moods; each property starts on a different one so cards look distinct.
const MOODS = [
  { wall: "#1c2a2a", wall2: "#243534", floor: "#121a19", wood: "#6b4f3a", fabric: "#3f8f86", soft: "#cfd6cf" },
  { wall: "#2a201c", wall2: "#36291f", floor: "#1a1411", wood: "#7a5a3f", fabric: "#b46a4c", soft: "#e6d6c4" },
  { wall: "#241c26", wall2: "#30243a", floor: "#16121a", wood: "#5e4a3e", fabric: "#7d5a8c", soft: "#d9cfe0" },
  { wall: "#22251a", wall2: "#2d3221", floor: "#15170f", wood: "#6d5b3b", fabric: "#8c9a4a", soft: "#e2e3cc" },
  { wall: "#1b2028", wall2: "#252c37", floor: "#11151a", wood: "#5a4c40", fabric: "#4f6f9a", soft: "#d3dae4" },
];

// Position in the data decides where a property starts in the scene and mood cycles.
const offset = property => Math.max(0, PROPERTIES.findIndex(p => p.id === property.id));
const mood = (property, n) => MOODS[(offset(property) + n) % MOODS.length];

const window_ = (x, y, w, h, c, rand) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#0f1416" stroke="${c.wall2}" stroke-width="5"/>
  <g>${blocks(rand, "#1f282a", 8, 10, h * .6, y + h, x + 3, x + w - 3)}</g>
  <circle cx="${x + w * .75}" cy="${y + h * .3}" r="6" fill="${INK}" opacity=".8"/>
  <line x1="${x + w / 2}" y1="${y}" x2="${x + w / 2}" y2="${y + h}" stroke="${c.wall2}" stroke-width="4"/>`;

const plant = (x, y, c) => `<path d="M${x} ${y} q-14 -26 -4 -44 M${x} ${y} q12 -24 22 -36 M${x} ${y} q2 -30 -2 -54" stroke="${LIME}" stroke-opacity=".75" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M${x - 14} ${y} h28 l-4 26 h-20z" fill="${c.wood}"/>`;

const lampGlow = (x, y, id) => `<circle cx="${x}" cy="${y}" r="46" fill="url(#${id}l)"/>`;

const SCENES = [
  // bedroom with a window
  (c, rand, id) => `${window_(220, 34, 140, 96, c, rand)}
    <rect x="34" y="150" width="210" height="52" rx="6" fill="${c.wood}"/>
    <rect x="40" y="138" width="200" height="26" rx="8" fill="${c.soft}"/>
    <rect x="44" y="124" width="56" height="22" rx="8" fill="${INK}" opacity=".85"/>
    <rect x="110" y="140" width="130" height="30" rx="6" fill="${c.fabric}"/>
    <rect x="262" y="160" width="40" height="42" rx="3" fill="${c.wood}"/>
    <path d="M272 160 l10 -26 l10 26z" fill="${c.soft}"/>${lampGlow(282, 140, id)}
    <ellipse cx="160" cy="226" rx="120" ry="12" fill="${c.fabric}" opacity=".35"/>`,
  // study corner
  (c, rand, id) => `<rect x="40" y="40" width="130" height="8" fill="${c.wood}"/><rect x="40" y="86" width="130" height="8" fill="${c.wood}"/>
    ${[0, 1, 2, 3, 4].map(i => `<rect x="${48 + i * 16}" y="${50 + (i % 2) * 4}" width="11" height="${36 - (i % 2) * 4}" fill="${i % 2 ? c.fabric : c.soft}"/>`).join("")}
    <rect x="60" y="150" width="220" height="10" rx="2" fill="${c.wood}"/><rect x="70" y="160" width="8" height="54" fill="${c.wood}"/><rect x="262" y="160" width="8" height="54" fill="${c.wood}"/>
    <rect x="140" y="118" width="70" height="32" rx="3" fill="#0f1416" stroke="${c.soft}" stroke-width="3"/><rect x="132" y="148" width="86" height="4" fill="${c.soft}"/>
    <path d="M240 150 v-34 l24 -18" stroke="${INK}" stroke-width="4" fill="none"/><path d="M256 92 l20 8 l-8 14z" fill="${INK}"/>${lampGlow(270, 112, id)}
    <rect x="296" y="168" width="44" height="40" rx="6" fill="${c.fabric}"/>${plant(352, 190, c)}`,
  // kitchen
  (c, rand, id) => `<rect x="20" y="40" width="360" height="54" rx="3" fill="${c.wall2}"/>${[0, 1, 2, 3, 4].map(i => `<rect x="${28 + i * 70}" y="46" width="62" height="42" rx="2" fill="${c.wood}"/>`).join("")}
    <rect x="20" y="140" width="360" height="12" fill="${c.soft}"/><rect x="20" y="152" width="360" height="56" fill="${c.wood}"/>
    <rect x="70" y="128" width="50" height="12" rx="2" fill="#0f1416"/><circle cx="84" cy="134" r="4" fill="${LIME}" opacity=".7"/>
    <path d="M250 140 q0 -26 16 -26 q16 0 16 26z" fill="${INK}" opacity=".85"/>
    <line x1="150" y1="0" x2="150" y2="110" stroke="${c.soft}" stroke-width="2"/><path d="M136 110 h28 l-6 12 h-16z" fill="${c.soft}"/>${lampGlow(150, 120, id)}
    <rect x="300" y="186" width="30" height="8" fill="${c.fabric}"/><rect x="312" y="194" width="6" height="30" fill="${c.fabric}"/>`,
  // lounge
  (c, rand, id) => `<rect x="150" y="44" width="100" height="70" rx="3" fill="#0f1416" stroke="${c.soft}" stroke-width="4"/>
    <path d="M160 104 l26 -30 l20 18 l14 -12 l22 24z" fill="${c.fabric}"/><circle cx="226" cy="64" r="7" fill="${LIME}" opacity=".7"/>
    <rect x="70" y="140" width="250" height="56" rx="12" fill="${c.fabric}"/><rect x="58" y="128" width="34" height="78" rx="10" fill="${c.fabric}"/><rect x="298" y="128" width="34" height="78" rx="10" fill="${c.fabric}"/>
    <rect x="100" y="134" width="44" height="30" rx="8" fill="${c.soft}"/><rect x="248" y="134" width="44" height="30" rx="8" fill="${INK}" opacity=".8"/>
    <rect x="150" y="212" width="100" height="8" rx="3" fill="${c.wood}"/>
    <path d="M362 214 V96 l-16 -20" stroke="${INK}" stroke-width="3" fill="none"/><path d="M332 70 h28 l-6 14 h-16z" fill="${c.soft}"/>${lampGlow(346, 86, id)}
    ${plant(30, 214, c)}`,
];

const SCENE_NAMES = ["bedroom", "study desk", "kitchen", "lounge"];

export function roomArt(property, n = 0) {
  const c = mood(property, n);
  const rand = seeded(`${property.id}-${n}`);
  const id = nextId();
  const which = (offset(property) + n) % SCENES.length;
  const scene = SCENES[which](c, rand, id);
  return `<svg class="art" viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Illustration of the ${SCENE_NAMES[which]} at ${property.name}">
    <defs><radialGradient id="${id}l"><stop offset="0" stop-color="${LIME}" stop-opacity=".28"/><stop offset="1" stop-color="${LIME}" stop-opacity="0"/></radialGradient></defs>
    <rect width="400" height="250" fill="${c.wall}"/><rect y="200" width="400" height="50" fill="${c.floor}"/>${scene}</svg>`;
}

/* ---------- Map placeholder ---------- */

export function mapArt(property, university, miles) {
  const rand = seeded(property.id);
  const px = 120 + rand() * 60;
  const py = 120 + rand() * 40;
  const dist = Math.min(260, 60 + miles * 70);
  const ux = Math.min(560, px + dist);
  const uy = 60 + rand() * 60;
  const streets = Array.from({ length: 9 }, (_, i) => `<line x1="${i * 80 - 40 + rand() * 30}" y1="0" x2="${i * 80 + rand() * 40}" y2="240" stroke="#262b2c" stroke-width="${i % 3 ? 2 : 5}"/>`).join("")
    + Array.from({ length: 5 }, (_, i) => `<line x1="0" y1="${i * 55 + 10}" x2="640" y2="${i * 55 + 20 + rand() * 20}" stroke="#262b2c" stroke-width="${i % 2 ? 2 : 4}"/>`).join("");
  return `<svg class="art" viewBox="0 0 640 240" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Simplified map: ${property.name} is about ${miles} miles from ${university}">
    <rect width="640" height="240" fill="#151919"/>${streets}
    <path d="M0 200 C120 170 220 230 360 196 S560 150 640 176" stroke="#1d2a2e" stroke-width="22" fill="none"/>
    <rect x="${ux - 90}" y="150" width="70" height="44" rx="4" fill="#1a2420"/>
    <path d="M${px} ${py} Q${(px + ux) / 2} ${Math.min(py, uy) - 30} ${ux} ${uy}" stroke="${LIME}" stroke-width="2.5" stroke-dasharray="6 6" fill="none"/>
    <rect x="${ux - 8}" y="${uy - 8}" width="16" height="16" rx="2" fill="${INK}"/>
    <path d="M${px} ${py + 2} c-10 -14 -14 -20 -14 -28 a14 14 0 0 1 28 0 c0 8 -4 14 -14 28z" fill="${LIME}"/><circle cx="${px}" cy="${py - 26}" r="5" fill="#121514"/></svg>`;
}

export function emptyArt() {
  return `<svg viewBox="0 0 160 110" role="img" aria-label="No homes found">
    <path d="M30 96 V56 L62 30 L94 56 V96Z" fill="none" stroke="#3A3D3C" stroke-width="3"/><rect x="54" y="70" width="16" height="26" fill="none" stroke="#3A3D3C" stroke-width="3"/>
    <circle cx="112" cy="54" r="20" fill="none" stroke="${LIME}" stroke-width="3"/><line x1="126" y1="68" x2="146" y2="88" stroke="${LIME}" stroke-width="4" stroke-linecap="round"/></svg>`;
}

/* ---------- Icons (24 x 24, stroked) ---------- */

const ICON_PATHS = {
  search: `<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>`,
  heart: `<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>`,
  chat: `<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/>`,
  wifi: `<path d="M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0"/><circle cx="12" cy="19" r="1"/>`,
  laundry: `<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="13" r="4.5"/><path d="M8 6h2"/>`,
  shield: `<path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>`,
  bike: `<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7"/>`,
  gym: `<path d="M6 8v8M18 8v8M3 10v4M21 10v4M6 12h12"/>`,
  book: `<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>`,
  bolt: `<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>`,
  film: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M3 15h18M8 5v14M16 5v14"/>`,
  leaf: `<path d="M5 19c0-9 6-14 14-14 0 8-5 14-14 14z"/><path d="M5 19l8-8"/>`,
  sun: `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>`,
  water: `<path d="M3 15c3 0 3-2 6-2s3 2 6 2 3-2 6-2M3 19c3 0 3-2 6-2s3 2 6 2 3-2 6-2"/><path d="M12 3c2 3 4 5 4 7a4 4 0 0 1-8 0c0-2 2-4 4-7z"/>`,
  lock: `<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>`,
  sofa: `<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><rect x="2" y="11" width="20" height="7" rx="2"/><path d="M5 18v2M19 18v2"/>`,
  coin: `<circle cx="12" cy="12" r="8"/><path d="M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5 1-2.5 2s1 1.6 2.5 2 2.5 1 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 6.5v1.5M12 16v1.5"/>`,
  clock: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>`,
  walk: `<circle cx="13" cy="4" r="1.6"/><path d="M11 21l2-6-3-3 1-5 3 3 3 1M9 12l-2 4"/>`,
  car: `<path d="M4 16v-4l2-5h12l2 5v4z"/><circle cx="7.5" cy="16.5" r="1.5"/><circle cx="16.5" cy="16.5" r="1.5"/>`,
  pin: `<path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>`,
  chevron: `<path d="M7 10l5 5 5-5"/>`,
  close: `<path d="M6 6l12 12M18 6L6 18"/>`,
  left: `<path d="M15 6l-6 6 6 6"/>`,
  right: `<path d="M9 6l6 6-6 6"/>`,
  star: `<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>`,
  grid: `<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>`,
};

export function icon(name, label = "") {
  const a11y = label ? `role="img" aria-label="${label}"` : `aria-hidden="true"`;
  return `<svg viewBox="0 0 24 24" ${a11y}>${ICON_PATHS[name] || ""}</svg>`;
}

// Amenities shown on the detail page: three every property has, plus one per tag.
const TAG_ICONS = {
  "Bills included": "bolt", "Gym on site": "gym", "Quiet floors": "book", "Study pods": "book",
  "24/7 reception": "clock", "Canal views": "water", "River views": "water", "Bike store": "bike",
  "Cinema room": "film", "Garden courtyard": "leaf", "Rooftop terrace": "sun", "Smart locks": "lock",
  "Budget friendly": "coin", "Common room": "sofa",
};

export function amenities(property) {
  return [["Fast Wi-Fi", "wifi"], ["Laundry room", "laundry"], ["Secure entry", "shield"], ...property.tags.map(t => [t, TAG_ICONS[t] || "grid"])];
}

/* ---------- Optional photos ---------- */

// Photos are opt-in: list file names in images/photos.json, so missing files never cause 404s.
let photos = new Set();

export async function loadPhotos() {
  try {
    const res = await fetch("images/photos.json", { cache: "no-cache" });
    if (res.ok) photos = new Set(await res.json());
  } catch { /* no manifest: illustrations only */ }
}

export function media(property, n = 0) {
  for (const ext of ["webp", "jpg"]) {
    const file = `${property.id}-${n + 1}.${ext}`;
    if (photos.has(file)) return `<img class="media-photo" src="images/${file}" alt="Photo ${n + 1} of ${property.name}" loading="lazy">`;
  }
  return roomArt(property, n);
}
