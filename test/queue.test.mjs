import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { scoreLead } from "../js/scoring.js";
import { TIMES } from "../js/times.js";
import {
  buildTabs, callChoices, createTimerWatch, durationText, followUpChoices, isSoon, mainReason, newestMessageId, queueEntry,
  queueStats, remainingText, resultEvents, savedText, standingResults, timerText, whenText, withOutcome,
} from "../js/queue.js";

const NOW = new Date("2026-12-06T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ago = ms => new Date(NOW.getTime() - ms).toISOString();
const later = ms => new Date(NOW.getTime() + ms);

let ids = 0;
const message = (msAgo, fields = {}) => ({ id: ++ids, source: "whatsapp", type: "message", created_at: ago(msAgo), fields });
const URGENT = { asked_housing: true, move_in_days: 7 };
const ASKED = { asked_housing: true };

const person = (extra = {}) => ({ name: "Asha Verma", phone: "+919811000001", owner: "Riya", crm_stage: "new", created_at: ago(90 * 24 * HOUR), ...extra });
const entry = (lead, events, now = NOW) => queueEntry({ lead, result: scoreLead(lead, events, now) }, events, now);
const tabsFor = (agent, pairs, now = NOW, results = []) => buildTabs(
  pairs.map(([lead, events]) => ({ lead, result: scoreLead(lead, events, now) })),
  new Map(pairs.map(([lead, events]) => [lead.phone, events])), results, agent, now);
const queueFor = (...args) => tabsFor(...args).to_call;
// The lead as supabase/queue2.sql leaves it after a result.
const after = (queue_status, events, extra = {}) => person({ queue_status, queue_result_id: 1, queue_seen_event_id: newestMessageId(events), queue_no_answers: 0, ...extra });

describe("timer", () => {
  test("a High lead counts down 15 minutes from the latest message", () => {
    const e = entry(person(), [message(3 * HOUR, URGENT), message(5 * MINUTE, URGENT)]);
    assert.equal(e.timer.kind, "countdown");
    assert.equal(timerText(e, NOW), "10:00");
    assert.equal(timerText(e, later(MINUTE + 1000)), "08:59");
  });
  test("then it is overdue, until the message is over 24 hours old", () => {
    assert.equal(timerText(entry(person(), [message(15 * MINUTE, URGENT)]), NOW), "Overdue");
    assert.equal(timerText(entry(person(), [message(24 * HOUR, URGENT)]), NOW), "Overdue");
    assert.equal(timerText(entry(person(), [message(24 * HOUR + MINUTE, URGENT)]), NOW), "Waiting 1 day");
    assert.equal(timerText(entry(person(), [message(75 * HOUR, URGENT)]), NOW), "Waiting 3 days");
  });
  test("a call note does not restart it", () => {
    const events = [message(20 * MINUTE, URGENT), { ...message(0), source: "call", type: "call_note" }];
    assert.equal(entry(person(), events).timer.kind, "overdue");
  });
  test("other leads have no countdown, only the days waited", () => {
    assert.equal(entry(person(), [message(HOUR, ASKED)]).timer.kind, "none");
    assert.equal(timerText(entry(person(), [message(30 * HOUR, ASKED)]), NOW), "Waiting 1 day");
  });
});

describe("who is in the queue", () => {
  test("every lead without a result is in To call, also quiet and stopped ones", () => {
    for (const events of [[message(HOUR, URGENT)], [message(60 * HOUR, ASKED)], []]) assert.equal(entry(person(), events).tab, "to_call");
    assert.equal(entry(person(), [message(HOUR, ASKED)]).action.title, "Reply today and ask for their move-in date");
    const stopped = entry(person(), [message(50 * HOUR, URGENT), message(30 * HOUR, { status: "booked_elsewhere" })]);
    assert.deepEqual([stopped.tab, stopped.timer.kind, stopped.action.title], ["to_call", "none", "Close the lead, no further outreach"]);
  });
  test("overdue leads also show to the other agent, others do not", () => {
    const overdue = [person(), [message(HOUR, URGENT)]];
    const counting = [person({ phone: "+919811000002" }), [message(MINUTE, URGENT)]];
    assert.deepEqual(queueFor("Riya", [counting, overdue]).map(e => [e.lead.phone, e.mine]), [["+919811000001", true], ["+919811000002", true]]);
    assert.deepEqual(queueFor("Kabir", [counting, overdue]).map(e => [e.lead.phone, e.mine]), [["+919811000001", false]]);
  });
  test("a lead without an owner shows to both agents", () => {
    const pair = [person({ owner: null }), [message(HOUR, ASKED)]];
    for (const agent of ["Riya", "Kabir"]) assert.equal(queueFor(agent, [pair]).length, 1);
  });
  test("High, Medium, Potential, Low; inside a group overdue, counting down, waiting, the rest", () => {
    const make = (name, events, extra) => [person({ name, phone: `+91981100${name.length}${events[0].id}`, ...extra }), events];
    const pairs = [
      make("medium", [message(50 * HOUR, ASKED)], { lead_source: "counsellor" }),
      make("stopped", [message(HOUR, URGENT), message(MINUTE, { status: "booked_elsewhere" })]),
      make("low", [message(60 * HOUR, ASKED)]),
      make("fresh", [message(HOUR, ASKED)]),
      make("waiting", [message(50 * HOUR, URGENT)]),
      make("soon", [message(5 * MINUTE, URGENT)]),
      make("late", [message(30 * MINUTE, URGENT)]),
      make("later", [message(HOUR, URGENT)]),
    ];
    assert.deepEqual(queueFor("Riya", pairs).map(e => e.lead.name), ["later", "late", "soon", "waiting", "medium", "fresh", "low", "stopped"]);
  });
  test("the main reason is never a penalty", () => {
    assert.equal(mainReason({ reasons: [{ label: "Bad", points: -40 }, { label: "Good", points: 5 }] }).label, "Good");
  });
});

describe("moving between tabs", () => {
  const first = message(HOUR, URGENT);
  const again = message(MINUTE, URGENT);
  const due = ms => ({ queue_due_at: later(ms).toISOString(), queue_no_answers: 1 });
  const tabOf = (...args) => entry(...args).tab;

  test("each result moves the lead to its own tab, and it is in no other", () => {
    for (const status of ["connected", "no_answer", "call_later", "booked", "lost"]) {
      const lead = after(status, [first], ["no_answer", "call_later"].includes(status) ? due(HOUR) : {});
      const tabs = tabsFor("Riya", [[lead, [first]]]);
      assert.deepEqual(Object.keys(tabs).filter(id => tabs[id].length), [status]);
    }
  });
  test("a new message moves the lead to To call at once, except from Booked", () => {
    for (const status of ["connected", "no_answer", "call_later", "lost"]) {
      const e = entry(after(status, [first], due(HOUR)), [first, again]);
      assert.deepEqual([e.tab, e.tag, e.timer.kind], ["to_call", null, "countdown"], status);
    }
    const booked = entry(after("booked", [first]), [first, again]);
    assert.deepEqual([booked.tab, booked.tag], ["booked", "New message"]);
    assert.equal(entry(after("booked", [first]), [first]).tag, null);
  });
  test("a new message counts even when the lead is not hot or has stopped", () => {
    const old = message(60 * HOUR, ASKED);
    const thanks = entry(after("connected", [old]), [old, message(MINUTE, {})]);
    assert.deepEqual([thanks.tab, thanks.action.title], ["to_call", "Read their new message and reply"]);
    const stopped = entry(after("call_later", [first], due(HOUR)), [first, message(MINUTE, { status: "booked_elsewhere" })]);
    assert.deepEqual([stopped.tab, stopped.action.title], ["to_call", "Close the lead, no further outreach"]);
  });
  test("moved back or undone, the lead is in To call whatever its bucket", () => {
    const old = message(60 * HOUR, ASKED);
    assert.equal(tabOf(person({ queue_status: null, queue_result_id: 9 }), [old]), "to_call");
  });

  const TAGS = { connected: "Follow-up", no_answer: "Try again", call_later: "Call back" };
  for (const [status, tag] of Object.entries(TAGS)) {
    test(`${status}: at zero the lead moves to To call, tagged "${tag}", with the last note`, () => {
      const old = message(60 * HOUR, ASKED);
      const lead = after(status, [old], due(HOUR));
      const rows = [{ id: 1, lead_phone: lead.phone, result: "connected", note: "Likes en-suite", created_at: ago(HOUR) }];
      const at = ms => queueEntry({ lead, result: scoreLead(lead, [old], later(ms)) }, [old], later(ms), rows);
      assert.deepEqual([at(HOUR - 1000).tab, at(HOUR - 1000).tag], [status, null]);
      const reached = at(HOUR);
      assert.deepEqual([reached.tab, reached.tag, reached.note, reached.timer.kind], ["to_call", tag, "Likes en-suite", "countdown"]);
      assert.equal(at(HOUR + 15 * MINUTE).timer.kind, "overdue");
      assert.equal(at(80 * HOUR).tab, "to_call", "also when the page was closed for days");
    });
  }
  test("a due lead comes first in its own group, never above a higher one", () => {
    const old = message(60 * HOUR, ASKED);
    const pairs = [
      [person({ phone: "+1", name: "fresh" }), [message(HOUR, ASKED)]],
      [person({ phone: "+2", name: "waiting" }), [message(50 * HOUR, URGENT)]],
      [after("call_later", [old], { ...due(0), phone: "+3", name: "due" }), [old]],
      [person({ phone: "+4", name: "low" }), [message(50 * HOUR, ASKED)]],
    ];
    assert.deepEqual(queueFor("Riya", pairs).map(e => e.lead.name), ["waiting", "fresh", "due", "low"]);
  });
  test("the page notices a timer reaching zero once, but not a changed time", () => {
    const watch = createTimerWatch();
    const look = (lead, now) => watch.check(tabsFor("Riya", [[lead, [first]]], now)).map(e => e.lead.phone);
    const lead = after("call_later", [first], due(HOUR));
    assert.deepEqual(look(lead, NOW), []);
    assert.deepEqual(look(lead, later(HOUR)), ["+919811000001"]);
    assert.deepEqual(look(lead, later(HOUR + 1000)), []);
    watch.reset();
    look(lead, NOW);
    assert.deepEqual(look({ ...lead, ...due(0) }, later(1000)), [], "Call now");
    const moved = { ...lead, ...due(2 * HOUR) };
    assert.deepEqual([look(moved, later(HOUR)), look(moved, later(2 * HOUR)).length], [[], 1]);
  });
  test("three no answers in a row suggest a WhatsApp message, in the tab and when due", () => {
    const lead = after("no_answer", [first], { ...due(HOUR), queue_no_answers: TIMES.noAnswerLimit });
    for (const now of [NOW, later(HOUR)]) assert.equal(entry(lead, [first], now).action.title, "Send a WhatsApp message instead");
    assert.equal(entry(lead, [first, again]).action.title, "Call within 15 minutes");
  });
  test("tabs with a timer show the soonest first, and follow-ups come before none", () => {
    const pair = (name, status, extra) => [after(status, [first], { name, phone: `+${name}`, ...extra }), [first]];
    const tabs = tabsFor("Riya", [
      pair("b", "call_later", due(2 * HOUR)), pair("a", "call_later", due(HOUR)),
      pair("none", "connected"), pair("soon", "connected", due(HOUR)),
    ]);
    assert.deepEqual([tabs.call_later, tabs.connected].map(t => t.map(e => e.lead.name)), [["a", "b"], ["soon", "none"]]);
  });
  test("each agent sees only their own leads outside To call", () => {
    const pairs = [[after("lost", [first]), [first]]];
    assert.deepEqual([tabsFor("Riya", pairs).lost.length, tabsFor("Kabir", pairs).lost.length], [1, 0]);
  });
});

describe("times", () => {
  const local = (d, h, m = 0) => new Date(2026, 11, d, h, m);
  test("remaining time is short, with seconds for the last 10 minutes", () => {
    assert.deepEqual([102 * MINUTE, 120 * MINUTE, 27 * HOUR, 48 * HOUR, 42 * MINUTE, 605 * 1000, 10 * MINUTE, 65_000, 9_000, -5].map(remainingText),
      ["1h 42m", "2h", "1d 3h", "2d", "42m", "11m", "10m 00s", "1m 05s", "9s", "0s"]);
  });
  test("the last 10 minutes are highlighted", () => {
    const timer = left => ({ kind: "until", dueAt: NOW.getTime() + left });
    assert.deepEqual([11, 10, 1].map(m => isSoon(timer(m * MINUTE), NOW)), [false, true, true]);
  });
  test("tab timers say what happens and when", () => {
    const now = local(6, 14, 55);
    const at = dueAt => ({ kind: "until", dueAt: dueAt.getTime() });
    assert.equal(timerText({ tab: "call_later", timer: at(local(6, 18, 15)) }, now), "Call in 3h 20m · today, 6:15 PM");
    assert.equal(timerText({ tab: "no_answer", timer: at(local(6, 16, 37)) }, now), "Back in 1h 42m");
    assert.deepEqual([local(5, 9), local(7, 11), local(9, 0, 5)].map(d => whenText(d, now)), ["yesterday, 9:00 AM", "tomorrow, 11:00 AM", "9 Dec, 12:05 AM"]);
  });
  test("quick choices leave out what has passed", () => {
    const labels = now => callChoices(now).map(c => c.label);
    assert.deepEqual(labels(local(6, 17, 59)), ["30 minutes", "1 hour", "3 hours", "This evening, 6:00 PM", "Tomorrow, 11:00 AM"]);
    assert.ok(!labels(local(6, 18)).includes("This evening, 6:00 PM"));
    assert.deepEqual(callChoices(local(31, 20)).at(-1).at, new Date(2027, 0, 1, 11));
    assert.deepEqual(followUpChoices(local(6, 9)).map(c => [c.label, c.at.getDate()]), [["Tomorrow, 11:00 AM", 7], ["In 3 days", 9], ["In 1 week", 13]]);
  });
  test("the message after a save says what happens next", () => {
    const now = local(6, 14, 51);
    const saved = { due_at: local(6, 16, 51).toISOString(), no_answers: 1 };
    assert.equal(savedText("Asha", "no_answer", saved, now), "Moved Asha to No answer. Back at 4:51 PM.");
    assert.match(savedText("Asha", "no_answer", { ...saved, no_answers: 3 }, now), /3 in a row, so send a WhatsApp message/);
    assert.equal(savedText("Asha", "connected", { due_at: local(7, 11).toISOString() }, now), "Moved Asha to Connected. Follow-up tomorrow, 11:00 AM.");
  });
});

describe("results and corrections", () => {
  const first = message(HOUR, URGENT);
  const again = message(MINUTE, URGENT);

  test("undone and moved-back results no longer count, unless that was undone too", () => {
    const booked = { id: 1, result: "booked" };
    const back = { id: 2, result: "booked", step: "move_back", target_id: 1 };
    const undo = { id: 3, result: "booked", step: "undo", target_id: 2 };
    const ids = rows => standingResults(rows).map(r => r.id);
    assert.deepEqual([ids([booked]), ids([booked, back]), ids([booked, back, undo])], [[1], [], [1]]);
    assert.deepEqual(ids([booked, { id: 2, result: "booked", step: "undo", target_id: 1 }]), []);
  });
  test("results do not change the score", () => {
    const plain = scoreLead(person(), [first], NOW);
    for (const status of ["connected", "no_answer", "call_later", "booked", "lost"]) {
      assert.deepEqual(scoreLead(after(status, [first]), [first], NOW), plain);
    }
  });
  test("Booked and Lost are tagged until the student writes again, with the same score and bucket", () => {
    const shown = (status, events) => {
      const lead = after(status, [first]);
      const plain = scoreLead(lead, events, NOW);
      const tagged = withOutcome(lead, plain, events);
      assert.deepEqual([tagged.score, tagged.bucket, tagged.breakdown], [plain.score, plain.bucket, plain.breakdown]);
      return [tagged.outcome, tagged.nextAction.title];
    };
    assert.deepEqual(shown("booked", [first]), ["Booked", "Booked, no call needed"]);
    assert.deepEqual(shown("lost", [first]), ["Lost", "Lost, no call needed"]);
    for (const status of ["booked", "lost"]) assert.deepEqual(shown(status, [first, again]), [undefined, "Call within 15 minutes"]);
    for (const status of ["connected", "no_answer", "call_later", null]) assert.equal(shown(status, [first])[0], undefined);
  });
  test("every result has a timeline entry", () => {
    const row = (result, extra) => ({ id: ++ids, lead_phone: "+1", agent: "Riya", result, created_at: ago(0), ...extra });
    const titles = resultEvents([
      row("connected", { note: "Likes en-suite" }), row("no_answer", { due_at: ago(0) }), row("call_later", { due_at: ago(0) }),
      row("booked"), row("lost", { reason: "booked_elsewhere" }), row("take_over", { previous_owner: "Kabir" }),
      { ...row("booked"), lead_phone: "+2" },
    ], "+1");
    assert.equal(titles.length, 6);
    assert.equal(titles[0].text, "Likes en-suite · By Riya");
    assert.match(titles[2].title, /^Call later: 6 Dec/);
    assert.deepEqual([titles[4].title, titles[5].title], ["Lost: booked elsewhere", "Riya took over from Kabir"]);
    const steps = resultEvents([
      row("call_later", { step: "change_time", due_at: ago(0) }), row("no_answer", { step: "call_now" }),
      row("booked", { id: 90, step: "move_back" }), row("booked", { step: "undo", target_id: 90 }),
    ], "+1").map(e => e.title);
    assert.match(steps[0], /^Time changed: 6 Dec/);
    assert.deepEqual(steps.slice(1), ["Moved to To call early", "Moved back to To call from Booked", "Undid: Moved back to To call from Booked"]);
  });
});

describe("results strip", () => {
  test("averages the first call per lead and counts overdue and booked", () => {
    const m1 = message(3 * HOUR, URGENT);
    const m2 = message(2 * HOUR, URGENT);
    const m3 = message(HOUR, URGENT);
    const pairs = [
      [after("booked", [m1], { phone: "+1", lead_source: "referral" }), [m1]],
      [after("connected", [m2], { phone: "+2" }), [m2]],
      [person({ phone: "+3" }), [m3]],
    ];
    const items = pairs.map(([lead, events]) => ({ lead, result: scoreLead(lead, events, NOW) }));
    const row = (id, lead_phone, result, message, minutes) =>
      ({ id, lead_phone, result, seen_event_id: message.id, created_at: new Date(Date.parse(message.created_at) + minutes * MINUTE).toISOString() });
    const results = [row(4, "+1", "booked", m1, 90), row(3, "+2", "connected", m2, 30), row(2, "+1", "no_answer", m1, 10), row(1, "+2", "call_later", m2, 1)];
    const stats = queueStats(items, new Map(pairs.map(([l, e]) => [l.phone, e])), results, NOW);
    assert.deepEqual(stats, { averageFirstCallMs: 20 * MINUTE, overdue: 1, booked: 1, bookedBySource: [["referral", 1]] });
  });
  test("durations read plainly", () => {
    assert.deepEqual([null, 1000, 12 * MINUTE, 60 * MINUTE, 80 * MINUTE, 36 * HOUR].map(durationText),
      ["No calls yet", "Under 1 min", "12 min", "1h", "1h 20m", "1.5 days"]);
  });
});
