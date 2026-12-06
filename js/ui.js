export const BUCKETS = ["High", "Medium", "Potential", "Low"];
export const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

const ENTER_CAP = 12;
const SKELETON_ROWS = 6;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function flip(container, mutate, ms = 450) {
  if (REDUCED) { mutate(); return; }
  const first = new Map([...container.children].map(node => [node.dataset.key, node.getBoundingClientRect()]));
  mutate();
  for (const node of container.children) {
    const f = first.get(node.dataset.key); if (!f) continue;
    const dy = f.top - node.getBoundingClientRect().top; if (!dy) continue;
    node.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }],
                 { duration: ms, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}

export function tween(node, to, ms = 600) {
  const from = Number(node.dataset.v ?? 0); node.dataset.v = to;
  if (REDUCED || from === to) { node.textContent = to; return; }
  const t0 = performance.now();
  const step = t => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    node.textContent = Math.round(from + (to - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function odometer(node, value) {
  const digits = String(value);
  if (node.dataset.v === digits) return;
  node.dataset.v = digits;
  node.setAttribute("aria-hidden", "true");
  if (node.children.length !== digits.length) {
    node.replaceChildren(...[...digits].map(() => {
      const column = el("span", "odometer-digit");
      for (let d = 0; d <= 9; d++) column.append(el("span", null, String(d)));
      return column;
    }));
    void node.offsetWidth;
  }
  [...digits].forEach((d, i) => node.children[i].style.setProperty("--d", d));
}

export function relativeTime(iso, now) {
  if (!iso) return "No activity yet";
  const seconds = Math.max(0, (now - new Date(iso)) / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  if (days < 2) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

function formatPoints(points) {
  if (points > 0) return `+${points}`;
  if (points < 0) return `−${Math.abs(points)}`;
  return "0";
}

function subLine(lead) {
  return [lead.course || "Course not given", lead.university || "University not chosen"].join(" · ");
}

function createRow(key) {
  const row = el("li", "row");
  row.dataset.key = key;

  const pill = el("span", "pill");
  const pillLabel = el("span");
  pill.append(el("span", "dot"), pillLabel);
  const bucketCell = el("div", "cell-bucket");
  bucketCell.append(pill);

  const name = el("span", "name");
  const sub = el("span", "sub");
  const leadCell = el("div", "cell-lead");
  leadCell.append(name, sub);

  const score = el("span", "score num");
  const heat = el("div", "heat");
  heat.setAttribute("aria-hidden", "true");
  const marker = el("span", "heat-marker");
  heat.append(marker);
  const scoreCell = el("div", "cell-score");
  scoreCell.append(score, heat);

  const chips = el("ul", "chips");
  chips.setAttribute("aria-label", "Top reasons");
  const flags = el("ul", "flags");
  flags.setAttribute("aria-label", "Flags");
  const whyCell = el("div", "cell-why");
  whyCell.append(chips, flags);

  const ago = el("span", "ago num");
  const owner = el("span", "owner");
  const metaCell = el("div", "cell-meta");
  metaCell.append(ago, owner);

  const action = el("span", "action");
  const actionCell = el("div", "cell-action");
  actionCell.append(el("span", "action-label", "Next action"), action);

  row.append(bucketCell, leadCell, scoreCell, whyCell, metaCell, actionCell);
  return { row, refs: { pillLabel, name, sub, score, marker, chips, flags, ago, owner, action }, sig: {} };
}

function updateRow(entry, { lead, result }, now, animate) {
  const { row, refs, sig } = entry;

  if (sig.bucket !== result.bucket) {
    row.dataset.bucket = result.bucket;
    refs.pillLabel.textContent = result.bucket;
    sig.bucket = result.bucket;
  }

  setText(refs.name, lead.name || lead.phone);
  setText(refs.sub, subLine(lead));

  if (sig.score !== result.score) {
    if (animate) tween(refs.score, result.score);
    else { refs.score.textContent = result.score; refs.score.dataset.v = result.score; }
    refs.score.setAttribute("aria-label", `Score ${result.score} of 100`);
    refs.marker.style.setProperty("--score", result.score);
    sig.score = result.score;
  }

  const top = result.reasons.slice(0, 3);
  const reasonsSig = top.map(r => `${r.points}|${r.label}`).join("\n");
  if (sig.reasons !== reasonsSig) {
    refs.chips.replaceChildren(...top.map(r => {
      const chip = el("li", "chip");
      const points = el("span", `chip-points num${r.points < 0 ? " is-negative" : ""}`, formatPoints(r.points));
      chip.append(points, el("span", "chip-label", r.label));
      return chip;
    }));
    sig.reasons = reasonsSig;
  }

  const flagsSig = result.flags.join("\n");
  if (sig.flags !== flagsSig) {
    refs.flags.replaceChildren(...result.flags.map(f => el("li", "flag", f)));
    sig.flags = flagsSig;
  }

  setText(refs.ago, relativeTime(result.lastActivityAt, now));
  setText(refs.owner, lead.owner ? `Owner: ${lead.owner}` : "No owner");
  setText(refs.action, result.nextAction.title);
}

function playEnter(row, index) {
  row.style.setProperty("--i", Math.min(index, ENTER_CAP - 1));
  row.classList.add("is-entering");
  row.addEventListener("animationend", function done(e) {
    if (e.animationName !== "rise") return;
    row.classList.remove("is-entering");
    row.removeEventListener("animationend", done);
  });
}

export function createBoard(container) {
  const entries = new Map();
  let rendered = false;

  return function render(items, filter, now) {
    const animate = rendered && !REDUCED;
    const keys = new Set(items.map(i => i.lead.phone));
    const added = [];

    for (const [key, entry] of entries) {
      if (!keys.has(key)) { entry.row.remove(); entries.delete(key); }
    }

    for (const item of items) {
      const key = item.lead.phone;
      let entry = entries.get(key);
      if (!entry) {
        entry = createRow(key);
        entries.set(key, entry);
        added.push(entry.row);
      }
      updateRow(entry, item, now, animate);
      const visible = filter === "All" || item.result.bucket === filter;
      if (entry.row.hidden === visible) entry.row.hidden = !visible;
    }

    const order = items.map(i => i.lead.phone);
    const current = [...container.children].map(n => n.dataset.key);
    if (order.join() !== current.join()) {
      const place = () => order.forEach(key => container.append(entries.get(key).row));
      if (rendered) flip(container, place); else place();
    }

    if (!REDUCED) {
      if (!rendered) {
        let i = 0;
        for (const row of container.children) if (!row.hidden) playEnter(row, i++);
      } else {
        added.forEach(row => playEnter(row, 0));
      }
    }
    rendered = true;
  };
}

export function renderPipeline(bar, counts) {
  const total = BUCKETS.reduce((sum, b) => sum + counts[b], 0);
  let start = 0;
  for (const bucket of [...BUCKETS].reverse()) {
    const share = total ? counts[bucket] / total : 0;
    const segment = bar.querySelector(`.segment[data-bucket="${bucket}"]`);
    segment.style.setProperty("--start", `${start * 100}%`);
    segment.style.setProperty("--share", share);
    start += share;
  }
  const label = `Pipeline temperature: ${BUCKETS.map(b => `${counts[b]} ${b}`).join(", ")}`;
  if (bar.getAttribute("aria-label") !== label) bar.setAttribute("aria-label", label);
}

export function renderSkeleton(container) {
  container.replaceChildren(...Array.from({ length: SKELETON_ROWS }, () => {
    const row = el("li", "row");
    for (const area of ["bucket", "lead", "score", "why", "meta", "action"]) {
      const cell = el("div", `cell-${area}`);
      cell.append(el("span", "bone"));
      if (area === "lead" || area === "why") cell.append(el("span", "bone is-short"));
      row.append(cell);
    }
    return row;
  }));
}
