import { el, setText, formatPoints, copyText } from "./ui.js";
import { sourceLabel, sourceName } from "./sources.js";
import { TIMES } from "./times.js";
import { AGENTS, LOST_REASONS, buildQueue, durationText, mainReason, queueStats, timeText, timerText } from "./queue.js";

const AGENT_KEY = "queueAgent";
const COPIED_MS = 1500;
const RESULTS = [
  ["connected", "Connected"],
  ["no_answer", "No answer"],
  ["call_later", "Call later"],
  ["booked", "Booked"],
  ["lost", "Lost"],
];
const SETUP = "My queue needs setup. Open the Supabase SQL Editor, run supabase/queue.sql, and this page will pick it up within a few seconds.";

const $ = id => document.getElementById(id);

function savedAgent() {
  try {
    const agent = localStorage.getItem(AGENT_KEY);
    return AGENTS.includes(agent) ? agent : AGENTS[0];
  } catch {
    return AGENTS[0];
  }
}

// The value a datetime-local field expects, in the agent's own time zone.
function localInput(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function button(className, text, act) {
  const node = el("button", className, text);
  node.type = "button";
  node.dataset.act = act;
  return node;
}

function savedText(name, result, saved) {
  if (result === "connected") return `Saved. ${name} is off the queue until they write again.`;
  if (result === "call_later") return `Saved. ${name} comes back on ${timeText(saved.due_at)}.`;
  if (result === "booked") return `Booked. ${name} is off the queue.`;
  if (result === "lost") return `Saved as lost. ${name} is off the queue unless they write again.`;
  if (result === "take_over") return `${name} is now yours.`;
  const back = `No answer saved. ${name} comes back on ${timeText(saved.due_at)}.`;
  return saved.no_answers >= TIMES.noAnswerLimit ? `${back} That is ${saved.no_answers} in a row, so send a WhatsApp message.` : back;
}

// onResult(entry, payload) saves one result and returns the database's answer, or throws.
export function createQueueView({ onOpen, onResult }) {
  const list = $("queue-rows");
  const state = $("queue-state");
  const status = $("queue-status");
  const picker = $("queue-agent");
  const rows = new Map();
  let data = null;

  picker.replaceChildren(...AGENTS.map(name => new Option(name, name)));
  picker.value = savedAgent();
  picker.addEventListener("change", () => {
    try { localStorage.setItem(AGENT_KEY, picker.value); } catch { /* the choice lasts until reload */ }
    say("");
    for (const row of rows.values()) closeForm(row);
    tick();
  });

  function say(text, isError = false) {
    setText(status, text);
    status.classList.toggle("is-error", isError);
  }

  function createRow(key) {
    const root = el("li", "queue-row");
    root.dataset.key = key;
    const name = button("queue-name", "", "open");
    const source = el("span", "source-label");
    const bucket = el("span", "bucket-label");
    const flags = el("span", "flags");
    const lead = el("div", "queue-lead");
    lead.append(name, source, bucket, flags);

    const timer = el("span", "queue-timer num");
    const owner = el("span", "queue-owner");
    const clock = el("div", "queue-clock");
    clock.append(timer, owner);

    const title = el("p", "queue-action");
    const detail = el("p", "queue-detail");
    const reason = el("p", "queue-reason");
    const points = el("span", "points num");
    const why = el("span");
    reason.append(points, why);
    const message = el("p", "queue-message");
    const body = el("div", "queue-body");
    body.append(title, detail, reason, message);

    const call = el("a", "button button-link", "Call");
    const copy = button("button-quiet", "Copy message", "copy");
    const contact = el("div", "queue-contact");
    contact.append(call, copy);

    const results = el("div", "queue-results");
    results.setAttribute("role", "group");
    results.append(...RESULTS.map(([result, label]) => button("button-quiet", label, result)));
    const takeOver = button("button-quiet", "Take over", "take_over");
    const foot = el("div", "queue-foot");
    foot.append(results, takeOver);

    root.append(lead, clock, body, contact, foot);
    return { root, foot, form: null, formResult: null, refs: { name, source, bucket, flags, timer, owner, title, detail, reason, points, why, message, call, copy, results, takeOver } };
  }

  function updateRow(row, entry, now) {
    row.entry = entry;
    const { refs, root } = row;
    const { lead, result, action } = entry;
    const name = lead.name || lead.phone;
    if (root.dataset.bucket !== result.bucket) root.dataset.bucket = result.bucket;
    setText(refs.name, name);
    setText(refs.source, sourceLabel(lead, data.partners));
    setText(refs.bucket, result.bucket);
    setText(refs.flags, result.flags.join(" · "));
    updateTimer(row, now);
    setText(refs.owner, entry.mine ? "" : lead.owner ? `${lead.owner}'s lead` : "No owner");
    setText(refs.title, action.title);
    setText(refs.detail, action.detail);
    const top = mainReason(result);
    refs.reason.hidden = !top;
    if (top) {
      setText(refs.points, formatPoints(top.points));
      setText(refs.why, top.label);
    }
    setText(refs.message, action.message || "");
    refs.copy.hidden = !action.message;
    const href = `tel:${lead.phone}`;
    if (refs.call.getAttribute("href") !== href) {
      refs.call.href = href;
      refs.call.title = lead.phone;
    }
    refs.call.setAttribute("aria-label", `Call ${name}`);
    refs.results.setAttribute("aria-label", `Call result for ${name}`);
    refs.results.hidden = !entry.mine;
    refs.takeOver.hidden = entry.mine;
    if (!entry.mine) closeForm(row);
  }

  function updateTimer(row, now) {
    const { timer } = row.entry;
    setText(row.refs.timer, timerText(timer, now));
    if (row.root.dataset.timer !== timer.kind) row.root.dataset.timer = timer.kind;
  }

  function closeForm(row) {
    if (!row.form) return;
    row.form.remove();
    row.form = null;
    row.formResult = null;
    for (const b of row.refs.results.children) b.removeAttribute("aria-expanded");
  }

  function openForm(row, result) {
    const reopen = row.formResult !== result;
    closeForm(row);
    if (!reopen) return;
    const form = el("form", "queue-form");
    form.noValidate = true;
    let field = null;
    if (result === "connected") {
      field = el("input", "field");
      field.type = "text";
      field.maxLength = 500;
      field.placeholder = "What did you agree?";
    } else if (result === "call_later") {
      field = el("input", "field");
      field.type = "datetime-local";
      field.min = localInput(new Date());
      field.value = localInput(new Date(Date.now() + 60 * 60_000));
    } else if (result === "lost") {
      field = el("select", "field");
      field.append(...Object.entries(LOST_REASONS).map(([value, label]) => new Option(label, value)));
    }
    if (field) {
      const label = el("label", "label", { connected: "Note (optional)", call_later: "Call at", lost: "Reason" }[result]);
      field.id = `queue-field-${row.root.dataset.key}`;
      field.name = "value";
      label.htmlFor = field.id;
      form.append(label, field);
    } else {
      form.append(el("p", "queue-confirm", "Mark as booked? They will not come back to the queue."));
    }
    const save = el("button", "button", result === "booked" ? "Mark as booked" : "Save");
    save.type = "submit";
    form.append(save, button("link-button", "Cancel", "cancel"));
    form.addEventListener("submit", e => {
      e.preventDefault();
      submitForm(row, result, field);
    });
    row.form = form;
    row.formResult = result;
    row.refs.results.querySelector(`[data-act="${result}"]`).setAttribute("aria-expanded", "true");
    row.foot.append(form);
    (field || save).focus();
  }

  function submitForm(row, result, field) {
    if (result === "connected") return save(row, result, { note: field.value });
    if (result === "lost") return save(row, result, { reason: field.value });
    if (result === "booked") return save(row, result, {});
    const at = new Date(field.value);
    if (!(at > new Date())) {
      field.setAttribute("aria-invalid", "true");
      say("Pick a time in the future.", true);
      return field.focus();
    }
    return save(row, result, { due_at: at.toISOString() });
  }

  async function save(row, result, extra) {
    if (row.busy) return;
    const { entry } = row;
    row.busy = true;
    row.root.classList.add("is-saving");
    say("Saving…");
    try {
      const saved = await onResult(entry, { result, agent: picker.value, ...extra });
      closeForm(row);
      say(savedText(entry.lead.name || entry.lead.phone, result, saved));
      if (!list.contains(document.activeElement)) (list.querySelector(".queue-name") || picker).focus({ preventScroll: true });
    } catch (err) {
      say(err instanceof TypeError ? "Could not reach the database. Nothing was saved." : `Nothing was saved. ${err.message}`, true);
    }
    row.busy = false;
    row.root.classList.remove("is-saving");
  }

  list.addEventListener("click", async e => {
    const target = e.target.closest("[data-act]");
    if (!target) return;
    const row = rows.get(target.closest(".queue-row").dataset.key);
    const act = target.dataset.act;
    if (act === "open") onOpen(row.entry.lead.phone, target);
    else if (act === "copy") {
      const copied = await copyText(row.entry.action.message, row.refs.message);
      setText(target, copied ? "Copied" : "Press Ctrl+C to copy");
      clearTimeout(row.copyTimer);
      row.copyTimer = setTimeout(() => setText(target, "Copy message"), COPIED_MS);
    } else if (act === "cancel") {
      const opener = row.refs.results.querySelector(`[data-act="${row.formResult}"]`);
      closeForm(row);
      opener.focus();
    } else if (act === "no_answer") save(row, act, { retry_minutes: TIMES.noAnswerHours * 60 });
    else if (act === "take_over") save(row, act, {});
    else openForm(row, act);
  });

  function renderStats(now) {
    const stats = queueStats(data.items, data.eventsByPhone, data.results, now);
    setText($("q-first-call"), durationText(stats.averageFirstCallMs));
    setText($("q-overdue"), String(stats.overdue));
    setText($("q-booked"), String(stats.booked));
    setText($("q-by-source"), stats.bookedBySource.map(([source, n]) => `${sourceName(source)} ${n}`).join(" · ") || "None yet");
  }

  function renderList(entries, now) {
    const keys = new Set(entries.map(e => e.lead.phone));
    for (const [key, row] of rows) {
      if (!keys.has(key)) { row.root.remove(); rows.delete(key); }
    }
    for (const entry of entries) {
      const key = entry.lead.phone;
      if (!rows.has(key)) rows.set(key, createRow(key));
      updateRow(rows.get(key), entry, now);
    }
    // Moving a row would take the focus out of a form the agent is filling in, so the order waits for it.
    const typing = [...rows.values()].some(row => row.form);
    entries.forEach((entry, i) => {
      const { root } = rows.get(entry.lead.phone);
      if (typing ? !root.isConnected : list.children[i] !== root) list.insertBefore(root, typing ? null : list.children[i] || null);
    });
  }

  function tick(now = new Date()) {
    if (!data) return;
    const ready = Boolean(data.results);
    $("queue-main").hidden = !ready;
    const entries = ready ? buildQueue(data.items, data.eventsByPhone, picker.value, now) : [];
    if (ready) {
      renderStats(now);
      renderList(entries, now);
    }
    const text = data.error ? `Could not load the call results. ${data.error} Trying again.`
      : !ready ? SETUP
      : entries.length ? "" : `Nothing to do for ${picker.value} right now.`;
    setText(state, text);
    state.hidden = !text;
  }

  return {
    tick,
    // data.results is null until the database has been set up.
    update(next, now) { data = next; tick(now); },
  };
}
