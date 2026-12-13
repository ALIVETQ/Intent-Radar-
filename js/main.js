import { getLeads, getEvents, setStage, addEvent } from "./db.js";
import { leadEvents, countAnonymousVisitors } from "./visitors.js";
import { initTheme } from "./theme.js";
import { scoreLead, messageContributions, compareLeads } from "./scoring.js";
import { BUCKETS, STAGE_NAMES, createBoard, renderPipeline, renderSkeleton, odometer, showToast } from "./ui.js";
import { createDrawer } from "./drawer.js";
import { createPanel } from "./panel.js";
import { createRadar } from "./radar.js";
import { sendMessage, sendWebEvent, nextOwner } from "./signal.js";

const POLL_MS = 4000;
const LIVE_TICK_MS = 1000;

const app = document.querySelector(".app");
const live = document.getElementById("live");
const liveText = document.getElementById("live-text");

initTheme();
const signalCount = document.getElementById("signal-count");
const anonCountEl = document.getElementById("anon-count");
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

const board = createBoard(rowsEl);
const boardSection = document.querySelector(".board");
const radarSection = document.getElementById("radar");
const viewButtons = document.querySelectorAll(".view-option");
const toasts = document.getElementById("toasts");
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
let failing = false;
let signals = 0;
let rawLeads = [];
let rawEvents = [];
let anonVisitors = 0;
let eventsByPhone = new Map();
let returnFocus = null;
const pendingStages = new Map();
const localLeads = new Map();
const localEvents = new Map();

const drawer = createDrawer({ onClose: closeDrawer, onStage: changeStage });
const panel = createPanel({ onMessage: handleMessage, onWeb: handleWeb });
const radar = createRadar(document.getElementById("radar-stage"), { onOpen: (key, from) => openLead(key, from) });
let view = "board";

function rebuild(now) {
  eventsByPhone = new Map();
  for (const event of rawEvents) {
    if (!eventsByPhone.has(event.lead_phone)) eventsByPhone.set(event.lead_phone, []);
    eventsByPhone.get(event.lead_phone).push(event);
  }
  const leads = rawLeads.map(lead =>
    pendingStages.has(lead.phone) ? { ...lead, crm_stage: pendingStages.get(lead.phone) } : lead);
  items = rank(leads, now);
  signals = rawEvents.length;
}

