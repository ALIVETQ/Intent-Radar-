// The agent queue: who needs action now, how urgent it is, and the team's results. Pure functions, no page access.
import { compareLeads, firstName } from "./scoring.js";
import { sourceOf } from "./sources.js";
import { TIMES } from "./times.js";

export const AGENTS = ["Riya", "Kabir"];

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

// The last result saved for a lead, or null once the student has written again.
function currentStatus(lead, messageId) {
  const wroteSince = messageId !== null && (lead.queue_seen_event_id == null || messageId > Number(lead.queue_seen_event_id));
  return wroteSince ? null : lead.queue_status || null;
}

const OUTCOMES = { booked: "Booked", lost: "Lost" };

// Adds the "Booked" or "Lost" tag for the board and drawer. The score and bucket stay as they are.
export function withOutcome(lead, result, events) {
  const outcome = OUTCOMES[currentStatus(lead, newestMessageId(events))];
  if (!outcome) return result;
  if (outcome === "Lost") return { ...result, outcome };
  return {
    ...result,
    outcome,
    nextAction: { title: "Booked, no call needed", detail: "They booked a room with you.", suggestedMessage: null },
  };
}

function timerFrom(startMs, nowMs, timed) {
  const elapsed = nowMs - startMs;
  if (elapsed > WAITING_MS) return { kind: "waiting", days: Math.floor(elapsed / DAY_MS) };
  if (!timed) return { kind: "none" };
  const dueAt = startMs + FIRST_CALL_MS;
  return { kind: nowMs < dueAt ? "countdown" : "overdue", dueAt };
}

function actionFor(lead, result, callback, noAnswers) {
  const first = firstName(lead);
  if (noAnswers >= TIMES.noAnswerLimit) {
    return {
      title: "Send a WhatsApp message instead",
      detail: `No answer ${noAnswers} times in a row.`,
      message: `Hi ${first}, I tried to call you about your room. When is a good time to talk, or would you rather message here?`,
    };
  }
  if (callback === "no_answer") {
    return {
      title: "Call again",
      detail: "They did not answer last time.",
      message: `Hi ${first}, I tried to call you about your room. When is a good time to talk?`,
    };
  }
  if (callback === "call_later") {
    return {
      title: "Call now, as planned",
      detail: "You planned this call.",
      message: `Hi ${first}, I planned to call you about your room now. Is this still a good time?`,
    };
  }
  return { title: result.nextAction.title, detail: "", message: result.nextAction.suggestedMessage };
}

// One lead's place in the queue, or null when nobody has to act on it now.
export function queueEntry({ lead, result }, events, now = new Date()) {
  const nowMs = new Date(now).getTime();
  if (lead.queue_status === "booked" || result.flags.includes("stopped / booked elsewhere")) return null;

  const messageId = newestMessageId(events);
  const status = currentStatus(lead, messageId);
  if (status === "connected" || status === "lost") return null;

  let timer;
  if (status) {
    const comesBack = new Date(lead.queue_due_at).getTime();
    if (nowMs < comesBack) return null;
    timer = timerFrom(comesBack, nowMs, true);
  } else {
    if (result.bucket !== "High" && result.bucket !== "Medium" && !result.flags.includes("new enquiry")) return null;
    const last = newest(events, isStudentMessage) || newest(events, e => e.source !== "crm");
    timer = timerFrom(new Date(last ? last.created_at : lead.created_at).getTime(), nowMs, result.bucket === "High");
  }

  const noAnswers = status === "no_answer" ? lead.queue_no_answers : 0;
  return { lead, result, timer, callback: status, messageId, action: actionFor(lead, result, status, noAnswers) };
}

function urgency({ timer, callback, result }) {
  if (timer.kind === "overdue") return 0;
  if (timer.kind === "countdown") return 1;
  if (result.bucket === "High" || callback) return 2;
  return result.flags.includes("new enquiry") ? 3 : 4;
}

function compareEntries(a, b) {
  const level = urgency(a);
  return level - urgency(b)
    || (level < 2 && a.timer.dueAt - b.timer.dueAt)
    || compareLeads(a, b);
}

// The agent's own leads, plus overdue ones from the other agent. A lead without one of our agents shows to both.
export function buildQueue(items, eventsByPhone, agent, now = new Date()) {
  return items
    .map(item => queueEntry(item, eventsByPhone.get(item.lead.phone) || [], now))
    .filter(Boolean)
    .map(entry => ({ ...entry, mine: entry.lead.owner === agent }))
    .filter(e => e.mine || e.timer.kind === "overdue" || !AGENTS.includes(e.lead.owner))
    .sort(compareEntries);
}

const pad = n => String(n).padStart(2, "0");

export function timerText(timer, now = new Date()) {
  if (timer.kind === "overdue") return "Overdue";
  if (timer.kind === "waiting") return `Waiting ${timer.days} ${timer.days === 1 ? "day" : "days"}`;
  if (timer.kind === "none") return "";
  const seconds = Math.max(0, Math.ceil((timer.dueAt - new Date(now).getTime()) / 1000));
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

// The strongest reason in favour, so a penalty is never shown as why to call.
export function mainReason(result) {
  return result.reasons.find(r => r.points > 0) || null;
}

const CALLS = ["connected", "no_answer", "booked"];

// Team numbers. The first call is timed from the student's newest message at that moment.
export function queueStats(items, eventsByPhone, results, now = new Date()) {
  const firstCalls = new Map();
  for (const r of results) {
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
    overdue: items.filter(i => queueEntry(i, eventsByPhone.get(i.lead.phone) || [], now)?.timer.kind === "overdue").length,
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

const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const timeText = iso => when.format(new Date(iso));

// Results as timeline entries. They stay out of the events the score reads.
export function resultEvents(results, phone) {
  const titles = {
    connected: () => "Connected",
    no_answer: () => "No answer",
    call_later: r => `Call later: ${timeText(r.due_at)}`,
    booked: () => "Booked",
    lost: r => `Lost: ${LOST_REASONS[r.reason].toLowerCase()}`,
    take_over: r => `${r.agent} took over${r.previous_owner ? ` from ${r.previous_owner}` : ""}`,
  };
  return results.filter(r => r.lead_phone === phone).map(r => ({
    id: `result-${r.id}`,
    source: "result",
    title: titles[r.result](r),
    text: [r.note, r.result === "take_over" ? null : `By ${r.agent}`].filter(Boolean).join(" · "),
    created_at: r.created_at,
  }));
}
