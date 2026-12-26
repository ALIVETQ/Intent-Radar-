// The agent queue: every lead in one tab, how urgent it is, and the team's results. Pure functions, no page access.
import { compareBuckets, compareLeads, firstName } from "./scoring.js";
import { sourceOf } from "./sources.js";
import { TIMES } from "./times.js";

export const AGENTS = ["Riya", "Kabir"];

// In the order they show. The ids are used in the URL and match leads.queue_status, except to_call.
export const TABS = {
  to_call: "To call",
  connected: "Connected",
  no_answer: "No answer",
  call_later: "Call later",
  booked: "Booked",
  lost: "Lost",
};

// The tag on a lead whose timer has reached zero, by the tab it came from.
const DUE_TAGS = { connected: "Follow-up", no_answer: "Try again", call_later: "Call back" };

export const LOST_REASONS = {
  price: "Price",
  booked_elsewhere: "Booked elsewhere",
  visa: "Visa",
  no_reply: "No reply",
  other: "Other",
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const FIRST_CALL_MS = TIMES.firstCallMinutes * MINUTE_MS;
const WAITING_MS = TIMES.waitingAfterHours * HOUR_MS;

// Only what the student wrote counts. A call note is written by the team.
const isStudentMessage = event => event.source === "whatsapp";

function newest(events, test) {
  let found = null;
  for (const event of events) {
    if (!test(event)) continue;
    const gap = found ? new Date(event.created_at) - new Date(found.created_at) || Number(event.id) - Number(found.id) : 1;
    if (gap > 0) found = event;
  }
  return found;
}

// The highest event id among the student's messages, or null. Results store it, so a later message is easy to spot.
export function newestMessageId(events) {
  const ids = events.filter(isStudentMessage).map(e => Number(e.id));
  return ids.length ? Math.max(...ids) : null;
}

function hasNewMessage(lead, messageId) {
  return Boolean(lead.queue_status) && messageId !== null
    && (lead.queue_seen_event_id == null || messageId > Number(lead.queue_seen_event_id));
}

// The last result saved for a lead, or null once the student has written again.
function currentStatus(lead, messageId) {
  return hasNewMessage(lead, messageId) ? null : lead.queue_status || null;
}

const OUTCOMES = {
  booked: { tag: "Booked", title: "Booked, no call needed", detail: "They booked a room with you." },
  lost: { tag: "Lost", title: "Lost, no call needed", detail: "They come back to the queue if they write again." },
};

// Adds the "Booked" or "Lost" tag for the board and drawer. The score and bucket stay as they are.
export function withOutcome(lead, result, events) {
  const outcome = OUTCOMES[currentStatus(lead, newestMessageId(events))];
  if (!outcome) return result;
  return {
    ...result,
    outcome: outcome.tag,
    nextAction: { title: outcome.title, detail: outcome.detail, suggestedMessage: null },
  };
}

function timerFrom(startMs, nowMs, timed) {
  const elapsed = nowMs - startMs;
  if (elapsed > WAITING_MS) return { kind: "waiting", days: Math.floor(elapsed / DAY_MS) };
  if (!timed) return { kind: "none" };
  const dueAt = startMs + FIRST_CALL_MS;
  return { kind: nowMs < dueAt ? "countdown" : "overdue", dueAt };
}

function actionFor({ lead, result, status, tries, qualifies, newMessage }) {
  const first = firstName(lead);
  if (tries >= TIMES.noAnswerLimit) {
    return {
      title: "Send a WhatsApp message instead",
      detail: `No answer ${tries} times in a row.`,
      message: `Hi ${first}, I tried to call you about your room. When is a good time to talk, or would you rather message here?`,
    };
  }
  if (status === "no_answer") {
    return {
      title: "Call again",
      detail: "They did not answer last time.",
      message: `Hi ${first}, I tried to call you about your room. When is a good time to talk?`,
    };
  }
  if (status === "call_later") {
    return {
      title: "Call now, as planned",
      detail: "You planned this call.",
      message: `Hi ${first}, I planned to call you about your room now. Is this still a good time?`,
    };
  }
  if (status === "connected") {
    return {
      title: "Follow up on your last call",
      detail: "You planned this follow-up.",
      message: `Hi ${first}, following up on our call about your room. Do you have any questions?`,
    };
  }
  if (newMessage && !qualifies && !isStopped(result)) {
    return { title: "Read their new message and reply", detail: "They wrote after your last call.", message: null };
  }
  return { title: result.nextAction.title, detail: "", message: result.nextAction.suggestedMessage };
}

export const isStopped = result => result.flags.includes("stopped / booked elsewhere");

// The results that still count, newest first: corrections are left out, and so is whatever they cancelled.
export function standingResults(rows) {
  const undone = new Set(rows.filter(r => r.step === "undo").map(r => Number(r.target_id)));
  const cancelled = new Set(undone);
  for (const r of rows) {
    if (r.step === "move_back" && r.target_id != null && !undone.has(Number(r.id))) cancelled.add(Number(r.target_id));
  }
  return rows.filter(r => !r.step && !cancelled.has(Number(r.id))).sort((a, b) => Number(b.id) - Number(a.id));
}

// One lead's place in the queue: exactly one tab. Without a result it is in To call, whatever its bucket.
// rows are the lead's own call_results.
export function queueEntry({ lead, result }, events, now = new Date(), rows = []) {
  const nowMs = new Date(now).getTime();
  const messageId = newestMessageId(events);
  const newMessage = hasNewMessage(lead, messageId);
  const status = currentStatus(lead, messageId);
  const dueAt = status && lead.queue_due_at ? new Date(lead.queue_due_at).getTime() : null;
  const isDue = dueAt !== null && nowMs >= dueAt;
  const qualifies = !isStopped(result) && (["High", "Medium"].includes(result.bucket) || result.flags.includes("new enquiry"));

  let tab = "to_call";
  if (lead.queue_status === "booked") tab = "booked";
  else if (status && !isDue) tab = status;

  let timer = { kind: "none" };
  if (tab === "to_call" && isDue) timer = timerFrom(dueAt, nowMs, true);
  else if (tab === "to_call" && !isStopped(result)) {
    const last = newest(events, isStudentMessage) || newest(events, e => e.source !== "crm");
    timer = timerFrom(new Date(last ? last.created_at : lead.created_at).getTime(), nowMs, qualifies && result.bucket === "High");
  } else if (dueAt !== null && tab !== "booked") timer = { kind: "until", dueAt };

  const standing = standingResults(rows);
  const tries = status === "no_answer" ? lead.queue_no_answers : 0;
  return {
    lead, result, tab, timer, messageId, newMessage, tries,
    status: tab === "booked" ? "booked" : status,
    tag: tab === "to_call" ? (isDue ? DUE_TAGS[status] : null) : tab === "booked" && newMessage ? "New message" : null,
    saved: standing.find(r => r.result === (tab === "booked" ? "booked" : status)) || null,
    note: standing.find(r => r.note)?.note || "",
    action: actionFor({ lead, result, status, tries, qualifies, newMessage }),
  };
}

function urgency({ timer, tag, result }) {
  if (isStopped(result)) return 5;
  if (timer.kind === "overdue") return 0;
  if (timer.kind === "countdown") return 1;
  if ((result.bucket === "High" && timer.kind === "waiting") || tag) return 2;
  return result.flags.includes("new enquiry") ? 3 : 4;
}

const savedAt = entry => (entry.saved ? new Date(entry.saved.created_at).getTime() : 0);
const dueFirst = (a, b) => (a.timer.dueAt ?? Infinity) - (b.timer.dueAt ?? Infinity) || savedAt(b) - savedAt(a);
const newestFirst = (a, b) => b.newMessage - a.newMessage || savedAt(b) - savedAt(a);

const ORDER = {
  to_call: (a, b) => compareBuckets(a, b)
    || urgency(a) - urgency(b)
    || (urgency(a) < 2 && a.timer.dueAt - b.timer.dueAt)
    || compareLeads(a, b),
  // Infinity - Infinity is NaN, which falls through to the newest result.
  connected: dueFirst,
  no_answer: dueFirst,
  call_later: dueFirst,
  booked: newestFirst,
  lost: newestFirst,
};

export function resultsByPhone(results) {
  const map = new Map();
  for (const r of results) {
    if (!map.has(r.lead_phone)) map.set(r.lead_phone, []);
    map.get(r.lead_phone).push(r);
  }
  return map;
}

// Every tab for one agent: their own leads, plus the other agent's overdue ones in To call.
// A lead without one of our agents shows to both.
export function buildTabs(items, eventsByPhone, results, agent, now = new Date()) {
  const rows = resultsByPhone(results);
  const tabs = Object.fromEntries(Object.keys(TABS).map(id => [id, []]));
  for (const item of items) {
    const { phone, owner } = item.lead;
    const entry = queueEntry(item, eventsByPhone.get(phone) || [], now, rows.get(phone));
    entry.mine = owner === agent;
    if (entry.mine || entry.timer.kind === "overdue" || !AGENTS.includes(owner)) tabs[entry.tab].push(entry);
  }
  for (const id of Object.keys(tabs)) tabs[id].sort(ORDER[id]);
  return tabs;
}

// Watches timers between two looks at the queue. Returns the leads whose saved time was reached in between.
// A time that was changed, or skipped with "Call now", does not count.
export function createTimerWatch() {
  let waiting = new Map();
  return {
    reset() { waiting = new Map(); },
    check(tabs) {
      const reached = tabs.to_call.filter(e => e.tag && waiting.get(e.lead.phone) === e.lead.queue_due_at);
      waiting = new Map(["connected", "no_answer", "call_later"].flatMap(id => tabs[id])
        .filter(e => e.timer.kind === "until").map(e => [e.lead.phone, e.lead.queue_due_at]));
      return reached;
    },
  };
}

const pad = n => String(n).padStart(2, "0");

// "1h 42m" and "2d 3h", with seconds for the last minutes.
export function remainingText(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds <= TIMES.soonMinutes * 60) return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${pad(seconds % 60)}s`;
  const minutes = Math.ceil(seconds / 60);
  const [big, small, units] = minutes >= 1440
    ? [Math.floor(minutes / 1440), Math.floor(minutes % 1440 / 60), "dh"]
    : [Math.floor(minutes / 60), minutes % 60, "hm"];
  if (!big) return `${small}m`;
  return small ? `${big}${units[0]} ${small}${units[1]}` : `${big}${units[0]}`;
}

export function isSoon(timer, now = new Date()) {
  return Boolean(timer.dueAt) && timer.kind !== "overdue" && timer.dueAt - new Date(now).getTime() <= TIMES.soonMinutes * MINUTE_MS;
}

const UNTIL = { connected: "Follow up in", no_answer: "Back in", call_later: "Call in" };

export function timerText({ timer, tab }, now = new Date()) {
  const nowMs = new Date(now).getTime();
  if (timer.kind === "overdue") return "Overdue";
  if (timer.kind === "waiting") return `Waiting ${timer.days} ${timer.days === 1 ? "day" : "days"}`;
  if (timer.kind === "none") return "";
  if (timer.kind === "until") {
    const text = `${UNTIL[tab]} ${remainingText(timer.dueAt - nowMs)}`;
    return tab === "call_later" ? `${text} · ${whenText(timer.dueAt, now)}` : text;
  }
  const seconds = Math.max(0, Math.ceil((timer.dueAt - nowMs) / 1000));
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
// Some browsers put a narrow no-break space before AM and PM.
export const clockText = at => clock.format(new Date(at)).replace(/\s/g, " ");
export const dateText = at => `${day.format(new Date(at))}, ${clockText(at)}`;

const midnight = (date, plusDays = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + plusDays).getTime();

// "today, 6:15 PM", "tomorrow, 11:00 AM" or "28 Dec, 11:00 AM", in the agent's own time zone.
export function whenText(at, now = new Date()) {
  const date = midnight(new Date(at));
  const names = [[-1, "yesterday"], [0, "today"], [1, "tomorrow"]];
  const near = names.find(([offset]) => midnight(new Date(now), offset) === date);
  return near ? `${near[1]}, ${clockText(at)}` : dateText(at);
}

const atHour = (now, plusDays, hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + plusDays, hour);

// Quick answers to "When should we call them?". Ones that have passed are left out.
export function callChoices(now = new Date()) {
  const minutes = n => ({ id: `m${n}`, label: n < 60 ? `${n} minutes` : n === 60 ? "1 hour" : `${n / 60} hours`, at: new Date(now.getTime() + n * MINUTE_MS) });
  return [
    ...TIMES.quickCallMinutes.map(minutes),
    { id: "evening", label: `This evening, ${clockText(atHour(now, 0, TIMES.eveningHour))}`, at: atHour(now, 0, TIMES.eveningHour) },
    { id: "tomorrow", label: `Tomorrow, ${clockText(atHour(now, 1, TIMES.morningHour))}`, at: atHour(now, 1, TIMES.morningHour) },
  ].filter(choice => choice.at > now);
}

export function followUpChoices(now = new Date()) {
  return TIMES.followUpDays.map(days => {
    const at = atHour(now, days, TIMES.morningHour);
    return { id: `d${days}`, label: days === 1 ? `Tomorrow, ${clockText(at)}` : days === 7 ? "In 1 week" : `In ${days} days`, at };
  });
}

// What the page says after a save.
export function savedText(name, action, saved, now = new Date()) {
  const back = verb => (whenText(saved.due_at, now).startsWith("today") ? `${verb} at ${clockText(saved.due_at)}.` : `${verb} ${whenText(saved.due_at, now)}.`);
  switch (action) {
    case "connected": return `Moved ${name} to Connected. ${saved.due_at ? back("Follow-up") : "No follow-up planned."}`;
    case "no_answer": return `Moved ${name} to No answer. ${back("Back")}${saved.no_answers >= TIMES.noAnswerLimit ? ` ${saved.no_answers} in a row, so send a WhatsApp message.` : ""}`;
    case "call_later": return `Moved ${name} to Call later. ${back("Back")}`;
    case "booked": return `Moved ${name} to Booked. They stay there.`;
    case "lost": return `Moved ${name} to Lost. They come back if they write again.`;
    case "take_over": return `${name} is now yours, in To call.`;
    case "change_time": return `Time changed for ${name}. ${back("Back")}`;
    case "call_now": return `Moved ${name} to To call. Call them now.`;
    case "move_back": return `Moved ${name} back to To call.`;
    default: return `Undone. ${name} is back where they were.`;
  }
}

// The strongest reason in favour, so a penalty is never shown as why to call.
export function mainReason(result) {
  return result.reasons.find(r => r.points > 0) || null;
}

const CALLS = ["connected", "no_answer", "booked"];

// Team numbers. The first call is timed from the student's newest message at that moment.
export function queueStats(items, eventsByPhone, results, now = new Date()) {
  const firstCalls = new Map();
  for (const r of standingResults(results)) {
    if (!CALLS.includes(r.result)) continue;
    const known = firstCalls.get(r.lead_phone);
    if (!known || Number(r.id) < Number(known.id)) firstCalls.set(r.lead_phone, r);
  }
  const waits = [];
  for (const [phone, call] of firstCalls) {
    const message = (eventsByPhone.get(phone) || []).find(e => Number(e.id) === Number(call.seen_event_id));
    if (message) waits.push(Math.max(0, new Date(call.created_at) - new Date(message.created_at)));
  }

  const booked = items.filter(i => i.lead.queue_status === "booked");
  const bySource = {};
  for (const { lead } of booked) bySource[sourceOf(lead)] = (bySource[sourceOf(lead)] || 0) + 1;

  return {
    averageFirstCallMs: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null,
    overdue: items.filter(i => queueEntry(i, eventsByPhone.get(i.lead.phone) || [], now).timer.kind === "overdue").length,
    booked: booked.length,
    bookedBySource: Object.entries(bySource).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  };
}

export function durationText(ms) {
  if (ms === null) return "No calls yet";
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes < 1) return "Under 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`;
  return `${Math.round(minutes / 144) / 10} days`;
}