function rank(leads, now) {
  return leads
    .map(lead => ({ lead, result: scoreLead(lead, eventsByPhone.get(lead.phone) || [], now) }))
    .sort(compareLeads);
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

function renderLive() {
  let text = "Live · syncing";
  if (lastGoodAt) {
    const seconds = Math.max(0, Math.round((Date.now() - lastGoodAt) / 1000));
    text = failing ? `Live · stale ${seconds}s` : `Live · synced ${seconds}s ago`;
  } else if (failing) {
    text = "Live · not connected";
  }
  setClass(live, "is-stale", failing);
  if (liveText.textContent !== text) liveText.textContent = text;
}

function render(now = new Date()) {
  const counts = countBuckets(items);
  if (signalCount.textContent !== String(signals)) signalCount.textContent = signals;
  if (anonCountEl.textContent !== String(anonVisitors)) anonCountEl.textContent = anonVisitors;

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

  board.render(items, filter, now);
  radar.render(items, filter);
  panel.syncLeads(items.map(i => i.lead));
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

  if (drawer.key) {
    const item = findItem(drawer.key);
    if (item) drawer.update(item, eventsByPhone.get(drawer.key) || [], now);
    else closeDrawer();
  }
}

function findItem(key) {
  return items && items.find(i => i.lead.phone === key);
}

// The hash holds the view and the open lead, e.g. #view=radar&lead=+919800000001. "+" is kept literally.
function readHash() {
  const state = { view: "board", lead: null };
  for (const part of location.hash.replace(/^#/, "").split("&")) {
    const [name, value] = part.split("=");
    if (name === "view" && value === "radar") state.view = "radar";
    if (name === "lead" && value) state.lead = decodeURIComponent(value);
  }
  return state;
}

function writeHash(next) {
  const state = { ...readHash(), ...next };
  const parts = [];
  if (state.view === "radar") parts.push("view=radar");
  if (state.lead) parts.push(`lead=${state.lead}`);
  const hash = parts.length ? `#${parts.join("&")}` : "";
  if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
}

function hashKey() {
  return readHash().lead;
}

function setView(next) {
  view = next === "radar" ? "radar" : "board";
  viewButtons.forEach(button => setAttr(button, "aria-pressed", String(button.dataset.view === view)));
  show(boardSection, view === "board");
  show(radarSection, view === "radar");
  if (view === "radar") radar.show(); else radar.hideTip();
  writeHash({ view });
}

function rowFor(key) {
  return [...rowsEl.children].find(row => row.dataset.key === key) || null;
}

function openLead(key, from) {
  const item = findItem(key);
  if (!item) return;
  writeHash({ lead: key });
  returnFocus = from || rowFor(key);
  app.inert = true;
  setClass(document.body, "has-drawer", true);
  panel.selectLead(key);
  drawer.open(key, item, eventsByPhone.get(key) || [], new Date());
}

function closeDrawer() {
  if (!drawer.key) return;
  const key = drawer.key;
  drawer.close();
  app.inert = false;
  setClass(document.body, "has-drawer", false);
  writeHash({ lead: null });
  const target = returnFocus && returnFocus.isConnected ? returnFocus : rowFor(key);
  returnFocus = null;
  if (target) target.focus({ preventScroll: true });
}

async function changeStage(key, stage) {
  const item = findItem(key);
  if (!item) return;
  const name = item.lead.name || key;
  const label = STAGE_NAMES[stage];
  latestLoad += 1;
  pendingStages.set(key, stage);
  drawer.setStageBusy(true);
  drawer.showStageNote("");
  rebuild(new Date());
  render();

  try {
    await setStage(key, stage);
  } catch (err) {
    pendingStages.delete(key);
    rebuild(new Date());
    render();
    drawer.showStageNote(`Could not move ${name} to ${label} (${err.message}). The stage is unchanged.`);
    drawer.setStageBusy(false);
    load();
    return;
  }

  const lead = rawLeads.find(l => l.phone === key);
  if (lead) lead.crm_stage = stage;
  pendingStages.delete(key);
  try {
    await addEvent({ lead_phone: key, source: "crm", type: "stage_change", text: `Stage moved to ${label}`, fields: { stage } });
  } catch (err) {
    drawer.showStageNote(`Stage saved, but the timeline entry could not be written (${err.message}).`);
  }
  drawer.setStageBusy(false);
  await load();
  const saved = rawLeads.find(l => l.phone === key);
  if (saved && saved.crm_stage !== stage && !failing) {
    drawer.showStageNote(`The database did not accept the move to ${label}. The stage is unchanged.`);
  }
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
  failing = true;
  renderLive();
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
    if (id !== latestLoad) { schedulePoll(); return; }
    const now = new Date();
    for (const lead of leads) localLeads.delete(lead.phone);
    for (const event of events) localEvents.delete(event.id);
    rawLeads = [...leads, ...localLeads.values()];
    // Anonymous StayNear events (no phone yet) are only counted; they never make rows or scores.
    anonVisitors = countAnonymousVisitors(events, now);
    rawEvents = leadEvents([...events, ...localEvents.values()]);
    rebuild(now);
    const first = !lastGoodAt;
    lastGoodAt = now;
    failing = false;
    show(staleBox, false);
    render(now);
    renderLive();
    if (first && hashKey()) openLead(hashKey());
  } catch (err) {
    if (id !== latestLoad) { schedulePoll(); return; }
    showFailure(err);
  }
  schedulePoll();
}

document.addEventListener("click", e => {
  const filterButton = e.target.closest("button[data-filter]");
  if (filterButton) setFilter(filterButton.dataset.filter);
  if (e.target.closest("[data-retry]")) load();
});

function snapshot(key) {
  const item = findItem(key);
  return item ? { score: item.result.score, bucket: item.result.bucket } : null;
}

function readable(err, what) {
  if (err instanceof TypeError) return `Could not reach the database (${err.message}). The ${what} was not saved.`;
  return `Could not save the ${what}. ${err.message}.`;
}

function mergeLocal({ lead, event }) {
  if (lead && !rawLeads.some(l => l.phone === lead.phone)) {
    const row = { ...lead, created_at: new Date().toISOString() };
    localLeads.set(lead.phone, row);
    rawLeads = [...rawLeads, row];
  }
  if (event && !rawEvents.some(e => e.id === event.id)) {
    localEvents.set(event.id, event);
    rawEvents = [...rawEvents, event];
  }
  rebuild(new Date());
  render();
}

function celebrate(key, before) {
  const item = findItem(key);
  if (!item) return;
  const after = { score: item.result.score, bucket: item.result.bucket };
  board.signal(key, before, after);
  showToast(toasts, {
    name: item.lead.name || key,
    bucket: after.bucket,
    before,
    after,
    onOpen: () => openLead(key),
  });
}

async function writeSignal(key, what, write) {
  const before = snapshot(key);
  latestLoad += 1;
  let result;
  try {
    result = await write();
  } catch (err) {
    load();
    return { error: readable(err, what) };
  }
  if (result.event) mergeLocal(result);
  else await load();
  celebrate(key, before);
  return result;
}

function handleMessage({ phone, name, isNew, source, text }) {
  return writeSignal(phone, source === "call" ? "call note" : "message", async () => {
    const result = await sendMessage({
      phone, name, source, text, isNew,
      owner: isNew ? nextOwner(rawLeads) : undefined,
      universities: [...new Set(rawLeads.map(l => l.university).filter(Boolean))],
    });
    const scoring = {};
    for (const part of messageContributions(result.fields || {})) {
      for (const key of part.fields) scoring[key] = part.points < 0 ? "negative" : "positive";
    }
    return { ...result, scoring };
  });
}

function handleWeb({ phone, name, isNew, type }) {
  return writeSignal(phone, "web event", () => sendWebEvent({
    phone, name, type, isNew, owner: isNew ? nextOwner(rawLeads) : undefined,
  }));
}

rowsEl.addEventListener("click", e => {
  const row = e.target.closest(".row");
  if (row) openLead(row.dataset.key, row);
});

rowsEl.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const row = e.target.closest(".row");
  if (!row || e.target !== row) return;
  e.preventDefault();
  openLead(row.dataset.key, row);
});

viewButtons.forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));

window.addEventListener("hashchange", () => {
  const state = readHash();
  if (state.view !== view) setView(state.view);
  const key = state.lead;
  if (key && key !== drawer.key) openLead(key);
  else if (!key) closeDrawer();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") load();
});

renderSkeleton(skeletonEl);
show(skeletonEl, true);
setView(readHash().view);
setInterval(renderLive, LIVE_TICK_MS);
load();
