import { sourceLabel } from "./sources.js";
import { STAGE_NAMES } from "./stages.js";

export const BUCKETS = ["High", "Medium", "Potential", "Low"];
export const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

const ENTER_CAP = 12;
const SKELETON_ROWS = 6;
const TICKS = 24;
const TICK_STAGGER_MS = 12;
const TICK_MS = 160;

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

// Falls back to selecting the node that shows the text when the clipboard is blocked.
export async function copyText(text, node) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const range = document.createRange();
    range.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const copied = document.execCommand("copy");
    if (copied) getSelection().removeAllRanges();
    return copied;
  }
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
  if (!iso) return "None yet";
  const minutes = Math.floor(Math.max(0, now - new Date(iso)) / 60000);
  if (minutes < 1) return "Now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

export function formatPoints(points) {
  if (points > 0) return `+${points}`;
  if (points < 0) return `−${Math.abs(points)}`;
  return "0";
}

export function subLine(lead) {
  return [lead.course || "Course not given", lead.university || "University not chosen"].join(" · ");
}

export function createTicks() {
  const wrap = el("span", "ticks");
  wrap.setAttribute("aria-hidden", "true");
  const ticks = Array.from({ length: TICKS }, (_, k) => {
    const tick = el("span", "tick");
    tick.style.setProperty("--k", k);
    return tick;
  });
  wrap.append(...ticks);
  return { wrap, ticks };
}

export const litTicks = score => Math.round(score / 100 * TICKS);

export function setTicks(ticks, lit) {
  ticks.forEach((tick, k) => {
    const on = k < lit;
    if (tick.classList.contains("is-on") !== on) tick.classList.toggle("is-on", on);
  });
}

export function lightTicks(holder, ticks, lit) {
  if (REDUCED) { setTicks(ticks, lit); return; }
  holder.classList.add("is-lighting");
  setTicks(ticks, lit);
  setTimeout(() => holder.classList.remove("is-lighting"), TICKS * TICK_STAGGER_MS + TICK_MS);
}

function createRow(key) {
  const row = el("li", "row");
  row.dataset.key = key;
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-haspopup", "dialog");

  const name = el("span", "name");
  const source = el("span", "source-label");
  const sub = el("span", "sub");
  const claim = el("span", "claim-tag");
  claim.hidden = true;
  const review = el("span", "review-tag", "Needs review");
  review.hidden = true;
  const outcome = el("span", "outcome-tag");
  outcome.hidden = true;
  const flags = el("span", "flags");
  const leadCell = el("div", "cell-lead");
  leadCell.append(name, source, sub, outcome, claim, review, flags);

  const bucket = el("span", "bucket-label");
  const score = el("span", "score num");
  const { wrap: ticks, ticks: tickEls } = createTicks();
  const scoreline = el("span", "scoreline");
  scoreline.append(score, ticks);
  const intentCell = el("div", "cell-intent");
  intentCell.append(bucket, scoreline);

  const reasons = el("ul", "reasons");
  reasons.setAttribute("aria-label", "Top reasons");
  const whyCell = el("div", "cell-why");
  whyCell.append(reasons);

  const stage = el("div", "cell-stage");
  const activity = el("div", "cell-activity num");
  const owner = el("div", "cell-owner");

  const actionTitle = el("span", "action-title");
  const arrow = el("span", "arrow", "→");
  arrow.setAttribute("aria-hidden", "true");
  const actionCell = el("div", "cell-action");
  actionCell.append(actionTitle, arrow);

  row.append(leadCell, intentCell, whyCell, stage, activity, owner, actionCell);
  return {
    row,
    refs: { name, source, sub, outcome, claim, review, flags, bucket, score, tickEls, reasons, stage, activity, owner, actionTitle },
    sig: {},
    lit: 0,
  };
}


