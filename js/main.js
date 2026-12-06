import { getLeads, getEvents } from "./db.js";
import { scoreLead } from "./scoring.js";
import { BUCKETS, createBoard, renderPipeline, renderSkeleton, odometer } from "./ui.js";

const POLL_MS = 4000;
const BUCKET_RANK = Object.fromEntries(BUCKETS.map((b, i) => [b, i]));

const wordmark = document.querySelector(".wordmark");
const rowsEl = document.getElementById("rows");
const skeletonEl = document.getElementById("skeleton");
const numeralsEl = document.querySelector(".numerals");
const pipelineBar = document.getElementById("pipeline-bar");
const staleBox = document.getElementById("stale");
const staleText = document.getElementById("stale-text");
const filterNote = document.getElementById("filter-note");
const filterNoteText = document.getElementById("filter-note-text");
const stateBox = document.getElementById("board-state");
const stateText = document.getElementById("board-state-text");
const stateRetry = document.getElementById("board-state-retry");

const renderBoard = createBoard(rowsEl);
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

function show(node, visible) {
  if (node.hidden === visible) node.hidden = !visible;
}

function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function setClass(node, name, on) {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

let filter = "All";
let items = null;
let latestLoad = 0;
let lastGoodAt = null;
let pollTimer = null;

function rank(leads, events, now) {
  const byPhone = new Map();
  for (const event of events) {
    if (!byPhone.has(event.lead_phone)) byPhone.set(event.lead_phone, []);
    byPhone.get(event.lead_phone).push(event);
  }
  return leads
    .map(lead => ({ lead, result: scoreLead(lead, byPhone.get(lead.phone) || [], now) }))
    .sort((a, b) =>
      BUCKET_RANK[a.result.bucket] - BUCKET_RANK[b.result.bucket] ||
      b.result.score - a.result.score ||
      (a.lead.name || "").localeCompare(b.lead.name || ""));
}

function countBuckets(list) {
  const counts = Object.fromEntries(BUCKETS.map(b => [b, 0]));
  for (const { result } of list) counts[result.bucket] += 1;
  return counts;
}

function showBoardState(kind, text) {
  show(stateBox, Boolean(kind));
  if (!kind) return;
  setClass(stateBox, "is-error", kind === "error");
  if (stateText.textContent !== text) stateText.textContent = text;
  show(stateRetry, kind === "error");
}

function render(now = new Date()) {
  const counts = countBuckets(items);

  for (const node of document.querySelectorAll("[data-count]")) {
    const bucket = node.dataset.count;
    const value = bucket === "All" ? items.length : counts[bucket];
    if (node.classList.contains("odometer")) odometer(node, value);
    else if (node.textContent !== String(value)) node.textContent = value;
  }
  for (const button of numeralsEl.querySelectorAll(".numeral")) {
    const bucket = button.dataset.filter;
    setAttr(button, "aria-label", `${counts[bucket]} ${bucket} leads`);
  }
  renderPipeline(pipelineBar, counts);

  renderBoard(items, filter, now);
  show(skeletonEl, false);

  const shown = filter === "All" ? items.length : counts[filter];
  show(filterNote, filter !== "All");
  if (filter !== "All") {
    const note = `Showing ${shown} ${filter} ${shown === 1 ? "lead" : "leads"}.`;
    if (filterNoteText.textContent !== note) filterNoteText.textContent = note;
  }

  if (items.length === 0) showBoardState("empty", "No leads yet. Leads appear here as soon as they are added to the database.");
  else if (shown === 0) showBoardState("empty", `No ${filter} leads right now.`);
  else showBoardState(null);
}

function setFilter(next) {
  filter = next === filter && next !== "All" ? "All" : next;
  for (const button of document.querySelectorAll("button[data-filter]")) {
    if (button.hasAttribute("aria-pressed")) {
      setAttr(button, "aria-pressed", String(button.dataset.filter === filter));
    }
  }
  if (items) render();
}

function showFailure(err) {
  setClass(wordmark, "is-offline", true);
  if (lastGoodAt) {
    staleText.textContent = `Could not refresh. Showing data from ${timeFormat.format(lastGoodAt)}.`;
    show(staleBox, true);
  } else {
    show(skeletonEl, false);
    showBoardState("error", `Could not reach the database (${err.message}). Check your connection and retry.`);
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(load, POLL_MS);
}

async function load() {
  const id = ++latestLoad;
  clearTimeout(pollTimer);
  try {
    const [leads, events] = await Promise.all([getLeads(), getEvents()]);
    if (id !== latestLoad) return;
    const now = new Date();
    items = rank(leads, events, now);
    lastGoodAt = now;
    show(staleBox, false);
    setClass(wordmark, "is-offline", false);
    render(now);
  } catch (err) {
    if (id !== latestLoad) return;
    showFailure(err);
  }
  schedulePoll();
}

document.addEventListener("click", e => {
  const filterButton = e.target.closest("button[data-filter]");
  if (filterButton) setFilter(filterButton.dataset.filter);
  if (e.target.closest("[data-retry]")) load();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") load();
});

renderSkeleton(skeletonEl);
show(skeletonEl, true);
load();