// Results as timeline entries. They stay out of the events the score reads.
export function resultEvents(results, phone) {
  const steps = {
    change_time: r => `Time changed: ${dateText(r.due_at)}`,
    call_now: () => "Moved to To call early",
    move_back: r => `Moved back to To call from ${TABS[r.result]}`,
    undo: r => {
      const target = results.find(t => Number(t.id) === Number(r.target_id));
      return target ? `Undid: ${titleOf(target)}` : "Undid the last step";
    },
  };
  const titles = {
    connected: r => (r.due_at ? `Connected, follow-up ${dateText(r.due_at)}` : "Connected"),
    no_answer: () => "No answer",
    call_later: r => `Call later: ${dateText(r.due_at)}`,
    booked: () => "Booked",
    lost: r => `Lost: ${LOST_REASONS[r.reason].toLowerCase()}`,
    take_over: r => `${r.agent} took over${r.previous_owner ? ` from ${r.previous_owner}` : ""}`,
  };
  const titleOf = r => (steps[r.step] || titles[r.result])(r);
  return results.filter(r => r.lead_phone === phone).map(r => ({
    id: `result-${r.id}`,
    source: "result",
    title: titleOf(r),
    text: [r.note, r.result === "take_over" && !r.step ? null : `By ${r.agent}`].filter(Boolean).join(" · "),
    created_at: r.created_at,
  }));
}