function updateRow(entry, { lead, result, claim }, now, animate, partners) {
  const { row, refs, sig } = entry;

  if (sig.bucket !== result.bucket) {
    row.dataset.bucket = result.bucket;
    refs.bucket.textContent = result.bucket;
    sig.bucket = result.bucket;
  }

  setText(refs.name, lead.name || lead.phone);
  setText(refs.source, sourceLabel(lead, partners));
  setText(refs.outcome, result.outcome || "");
  refs.outcome.hidden = !result.outcome;
  setText(refs.claim, claim ? claim.text : "");
  refs.claim.hidden = !claim;
  refs.review.hidden = !lead.needs_review;
  refs.review.title = lead.review_reason || "";
  const sub = subLine(lead);
  setText(refs.sub, sub);
  if (refs.sub.title !== sub) refs.sub.title = sub;
  setText(refs.flags, result.flags.join(" · "));
  refs.flags.classList.toggle("is-stopped", result.flags.includes("stopped / booked elsewhere"));

  if (sig.score !== result.score) {
    if (animate) tween(refs.score, result.score);
    else { refs.score.textContent = result.score; refs.score.dataset.v = result.score; }
    refs.score.setAttribute("aria-label", `Score ${result.score} of 100`);
    sig.score = result.score;
  }

  const top = result.reasons.slice(0, 3);
  const reasonsSig = top.map(r => `${r.points}|${r.label}`).join("\n");
  if (sig.reasons !== reasonsSig) {
    refs.reasons.replaceChildren(...top.map(r => {
      const item = el("li", "reason");
      item.append(
        el("span", `points num${r.points < 0 ? " is-negative" : ""}`, formatPoints(r.points)),
        el("span", null, r.label),
      );
      return item;
    }));
    sig.reasons = reasonsSig;
  }

  setText(refs.stage, STAGE_NAMES[result.stage] || result.stage);
  setText(refs.activity, relativeTime(result.lastActivityAt, now));
  setText(refs.owner, lead.owner || "Unassigned");
  setText(refs.actionTitle, result.nextAction.title);
  if (refs.actionTitle.title !== result.nextAction.title) refs.actionTitle.title = result.nextAction.title;

  const label = `${lead.name || lead.phone}, ${result.bucket}, score ${result.score}${result.outcome ? `, ${result.outcome}` : ""}${claim ? `, ${claim.text}` : ""}${lead.needs_review ? ", needs review" : ""}. Open details`;
  if (row.getAttribute("aria-label") !== label) row.setAttribute("aria-label", label);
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

const MOVED_MS = 3000;
const DELTA_MS = 6000;
const FLASH_MS = 1200;
const PING_MS = 900;
const TOAST_MS = 5000;
const TOAST_LIMIT = 3;

export function createBoard(container) {
  const entries = new Map();
  let rendered = false;

  function signal(key, before, after) {
    const entry = entries.get(key);
    if (!entry || !after) return;
    const { row, refs } = entry;

    const rect = row.getBoundingClientRect();
    const consoleTop = document.getElementById("console").getBoundingClientRect().top;
    if (!row.hidden && (rect.top < 0 || rect.bottom > consoleTop)) {
      row.scrollIntoView({ block: "center", behavior: REDUCED ? "auto" : "smooth" });
    }

    const flash = el("span", "edge-flash");
    flash.setAttribute("aria-hidden", "true");
    row.append(flash);
    setTimeout(() => flash.remove(), FLASH_MS);

    if (!REDUCED) {
      const ring = el("span", "ping-ring");
      ring.setAttribute("aria-hidden", "true");
      row.append(ring);
      setTimeout(() => ring.remove(), PING_MS);
    }

    const diff = after.score - (before ? before.score : 0);
    row.querySelector(".delta")?.remove();
    const delta = el("span", `delta${diff < 0 ? " is-negative" : diff === 0 ? " is-zero" : ""}`, formatPoints(diff) === "0" ? "+0" : formatPoints(diff));
    refs.bucket.parentElement.append(delta);
    setTimeout(() => delta.remove(), DELTA_MS);

    if (before && before.bucket !== after.bucket) {
      refs.bucket.textContent = `${before.bucket} → ${after.bucket}`;
      refs.bucket.classList.add("is-moved");
      clearTimeout(entry.movedTimer);
      entry.movedTimer = setTimeout(() => {
        refs.bucket.textContent = entry.sig.bucket;
        refs.bucket.classList.remove("is-moved");
      }, MOVED_MS);
    }
  }

  return { render, signal };

  function render(items, filter, now, partners) {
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
        added.push(entry);
      }
      updateRow(entry, item, now, animate, partners);
      const visible = filter === "All" || item.result.bucket === filter;
      if (entry.row.hidden === visible) entry.row.hidden = !visible;
    }

    const order = items.map(i => i.lead.phone);
    const current = [...container.children].map(n => n.dataset.key);
    if (order.join() !== current.join()) {
      const place = () => order.forEach(key => container.append(entries.get(key).row));
      if (rendered) flip(container, place); else place();
    }

    if (!REDUCED) void container.offsetWidth;
    for (const entry of entries.values()) {
      const lit = litTicks(entry.sig.score);
      if (entry.lit === lit) continue;
      entry.lit = lit;
      if (added.includes(entry)) lightTicks(entry.row, entry.refs.tickEls, lit);
      else setTicks(entry.refs.tickEls, lit);
    }
    if (!REDUCED) {
      if (!rendered) {
        let i = 0;
        for (const row of container.children) if (!row.hidden) playEnter(row, i++);
      } else {
        added.forEach(entry => playEnter(entry.row, 0));
      }
    }
    rendered = true;
  }
}

