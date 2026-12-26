import { el, setText, formatPoints, copyText, showReminder } from "./ui.js";
import { sourceLabel, sourceName } from "./sources.js";
import { TIMES } from "./times.js";
import {
  AGENTS, LOST_REASONS, TABS, buildTabs, callChoices, createTimerWatch, durationText, followUpChoices,
  isSoon, isStopped, mainReason, queueStats, savedText, timerText, whenText,
} from "./queue.js";

const AGENT_KEY = "queueAgent";
const COPIED_MS = 1500;
const RESULTS = ["connected", "no_answer", "call_later", "booked", "lost"];
const SETUP = "My queue needs setup. Open the Supabase SQL Editor, run supabase/queue.sql and then supabase/queue2.sql, and this page will pick it up within a few seconds.";
const EMPTY = {
  to_call: agent => `Nobody for ${agent} to call right now.`,
  connected: () => "No connected calls yet. Leads you spoke to wait here for their follow-up.",
  no_answer: () => `Nobody is waiting for another try. Leads who did not answer wait here for ${TIMES.noAnswerHours} hours.`,
  call_later: () => "No calls planned. Leads who asked for a later call wait here until then.",
  booked: () => "No bookings yet.",
  lost: () => "No lost leads.",
};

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

let fieldIds = 0;
function labelled(text, field) {
  const label = el("label", "label", text);
  field.id = `queue-field-${++fieldIds}`;
  label.htmlFor = field.id;
  const box = el("div", "queue-field");
  box.append(label, field);
  return box;
}

function noteField(placeholder) {
  const input = el("input", "field");
  input.type = "text";
  input.maxLength = 500;
  input.placeholder = placeholder;
  return input;
}

// Quick times as radio buttons, plus "Pick a date and time". read() returns a Date, null for none, or throws.
function timePicker(legend, choices, { checked = null, none = false } = {}) {
  const group = el("fieldset", "queue-choices");
  group.append(el("legend", "label", legend));
  const name = `queue-time-${++fieldIds}`;
  const at = new Map();
  const add = (id, text) => {
    const radio = el("input");
    radio.type = "radio";
    radio.name = name;
    radio.value = id;
    radio.checked = id === checked;
    const label = el("label", "queue-choice");
    label.append(radio, el("span", null, text));
    group.append(label);
  };
  for (const choice of choices) {
    at.set(choice.id, choice.at);
    add(choice.id, choice.label);
  }
  add("pick", "Pick a date and time");
  if (none) add("none", "No follow-up");

  const exact = el("input", "field");
  exact.type = "datetime-local";
  exact.min = localInput(new Date());
  const box = labelled("Date and time", exact);
  box.hidden = true;
  group.append(box);
  const selected = () => group.querySelector("input[type=radio]:checked");
  group.addEventListener("change", e => {
    if (e.target.type !== "radio") return;
    box.hidden = e.target.value !== "pick";
    if (!box.hidden) exact.focus();
  });
  return {
    group,
    focus: () => (selected() || group.querySelector("input")).focus(),
    read() {
      const id = selected()?.value;
      exact.removeAttribute("aria-invalid");
      if (!id) throw new Error("Pick a time first.");
      if (id === "none") return null;
      const time = id === "pick" ? new Date(exact.value) : at.get(id);
      if (time > new Date()) return time;
      if (id === "pick") {
        exact.setAttribute("aria-invalid", "true");
        exact.focus();
      }
      throw new Error("Pick a time in the future.");
    },
  };
}

// onStep(lead, payload) saves one step and returns the database's answer, or throws.
export function createQueueView({ onOpen, onStep, onTab }) {
  const list = $("queue-rows");
  const state = $("queue-state");
  const status = $("queue-status");
  const undoButton = $("queue-undo");
  const picker = $("queue-agent");
  const tabList = $("queue-tabs");
  const watch = createTimerWatch();
  const rows = new Map();
  let data = null;
  let tab = "to_call";
  let undo = null;
  let undoTimer = null;

  const tabButtons = Object.entries(TABS).map(([id, label]) => {
    const node = el("button", "filter");
    node.type = "button";
    node.id = `queue-tab-${id}`;
    node.dataset.tab = id;
    node.setAttribute("role", "tab");
    node.setAttribute("aria-controls", "queue-panel");
    node.append(el("span", "filter-name", label), el("span", "filter-count num"));
    return node;
  });
  tabList.append(...tabButtons);
  markTab();
  tabList.addEventListener("click", e => {
    const target = e.target.closest("[data-tab]");
    if (target) onTab(target.dataset.tab);
  });
  tabList.addEventListener("keydown", e => {
    const at = tabButtons.indexOf(document.activeElement);
    const next = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: tabButtons.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const target = tabButtons[(next + tabButtons.length) % tabButtons.length];
    target.focus();
    onTab(target.dataset.tab);
  });

  picker.replaceChildren(...AGENTS.map(name => new Option(name, name)));
  picker.value = savedAgent();
  picker.addEventListener("change", () => {
    try { localStorage.setItem(AGENT_KEY, picker.value); } catch { /* the choice lasts until reload */ }
    say("");
    watch.reset();
    clearRows();
    tick();
  });

  function markTab() {
    for (const node of tabButtons) {
      const on = node.dataset.tab === tab;
      node.setAttribute("aria-selected", String(on));
      node.tabIndex = on ? 0 : -1;
    }
    $("queue-panel").setAttribute("aria-labelledby", `queue-tab-${tab}`);
  }

  function setTab(next) {
    if (next === tab) return;
    tab = next;
    markTab();
    const node = tabButtons.find(b => b.dataset.tab === tab);
    tabList.scrollLeft = node.offsetLeft - tabList.offsetLeft - (tabList.clientWidth - node.offsetWidth) / 2;
    clearRows();
    tick();
  }

  function clearRows() {
    for (const row of rows.values()) row.root.remove();
    rows.clear();
  }

  function say(text, { isError = false, undo: next = null } = {}) {
    setText(status, text);
    status.classList.toggle("is-error", isError);
    clearTimeout(undoTimer);
    undo = next;
    undoButton.hidden = !undo;
    if (undo) undoTimer = setTimeout(() => { undo = null; undoButton.hidden = true; }, TIMES.undoSeconds * 1000);
  }

  function createRow(key) {
    const root = el("li", "queue-row");
    root.dataset.key = key;
    const name = button("queue-name", "", "open");
    const source = el("span", "source-label");
    const bucket = el("span", "bucket-label");
    const tag = el("span", "outcome-tag");
    const flags = el("span", "flags");
    const lead = el("div", "queue-lead");
    lead.append(name, source, bucket, tag, flags);

    const timer = el("span", "queue-timer num");
    const owner = el("span", "queue-owner");
    const clock = el("div", "queue-clock");
    clock.append(timer, owner);

    const title = el("p", "queue-action");
    const detail = el("p", "queue-detail");
    const note = el("p", "queue-note");
    const reason = el("p", "queue-reason");
    const points = el("span", "points num");
    const why = el("span");
    reason.append(points, why);
    const message = el("p", "queue-message");
    const body = el("div", "queue-body");
    body.append(title, detail, note, reason, message);

    const call = el("a", "button button-link", "Call");
    const copy = button("button-quiet", "Copy message", "copy");
    const contact = el("div", "queue-contact");
    contact.append(call, copy);

    const acts = tab === "to_call" ? RESULTS.map(id => [id, TABS[id]])
      : !data.canStep ? []
      : [
        ...(tab === "no_answer" || tab === "call_later" ? [["call_now", "Call now"], ["change_time", "Change time"]] : []),
        ["move_back", "Move back to To call"],
      ];
    const actions = el("div", "queue-results");
    actions.setAttribute("role", "group");
    actions.append(...acts.map(([act, label]) => button("button-quiet", label, act)));
    const takeOver = button("button-quiet", "Take over", "take_over");
    const foot = el("div", "queue-foot");
    foot.append(actions, takeOver);

    root.append(lead, clock, body, contact, foot);
    return { root, foot, form: null, formAct: null, refs: { name, source, bucket, tag, flags, timer, owner, title, detail, note, reason, points, why, message, contact, call, copy, actions, takeOver } };
  }

  // The two lines that say where the lead stands.
  function summary(entry, now) {
    const { saved, timer, action, lead } = entry;
    const at = saved ? whenText(saved.created_at, now) : "";
    const due = timer.dueAt ? whenText(timer.dueAt, now) : "";
    switch (entry.tab) {
      case "connected": return [at ? `Spoke ${at}` : "Connected", due ? `Follow-up ${due}` : "No follow-up planned"];
      case "no_answer": return [`${entry.tries} ${entry.tries === 1 ? "try" : "tries"}${at ? `, last ${at}` : ""}`,
        action.message && entry.tries >= TIMES.noAnswerLimit ? "No answer several times in a row. Send a WhatsApp message instead:" : `Back ${due}`];
      case "call_later": return [at ? `Planned ${at}` : "Call planned", ""];
      case "booked": return [at ? `Booked ${at}` : "Booked", `Source: ${sourceName(lead.lead_source)}`];
      case "lost": return [saved ? `Lost: ${LOST_REASONS[saved.reason].toLowerCase()}` : "Lost", at ? `Marked lost ${at}` : ""];
      default: return [action.title, action.detail];
    }
  }

  function updateRow(row, entry, now) {
    row.entry = entry;
    const { refs, root } = row;
    const { lead, result, action } = entry;
    const toCall = entry.tab === "to_call";
    const name = lead.name || lead.phone;
    if (root.dataset.bucket !== result.bucket) root.dataset.bucket = result.bucket;
    setText(refs.name, name);
    setText(refs.source, sourceLabel(lead, data.partners));
    setText(refs.bucket, result.bucket);
    setText(refs.tag, entry.tag || "");
    refs.tag.hidden = !entry.tag;
    setText(refs.flags, result.flags.join(" · "));
    updateTimer(row, now);
    setText(refs.owner, entry.mine ? "" : lead.owner ? `${lead.owner}'s lead` : "No owner");
    const [title, detail] = summary(entry, now);
    setText(refs.title, title);
    setText(refs.detail, detail);
    setText(refs.note, entry.note && (toCall || entry.saved?.note) ? `Note: ${toCall ? entry.note : entry.saved.note}` : "");
    const top = toCall ? mainReason(result) : null;
    refs.reason.hidden = !top;
    if (top) {
      setText(refs.points, formatPoints(top.points));
      setText(refs.why, top.label);
    }
    const message = toCall || entry.tries >= TIMES.noAnswerLimit ? action.message : null;
    setText(refs.message, message || "");
    refs.copy.hidden = !message;
    // Someone who booked elsewhere or said no is listed, but not offered for a call.
    refs.call.hidden = !toCall || isStopped(result);
    refs.contact.hidden = refs.call.hidden && !message;
    const href = `tel:${lead.phone}`;
    if (refs.call.getAttribute("href") !== href) {
      refs.call.href = href;
      refs.call.title = lead.phone;
    }
    refs.call.setAttribute("aria-label", `Call ${name}`);
    refs.actions.setAttribute("aria-label", toCall ? `Call result for ${name}` : `Actions for ${name}`);
    refs.actions.hidden = !entry.mine;
    refs.takeOver.hidden = entry.mine;
    if (!entry.mine) closeForm(row);
  }

  function updateTimer(row, now) {
    const { timer } = row.entry;
    setText(row.refs.timer, timerText(row.entry, now));
    if (row.root.dataset.timer !== timer.kind) row.root.dataset.timer = timer.kind;
    row.refs.timer.classList.toggle("is-soon", isSoon(timer, now));
  }

  function closeForm(row) {
    if (!row.form) return;
    row.form.remove();
    row.form = null;
    row.formAct = null;
    for (const b of row.refs.actions.children) b.removeAttribute("aria-expanded");
  }

  // Each form gives its fields and a read() that returns what to save.
  function formParts(act) {
    if (act === "connected") {
      const note = noteField("What did you agree?");
      const parts = [labelled("Note (optional)", note)];
      if (!data.canStep) return { parts, focus: note, read: () => ({ note: note.value }) };
      const choices = followUpChoices();
      const time = timePicker("Follow up", choices, { checked: choices[0].id, none: true });
      return { parts: [...parts, time.group], focus: note, read: () => ({ note: note.value, due_at: time.read()?.toISOString() }) };
    }
    if (act === "call_later" || act === "change_time") {
      const time = timePicker("When should we call them?", callChoices());
      if (act === "change_time") return { parts: [time.group], focus: time, read: () => ({ due_at: time.read().toISOString() }) };
      const note = noteField("Anything to remember?");
      return { parts: [time.group, labelled("Note (optional)", note)], focus: time, read: () => ({ due_at: time.read().toISOString(), note: note.value }) };
    }
    if (act === "lost") {
      const reason = el("select", "field");
      reason.append(...Object.entries(LOST_REASONS).map(([value, label]) => new Option(label, value)));
      return { parts: [labelled("Reason", reason)], focus: reason, read: () => ({ reason: reason.value }) };
    }
    return { parts: [el("p", "queue-confirm", "Mark as booked? They will not come back to the queue.")], focus: null, read: () => ({}) };
  }

  function openForm(row, act) {
    const wasOpen = row.formAct === act;
    closeForm(row);
    if (wasOpen) return;
    const { parts, focus, read } = formParts(act);
    const form = el("form", "queue-form");
    form.noValidate = true;
    const save = el("button", "button", "Save");
    save.type = "submit";
    const end = el("div", "queue-form-end");
    end.append(save, button("link-button", "Cancel", "cancel"));
    form.append(...parts, end);
    form.addEventListener("submit", e => {
      e.preventDefault();
      let extra;
      try {
        extra = read();
      } catch (err) {
        say(err.message, { isError: true });
        return;
      }
      step(row, act, extra);
    });
    row.form = form;
    row.formAct = act;
    row.refs.actions.querySelector(`[data-act="${act}"]`).setAttribute("aria-expanded", "true");
    row.foot.append(form);
    (focus || save).focus();
  }

  function failure(err) {
    return err instanceof TypeError ? "Could not reach the database. Nothing was saved." : `Nothing was saved. ${err.message}`;
  }

  async function step(row, action, extra = {}) {
    if (row.busy) return;
    const { lead, messageId } = row.entry;
    const name = lead.name || lead.phone;
    const hadFocus = row.root.contains(document.activeElement);
    row.busy = true;
    row.root.classList.add("is-saving");
    say("Saving…");
    try {
      const saved = await onStep(lead, { action, agent: picker.value, seen_event_id: messageId, ...extra });
      closeForm(row);
      say(savedText(name, action, saved), { undo: data.canStep ? { lead, name, result_id: saved.result_id } : null });
      if (hadFocus && !list.contains(document.activeElement)) {
        (list.querySelector(".queue-name") || tabButtons.find(b => b.dataset.tab === tab)).focus({ preventScroll: true });
      }
    } catch (err) {
      say(failure(err), { isError: true });
    }
    row.busy = false;
    row.root.classList.remove("is-saving");
  }

  undoButton.addEventListener("click", async () => {
    const { lead, name, result_id } = undo;
    say("Undoing…");
    try {
      await onStep(lead, { action: "undo", agent: picker.value, seen_result_id: result_id });
      say(savedText(name, "undo"));
    } catch (err) {
      say(failure(err), { isError: true });
    }
  });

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
      const opener = row.refs.actions.querySelector(`[data-act="${row.formAct}"]`);
      closeForm(row);
      opener.focus();
    } else if (act === "no_answer") step(row, act, { in_minutes: TIMES.noAnswerHours * 60 });
    else if (act === "move_back") step(row, act, { target_id: row.entry.saved?.id });
    // Without Undo, a booking asks first.
    else if (act === "take_over" || act === "call_now" || (act === "booked" && data.canStep)) step(row, act);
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

  // Runs every second on every view, so "Time to call" also shows on the board.
  function tick(now = new Date()) {
    if (!data) return;
    const ready = Boolean(data.results);
    const tabs = ready ? buildTabs(data.items, data.eventsByPhone, data.results, picker.value, now) : null;
    if (ready) {
      for (const { lead } of watch.check(tabs)) {
        showReminder($("toasts"), `Time to call ${lead.name || lead.phone}`, () => onOpen(lead.phone));
      }
    }
    if ($("queue").hidden) return;

    $("queue-main").hidden = !ready;
    $("queue-nav").hidden = !ready;
    $("queue-upgrade").hidden = !ready || data.canStep;
    if (ready) {
      renderStats(now);
      for (const node of tabButtons) {
        setText(node.lastElementChild, String(tabs[node.dataset.tab].length));
      }
      renderList(tabs[tab], now);
    }
    const text = data.error ? `Could not load the call results. ${data.error} Trying again.`
      : !ready ? SETUP
      : tabs[tab].length ? "" : EMPTY[tab](picker.value);
    setText(state, text);
    state.hidden = !text;
  }

  return {
    tick,
    setTab,
    get tab() { return tab; },
    // data.results is null until queue.sql has been run; data.canStep is false until queue2.sql has.
    update(next, now) {
      if (data && data.canStep !== next.canStep) clearRows();
      data = next;
      tick(now);
    },
  };
}