export function showToast(stack, { name, bucket, before, after, onOpen }) {
  const toast = el("button", "toast");
  toast.type = "button";
  toast.dataset.bucket = bucket;
  const scoreLine = before ? `score ${before.score} → ${after.score}` : `new lead · score ${after.score}`;
  toast.append(el("span", "toast-name", name), el("span", "toast-score", scoreLine), el("span", "bucket-label", bucket), el("span", "toast-progress"));
  toast.setAttribute("aria-label", `${name}, ${scoreLine}, ${bucket}. Open details`);
  toast.addEventListener("click", () => { toast.remove(); onOpen(); });
  stack.prepend(toast);
  while (stack.children.length > TOAST_LIMIT) stack.lastElementChild.remove();
  setTimeout(() => toast.remove(), TOAST_MS);
}

const REMINDER_MS = 12_000;

export function showReminder(stack, text, onOpen) {
  const toast = el("button", "toast");
  toast.type = "button";
  toast.append(el("span", "toast-name", text), el("span", "toast-score", "Open their details"));
  toast.addEventListener("click", () => { toast.remove(); onOpen(); });
  stack.prepend(toast);
  setTimeout(() => toast.remove(), REMINDER_MS);
}

export function renderPipeline(bar, counts) {
  const total = BUCKETS.reduce((sum, b) => sum + counts[b], 0);
  const present = BUCKETS.filter(b => counts[b] > 0);
  const gap = parseFloat(getComputedStyle(bar).getPropertyValue("--bar-gap")) || 0;
  bar.style.setProperty("--gaps", `${Math.max(0, present.length - 1) * gap}px`);
  let start = 0;
  let before = 0;
  for (const bucket of BUCKETS) {
    const share = total ? counts[bucket] / total : 0;
    const segment = bar.querySelector(`.segment[data-bucket="${bucket}"]`);
    segment.style.setProperty("--start", start);
    segment.style.setProperty("--offset", `${before * gap}px`);
    segment.style.setProperty("--share", share);
    start += share;
    if (share > 0) before += 1;
  }
  const label = `Pipeline: ${BUCKETS.map(b => `${counts[b]} ${b}`).join(", ")}`;
  if (bar.getAttribute("aria-label") !== label) bar.setAttribute("aria-label", label);
}

export function renderSkeleton(container) {
  const bone = extra => el("span", `bone${extra ? ` ${extra}` : ""}`);
  container.replaceChildren(...Array.from({ length: SKELETON_ROWS }, () => {
    const row = el("li", "row");
    const lead = el("div", "cell-lead");
    lead.append(bone("is-name"), bone("is-short"));
    const intent = el("div", "cell-intent");
    const bucket = el("span", "bucket-label");
    bucket.append(bone("is-short"));
    const scoreline = el("span", "scoreline");
    scoreline.append(bone());
    intent.append(bucket, scoreline);
    row.append(lead, intent);
    for (const area of ["why", "stage", "activity", "owner", "action"]) {
      const cell = el("div", `cell-${area}`);
      cell.append(bone());
      row.append(cell);
    }
    return row;
  }));
}
