import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { scoreLead, messageContributions, compareLeads, RULES } from "../js/scoring.js";

const NOW = new Date("2026-12-06T12:00:00Z");
const DAY = 86_400_000;
const at = daysAgo => new Date(NOW.getTime() - daysAgo * DAY).toISOString();

const EMPTY_FIELDS = {
  asked_housing: false, move_in_days: null, university: null, city: null, budget_gbp: null,
  parent: false, objection: null, status: "active", intake: null, visa_status: null,
};

const web = (type, daysAgo = 0) => ({ source: "web", type, created_at: at(daysAgo), fields: {} });
const msg = (fields, daysAgo = 0, source = "whatsapp") => ({
  source, type: source === "call" ? "call_note" : "message", created_at: at(daysAgo),
  fields: { ...EMPTY_FIELDS, ...fields },
});
// A CRM event scores nothing; it only keeps "gone quiet" from firing when older events are under test.
const touch = (daysAgo = 0) => ({ source: "crm", type: "stage_change", created_at: at(daysAgo), fields: { stage: "offer" } });

const lead = (crm_stage = "offer", extra = {}) => ({
  name: "Karan Malhotra", phone: "+919800000004", university: "University of Westminster",
  intake: "Jan 2027", crm_stage, ...extra,
});

const score = (stage, events) => scoreLead(lead(stage), events, NOW);
// Stage "offer" has multiplier 1.0 and 15 CRM points, so behaviour points read straight off the score.
const behaviour = events => score("offer", [touch(), ...events]).score - 15;

describe("recency weights", () => {
  test("full weight up to 14 days", () => {
    assert.equal(behaviour([web("price_view", 0)]), 10);
    assert.equal(behaviour([web("price_view", 14)]), 10);
  });
  test("half weight from 14 to 30 days", () => {
    assert.equal(behaviour([web("price_view", 14.5)]), 5);
    assert.equal(behaviour([web("price_view", 30)]), 5);
  });
  test("no weight after 30 days", () => {
    assert.equal(behaviour([web("price_view", 30.5)]), 0);
  });
  test("applies to a whole message event", () => {
    const r = score("offer", [touch(), msg({ asked_housing: true, move_in_days: 30 }, 20)]);
    // 30 days said 20 days ago leaves 10 days, which is the 14-day tier.
    assert.equal(r.score, Math.round(15 + (15 + 30) * 0.5));
  });
});

describe("web points", () => {
  test("each type", () => {
    assert.equal(behaviour([web("listing_view")]), 5);
    assert.equal(behaviour([web("room_saved")]), 10);
    assert.equal(behaviour([web("price_view")]), 10);
    assert.equal(behaviour([web("enquiry_started")]), 20);
  });
  test("unknown web types score nothing", () => {
    assert.equal(behaviour([web("page_scroll")]), 0);
  });
  test("listing views are capped at 15", () => {
    assert.equal(behaviour([web("listing_view"), web("listing_view")]), 10);
    assert.equal(behaviour([web("listing_view"), web("listing_view"), web("listing_view")]), 15);
    assert.equal(behaviour(Array.from({ length: 6 }, () => web("listing_view"))), 15);
  });
  test("the cap applies to the weighted sum", () => {
    const old = Array.from({ length: 4 }, () => web("listing_view", 20));
    assert.equal(behaviour(old), 10);
    assert.equal(behaviour([...old, web("listing_view"), web("listing_view")]), 15);
  });
  test("the cap does not limit other web points", () => {
    const views = Array.from({ length: 5 }, () => web("listing_view"));
    assert.equal(behaviour([...views, web("room_saved"), web("enquiry_started")]), 45);
  });
});

describe("message points", () => {
  test("asked about housing", () => {
    assert.equal(behaviour([msg({ asked_housing: true })]), 15);
  });
  test("move-in bands", () => {
    assert.equal(behaviour([msg({ move_in_days: 0 })]), 35);
    assert.equal(behaviour([msg({ move_in_days: 60 })]), 20);
    assert.equal(behaviour([msg({ move_in_days: 61 })]), 10);
    assert.equal(behaviour([msg({ move_in_days: 120 })]), 10);
    assert.equal(behaviour([msg({ move_in_days: 121 })]), 0);
    assert.equal(behaviour([msg({ move_in_days: null })]), 0);
  });
  test("university, city and budget all present", () => {
    const full = { university: "UCL", city: "London", budget_gbp: 1000 };
    assert.equal(behaviour([msg(full)]), 10);
    assert.equal(behaviour([msg({ ...full, budget_gbp: null })]), 0);
    assert.equal(behaviour([msg({ ...full, city: null })]), 0);
    assert.equal(behaviour([msg({ ...full, university: null })]), 0);
  });
  test("parent involved", () => {
    const r = score("offer", [msg({ parent: true })]);
    assert.equal(r.score, 25);
    assert.ok(r.flags.includes("parent involved"));
  });
  test("objection costs 5 and raises a flag", () => {
    const price = score("offer", [msg({ asked_housing: true, objection: "price too high" })]);
    assert.equal(price.score, 15 + 15 - 5);
    assert.ok(price.flags.includes("price objection"));
    const other = score("offer", [msg({ asked_housing: true, objection: "wants to see the room first" })]);
    assert.ok(other.flags.includes("objection"));
    assert.ok(!other.flags.includes("price objection"));
  });
  test("booked elsewhere and not interested cost 40", () => {
    const base = [web("enquiry_started"), web("room_saved"), web("price_view"), web("listing_view"), web("listing_view"), web("listing_view")];
    assert.equal(score("offer", base).score, 70);
    assert.equal(score("offer", [...base, msg({ status: "booked_elsewhere" })]).rawTotal, 30);
    assert.equal(score("offer", [...base, msg({ status: "not_interested" })]).rawTotal, 30);
  });
  test("call notes score the same as WhatsApp messages", () => {
    const fields = { asked_housing: true, move_in_days: 40, parent: true };
    assert.equal(behaviour([msg(fields, 0, "call")]), behaviour([msg(fields, 0, "whatsapp")]));
  });
  test("a signal repeated in two messages counts once", () => {
    assert.equal(behaviour([msg({ asked_housing: true }), msg({ asked_housing: true })]), 15);
  });
});

describe("CRM points and stage multipliers", () => {
  const fifty = [web("enquiry_started"), web("room_saved"), web("price_view"), web("room_saved")];
  const cases = {
    new: [0, 0.6], applied: [5, 0.6], offer: [15, 1.0], deposit_paid: [30, 1.0], visa_granted: [35, 1.2],
  };
  for (const [stage, [points, multiplier]] of Object.entries(cases)) {
    test(`${stage}: ${points} points, ×${multiplier}`, () => {
      const r = score(stage, fifty);
      assert.equal(r.score, Math.round(50 * multiplier + points));
      assert.equal(r.multiplier, multiplier);
      assert.equal(r.stage, stage);
    });
  }
  test("CRM points are not multiplied or decayed", () => {
    assert.equal(score("visa_granted", [touch()]).score, 35);
  });
  test("a missing stage is treated as new", () => {
    assert.equal(score(null, fifty).score, 30);
  });
});

describe("gone quiet", () => {
  test("newest event 21 days old costs 10 and raises a flag", () => {
    const r = score("deposit_paid", [web("price_view", 21)]);
    assert.equal(r.score, 30 + 5 - 10);
    assert.ok(r.flags.includes("gone quiet"));
  });
  test("newest event under 21 days old is not quiet", () => {
    const r = score("deposit_paid", [web("price_view", 20.9)]);
    assert.equal(r.score, 35);
    assert.ok(!r.flags.includes("gone quiet"));
  });
  test("judged on the newest event of any source", () => {
    const r = score("deposit_paid", [web("price_view", 40), touch(2)]);
    assert.ok(!r.flags.includes("gone quiet"));
  });
});

describe("clamp", () => {
  test("never above 100", () => {
    const hot = [web("enquiry_started"), web("room_saved"), web("price_view"), msg({ asked_housing: true, move_in_days: 10, parent: true })];
    assert.equal(score("visa_granted", hot).score, 100);
  });
  test("never below 0", () => {
    assert.equal(score("new", [msg({ status: "not_interested" })]).score, 0);
  });
});

describe("buckets", () => {
  test("70 is High", () => {
    const r = score("offer", [web("enquiry_started"), web("room_saved"), web("price_view"), web("listing_view"), web("listing_view"), web("listing_view")]);
    assert.deepEqual([r.score, r.bucket], [70, "High"]);
  });
  test("65 is Medium", () => {
    const r = score("offer", [web("enquiry_started"), web("room_saved"), web("price_view"), web("listing_view"), web("listing_view")]);
    assert.deepEqual([r.score, r.bucket], [65, "Medium"]);
  });
  test("40 is Medium", () => {
    const r = score("offer", [web("room_saved"), web("price_view"), web("listing_view")]);
    assert.deepEqual([r.score, r.bucket], [40, "Medium"]);
  });
  test("35 is Potential", () => {
    const r = score("offer", [web("enquiry_started")]);
    assert.deepEqual([r.score, r.bucket], [35, "Potential"]);
  });
  test("15 is Potential", () => {
    const r = score("new", [web("room_saved"), web("price_view"), web("listing_view")]);
    assert.deepEqual([r.score, r.bucket], [15, "Potential"]);
  });
  test("12 is Low", () => {
    const r = score("new", [web("enquiry_started")]);
    assert.deepEqual([r.score, r.bucket], [12, "Low"]);
  });
});

describe("visa / deposit override", () => {
  const ask = daysAgo => msg({ asked_housing: true }, daysAgo);
  test("visa granted and asked about housing within 30 days is High", () => {
    const r = score("visa_granted", [ask(30), touch()]);
    assert.ok(r.score < RULES.buckets.High);
    assert.equal(r.bucket, "High");
  });
  test("deposit paid and asked about housing within 30 days is High", () => {
    const r = score("deposit_paid", [ask(5)]);
    assert.ok(r.score < RULES.buckets.High);
    assert.equal(r.bucket, "High");
  });
  test("a housing question older than 30 days does not trigger it", () => {
    assert.notEqual(score("visa_granted", [ask(31), touch()]).bucket, "High");
  });
  test("it does not apply at the offer stage", () => {
    assert.notEqual(score("offer", [ask(5)]).bucket, "High");
  });
  test("a booked-elsewhere message beats the override", () => {
    assert.equal(score("visa_granted", [ask(5), msg({ status: "booked_elsewhere" }, 1)]).bucket, "Low");
  });
});

describe("the three Low cases", () => {
  const strong = [web("enquiry_started"), web("room_saved"), web("price_view"), msg({ asked_housing: true, move_in_days: 20 })];
  test("booked elsewhere is Low whatever the score", () => {
    const r = score("visa_granted", [...strong, msg({ status: "booked_elsewhere" })]);
    assert.ok(r.rawTotal >= RULES.buckets.High);
    assert.equal(r.score, 0);
    assert.equal(r.bucket, "Low");
    assert.ok(r.flags.includes("stopped / booked elsewhere"));
    assert.equal(r.nextAction.title, "Close the lead, no further outreach");
    assert.equal(r.nextAction.suggestedMessage, null);
  });
  test("not interested is Low", () => {
    const r = score("applied", [...strong, msg({ status: "not_interested" })]);
    assert.equal(r.bucket, "Low");
    assert.ok(r.flags.includes("stopped / booked elsewhere"));
  });
  test("a stale lead is Low", () => {
    const r = score("offer", [web("listing_view", 45), msg({ asked_housing: true, move_in_days: 60 }, 40)]);
    assert.equal(r.score, 5);
    assert.equal(r.bucket, "Low");
    assert.ok(r.flags.includes("gone quiet"));
  });
});

describe("next best action", () => {
  test("High: call within 15 minutes, congratulates on the stage", () => {
    const r = score("visa_granted", [msg({ asked_housing: true })]);
    assert.equal(r.nextAction.title, "Call within 15 minutes");
    assert.equal(r.nextAction.suggestedMessage,
      "Hi Karan, congratulations on your visa! I have rooms near University of Westminster available for Jan 2027. Can I call you in the next 15 minutes?");
    assert.match(score("deposit_paid", [msg({ asked_housing: true })]).nextAction.suggestedMessage, /congratulations on your deposit!/);
  });
  test("Medium: send shortlist", () => {
    const r = score("offer", [web("room_saved"), web("price_view"), web("listing_view")]);
    assert.equal(r.nextAction.title, "Send shortlist within 48 hours");
    assert.equal(r.nextAction.suggestedMessage,
      "Hi Karan, here are three options near University of Westminster within your budget. The ones on your list go quickly. Want me to hold one?");
  });
  test("Potential: nurture weekly", () => {
    const r = score("offer", [web("enquiry_started")]);
    assert.equal(r.nextAction.title, "Nurture and check weekly");
    assert.equal(r.nextAction.suggestedMessage,
      "Hi Karan, here is a short guide to student housing in London and the key dates to know.");
  });
  test("Low and quiet at the offer stage: one last re-engagement", () => {
    const r = score("offer", [web("listing_view", 40)]);
    assert.equal(r.bucket, "Low");
    assert.equal(r.nextAction.title, "One last re-engagement");
    assert.equal(r.nextAction.suggestedMessage,
      "Hi Karan, your Jan 2027 start is close. Still looking for a room? I can send live options today.");
  });
  test("Low at the new stage: stop active selling", () => {
    const newLow = score("new", [web("listing_view", 40)]);
    assert.equal(newLow.bucket, "Low");
    assert.equal(newLow.nextAction.title, "Stop active selling");
    assert.equal(newLow.nextAction.suggestedMessage,
      "Hi Karan, a short monthly note: rooms near University of Westminster for Jan 2027 are still open if your plans change. No need to reply.");
  });
  test("falls back to 'there' without a name", () => {
    const r = scoreLead(lead("offer", { name: null }), [web("enquiry_started")], NOW);
    assert.match(r.nextAction.suggestedMessage, /^Hi there,/);
  });
});

describe("output shape and reasons", () => {
  test("returns every field from section 7", () => {
    const r = score("offer", [web("price_view", 3)]);
    for (const key of ["score", "bucket", "stage", "reasons", "flags", "lastActivityAt", "nextAction"]) {
      assert.ok(key in r, key);
    }
    assert.equal(r.lastActivityAt, at(3));
    assert.deepEqual(Object.keys(r.nextAction).sort(), ["detail", "suggestedMessage", "title"]);
  });
  test("lists every contribution in plain English, largest first", () => {
    const r = score("visa_granted", [web("listing_view"), msg({ asked_housing: true, move_in_days: 30, parent: true, objection: "price too high" })]);
    assert.deepEqual(r.reasons.map(x => [x.label, x.points, x.source]), [
      ["Visa granted", 35, "crm"],
      ["Moving in within 30 days", 25, "whatsapp"],
      ["Asked about price or availability", 15, "whatsapp"],
      ["Parent is involved", 10, "whatsapp"],
      ["Viewed listings", 5, "web"],
      ["Raised an objection: price too high", -5, "whatsapp"],
    ]);
  });
  test("a large penalty ranks above small gains", () => {
    const r = score("offer", [web("listing_view"), msg({ status: "booked_elsewhere" })]);
    assert.equal(r.reasons[0].label, "Said they booked elsewhere");
  });
  test("a lead with no events", () => {
    const r = score("new", []);
    assert.deepEqual([r.score, r.bucket, r.lastActivityAt, r.flags], [0, "Low", null, []]);
  });
});

describe("breakdown", () => {
  const sum = r => r.breakdown.reduce((t, l) => t + l.points, 0);

  test("lines add up to the raw total and the score is the clamped total", () => {
    const cases = [
      score("visa_granted", [web("enquiry_started"), web("room_saved"), msg({ asked_housing: true, move_in_days: 10, parent: true })]),
      score("new", [web("listing_view"), web("price_view"), web("listing_view", 20)]),
      score("offer", [web("listing_view", 40), msg({ objection: "price too high" }, 25)]),
      score("applied", [msg({ status: "not_interested" })]),
    ];
    for (const r of cases) {
      assert.ok(Math.abs(sum(r) - r.rawTotal) < 0.2, `${sum(r)} vs ${r.rawTotal}`);
      assert.equal(r.score, Math.min(100, Math.max(0, Math.round(r.rawTotal))));
    }
  });
  test("shows the stage multiplier as its own line", () => {
    const r = score("visa_granted", [web("enquiry_started")]);
    const line = r.breakdown.find(l => l.key === "multiplier");
    assert.deepEqual([line.label, line.points, line.kind], ["Stage multiplier ×1.2", 4, "multiplier"]);
    const low = score("new", [web("enquiry_started")]);
    assert.equal(low.breakdown.find(l => l.key === "multiplier").points, -8);
    assert.equal(score("offer", [web("enquiry_started")]).breakdown.find(l => l.key === "multiplier"), undefined);
  });
  test("orders behaviour, then multiplier, then stage points, then penalties", () => {
    const r = score("visa_granted", [web("price_view", 25), web("listing_view", 25)]);
    assert.deepEqual(r.breakdown.map(l => l.kind), ["behaviour", "behaviour", "multiplier", "crm", "penalty"]);
    assert.equal(r.breakdown.at(-1).points, -10);
  });
  test("keys are unique and stable across repeated events", () => {
    const one = score("offer", [touch(), web("room_saved")]);
    const two = score("offer", [touch(), web("room_saved"), web("room_saved")]);
    const key = l => l.key;
    assert.equal(new Set(two.breakdown.map(key)).size, two.breakdown.length);
    assert.deepEqual(one.breakdown.map(key), two.breakdown.map(key));
    assert.equal(two.breakdown[0].label, "Saved a room ×2");
  });
  test("does not change reasons, score or bucket", () => {
    const r = score("visa_granted", [web("listing_view"), msg({ asked_housing: true, move_in_days: 30, parent: true, objection: "price too high" })]);
    assert.equal(r.reasons.length, 6);
    assert.deepEqual([r.score, r.bucket], [Math.round(35 + 50 * 1.2), "High"]);
  });
});

describe("move-in tiers", () => {
  const moveInPoints = days => {
    const part = messageContributions({ move_in_days: days }).find(p => p.fields.includes("move_in_days"));
    return part ? part.points : null;
  };
  test("each tier gives its points and nothing after 120 days", () => {
    assert.deepEqual([7, 14, 30, 60, 120, 121].map(moveInPoints), [35, 30, 25, 20, 10, null]);
    assert.equal(moveInPoints(null), null);
  });
  test("the label names the tier", () => {
    assert.equal(messageContributions({ move_in_days: 9 })[0].label, "Moving in within 14 days");
  });
});

describe("urgent move-in override", () => {
  const urgent = { asked_housing: true, move_in_days: 7 };
  test("a new lead asking for a room within a week is High", () => {
    const r = score("new", [msg(urgent, 2 / 24)]);
    assert.ok(r.score < RULES.buckets.High);
    assert.equal(r.bucket, "High");
    assert.ok(r.flags.includes("urgent move-in"));
    assert.equal(r.nextAction.title, "Call within 15 minutes");
  });
  test("the same message 20 days ago is not High", () => {
    const r = score("new", [msg(urgent, 20)]);
    assert.notEqual(r.bucket, "High");
    assert.ok(!r.flags.includes("urgent move-in"));
  });
  test("a later booked-elsewhere message keeps the lead Low", () => {
    const r = score("new", [msg(urgent, 2 / 24), msg({ status: "booked_elsewhere" }, 1 / 24)]);
    assert.equal(r.bucket, "Low");
    assert.ok(r.flags.includes("stopped / booked elsewhere"));
  });
  test("it needs a housing question, and a move-in of 14 days or less", () => {
    assert.notEqual(score("new", [msg({ asked_housing: false, move_in_days: 7 }, 1)]).bucket, "High");
    assert.notEqual(score("new", [msg({ asked_housing: true, move_in_days: 16 }, 1)]).bucket, "High");
    assert.equal(score("new", [msg({ asked_housing: true, move_in_days: 14 }, 7)]).bucket, "High");
    assert.notEqual(score("new", [msg({ asked_housing: true, move_in_days: 14 }, 7.5)]).bucket, "High");
  });
  test("the score itself is unchanged and the breakdown still adds up", () => {
    const r = score("new", [msg(urgent, 2 / 24)]);
    assert.equal(r.score, Math.round((15 + 35) * 0.6));
    assert.ok(Math.abs(r.breakdown.reduce((t, l) => t + l.points, 0) - r.rawTotal) < 0.2);
  });
});

describe("stopped leads", () => {
  test("many enquiries plus a booked-elsewhere message score 0 and stay Low", () => {
    const enquiries = Array.from({ length: 6 }, () => web("enquiry_started"));
    const r = score("visa_granted", [...enquiries, msg({ asked_housing: true, move_in_days: 7 }, 1), msg({ status: "booked_elsewhere" })]);
    assert.ok(r.rawTotal >= RULES.buckets.High);
    assert.equal(r.score, 0);
    assert.equal(r.bucket, "Low");
    const override = r.breakdown.find(l => l.kind === "override");
    assert.deepEqual([override.label, override.points], ["Booked elsewhere or not interested, score set to 0", 0]);
    assert.ok(Math.abs(r.breakdown.reduce((t, l) => t + l.points, 0) - r.rawTotal) < 0.2);
  });
});

describe("message signals count once", () => {
  const message = { asked_housing: true, move_in_days: 20, university: "UCL", city: "London", budget_gbp: 900, parent: true, objection: "price too high" };
  test("the same message sent twice scores the same as once", () => {
    const once = score("new", [msg(message, 1)]);
    const twice = score("new", [msg(message, 1), msg(message, 0.9)]);
    assert.deepEqual([twice.score, twice.rawTotal], [once.score, once.rawTotal]);
    assert.ok(twice.reasons.every(r => !r.label.includes("×")));
  });
  test("the newest move-in statement wins", () => {
    const r = score("offer", [touch(), msg({ move_in_days: 5 }, 3), msg({ move_in_days: 100 }, 1)]);
    assert.ok(r.breakdown.some(l => l.label === "Moving in within 120 days"));
    assert.ok(!r.breakdown.some(l => l.label === "Moving in within 7 days"));
  });
  test("university, city and budget from three messages give the bonus once", () => {
    const r = score("offer", [touch(), msg({ university: "UCL" }, 3), msg({ city: "London" }, 2), msg({ budget_gbp: 900 }, 1)]);
    const bonus = r.breakdown.filter(l => l.label === "Shared university, city and budget");
    assert.equal(bonus.length, 1);
    assert.equal(bonus[0].points, 10);
    assert.equal(r.score, 25);
  });
});

describe("web caps", () => {
  test("six enquiries stay within the cap of 40", () => {
    const six = Array.from({ length: 6 }, () => web("enquiry_started"));
    assert.equal(behaviour(six), RULES.webCaps.enquiry_started);
    assert.equal(behaviour(Array.from({ length: 3 }, () => web("room_saved"))), RULES.webCaps.room_saved);
    assert.equal(behaviour(Array.from({ length: 3 }, () => web("price_view"))), RULES.webCaps.price_view);
  });
  test("the cap applies to the weighted sum", () => {
    assert.equal(behaviour(Array.from({ length: 3 }, () => web("enquiry_started", 20))), 30);
  });
});

describe("stopped and reopened", () => {
  test("a later hello does not reopen a booked-elsewhere lead", () => {
    const r = score("offer", [msg({ status: "booked_elsewhere" }, 3), msg({}, 1)]);
    assert.equal(r.bucket, "Low");
    assert.ok(r.flags.includes("stopped / booked elsewhere"));
  });
  test("a later housing question reopens the lead", () => {
    const r = score("offer", [msg({ status: "booked_elsewhere" }, 3), msg({ asked_housing: true }, 1)]);
    assert.ok(!r.flags.includes("stopped / booked elsewhere"));
    assert.ok(r.flags.includes("reopened"));
    assert.ok(!r.breakdown.some(l => l.kind === "override"));
    assert.notEqual(r.nextAction.title, "Close the lead, no further outreach");
  });
  test("a stopped lead scores 0 and is Low, with rawTotal unchanged", () => {
    const events = [web("enquiry_started"), web("room_saved"), msg({ asked_housing: true }, 2), msg({ status: "not_interested" }, 1)];
    const r = score("offer", events);
    assert.deepEqual([r.score, r.bucket], [0, "Low"]);
    assert.equal(r.rawTotal, 15 + 20 + 10 + 15 - 40);
  });
});

describe("latest decisive message wins", () => {
  const firstAsk = msg({ asked_housing: true, move_in_days: 7, city: "London" }, 3);
  const booked = msg({ status: "booked_elsewhere" }, 2);
  const reopen = days => msg({ asked_housing: true, move_in_days: days }, 0);
  const sum = r => Math.round(r.breakdown.reduce((total, l) => total + l.points, 0) * 10) / 10;

  test("stop then no further message: score 0, Low", () => {
    const r = score("new", [firstAsk, booked]);
    assert.deepEqual([r.score, r.bucket], [0, "Low"]);
    assert.ok(r.flags.includes("stopped / booked elsewhere"));
    assert.equal(r.nextAction.title, "Close the lead, no further outreach");
  });

  test("stop then housing ask with move-in 21 days: 24, Potential, reopened, no -40", () => {
    const r = score("new", [firstAsk, booked, reopen(21)]);
    assert.deepEqual([r.score, r.bucket], [24, "Potential"]);
    assert.ok(r.flags.includes("reopened"));
    assert.ok(!r.flags.includes("stopped / booked elsewhere"));
    assert.ok(!r.breakdown.some(l => l.points === RULES.message.stopped));
    const ignored = r.breakdown.find(l => l.label === "Said they booked elsewhere (reopened, ignored)");
    assert.equal(ignored.points, 0);
    assert.equal(r.rawTotal, 24);
    assert.equal(sum(r), r.rawTotal);
    assert.equal(r.nextAction.title, "Reply today and ask for their move-in date");
  });

  test("stop then housing ask with move-in 10 days: High via the urgent override", () => {
    const r = score("new", [firstAsk, booked, reopen(10)]);
    assert.equal(r.bucket, "High");
    assert.ok(r.flags.includes("urgent move-in"));
    assert.ok(r.flags.includes("reopened"));
    assert.equal(sum(r), r.rawTotal);
    assert.equal(r.nextAction.title, "Call within 15 minutes");
  });

  test("stop, reopen, then stop again: score 0, Low", () => {
    const r = score("new", [firstAsk, msg({ status: "booked_elsewhere" }, 2), msg({ asked_housing: true, move_in_days: 21 }, 1), msg({ status: "not_interested" }, 0)]);
    assert.deepEqual([r.score, r.bucket], [0, "Low"]);
    assert.ok(r.flags.includes("stopped / booked elsewhere"));
    assert.ok(!r.flags.includes("reopened"));
    assert.equal(sum(r), r.rawTotal);
  });

  test("a reopened lead that ends Low is never told to stop selling", () => {
    const r = score("new", [msg({ status: "booked_elsewhere" }, 26), msg({ asked_housing: true }, 25)]);
    assert.equal(r.bucket, "Low");
    assert.ok(r.flags.includes("reopened"));
    assert.notEqual(r.nextAction.title, "Stop active selling");
  });

  describe("identical timestamps are ordered by event id", () => {
    const same = (id, fields) => ({ ...msg(fields, 0), id });
    const t1 = { ...firstAsk, id: 1 };

    test("stop (id 2) then ask (id 3) in the same second: reopened, 24, Potential", () => {
      const events = [same(3, { asked_housing: true, move_in_days: 21 }), same(2, { status: "booked_elsewhere" }), t1];
      const r = score("new", events);
      assert.deepEqual([r.score, r.bucket], [24, "Potential"]);
      assert.ok(r.flags.includes("reopened"));
    });

    test("ask (id 3) then stop (id 4) in the same second: stopped, 0, Low", () => {
      const events = [same(4, { status: "booked_elsewhere" }), same(3, { asked_housing: true, move_in_days: 21 }), t1];
      const r = score("new", events);
      assert.deepEqual([r.score, r.bucket], [0, "Low"]);
      assert.ok(r.flags.includes("stopped / booked elsewhere"));
    });

    test("ask with move-in 10 days after a same-second stop: High via the override", () => {
      const r = score("new", [same(6, { asked_housing: true, move_in_days: 10 }), same(5, { status: "booked_elsewhere" })]);
      assert.equal(r.bucket, "High");
      assert.ok(r.flags.includes("reopened"));
    });

    test("stop, reopen, stop again, all in the same second: 0, Low", () => {
      const r = score("new", [same(9, { status: "not_interested" }), same(7, { status: "booked_elsewhere" }), same(8, { asked_housing: true, move_in_days: 21 })]);
      assert.deepEqual([r.score, r.bucket], [0, "Low"]);
    });
  });
});

describe("move-in counts down from the message date", () => {
  test("7 days said 5 days ago is the 7-day tier with 2 days left", () => {
    const r = score("offer", [touch(), msg({ move_in_days: 7 }, 5)]);
    assert.equal(r.score, 15 + 35);
    assert.ok(r.breakdown.some(l => l.label === "Moving in within 7 days"));
  });
  test("7 days said 12 days ago has 0 days left and is not an urgent override", () => {
    const r = score("new", [touch(), msg({ asked_housing: true, move_in_days: 7 }, 12)]);
    assert.ok(r.breakdown.some(l => l.label === "Moving in within 7 days"));
    assert.ok(!r.flags.includes("urgent move-in"));
    assert.notEqual(r.bucket, "High");
  });
  test("an older statement can fall into a nearer tier", () => {
    assert.ok(score("offer", [touch(), msg({ move_in_days: 40 }, 12)]).breakdown.some(l => l.label === "Moving in within 30 days"));
  });
});

describe("board order", () => {
  test("leads with equal scores always sort the same way", () => {
    const a = { lead: { name: "Asha", phone: "+911" }, result: { bucket: "Medium", score: 50, lastActivityAt: at(2) } };
    const b = { lead: { name: "Bela", phone: "+912" }, result: { bucket: "Medium", score: 50, lastActivityAt: at(1) } };
    const c = { lead: { name: "Cara", phone: "+913" }, result: { bucket: "Medium", score: 50, lastActivityAt: at(1) } };
    const d = { lead: { name: "Dev", phone: "+914" }, result: { bucket: "High", score: 10, lastActivityAt: at(9) } };
    const orders = [[a, b, c, d], [d, c, b, a], [c, a, d, b]].map(list => [...list].sort(compareLeads).map(i => i.lead.name).join());
    assert.deepEqual(orders, ["Dev,Bela,Cara,Asha", "Dev,Bela,Cara,Asha", "Dev,Bela,Cara,Asha"]);
  });
});

describe("source points", () => {
  const LANTERN = { id: "lantern-advisors", name: "Lantern Study Advisors", type: "counsellor" };
  const from = (lead_source, events, extra = {}) => scoreLead(lead("new", { lead_source, ...extra }), events, NOW, [LANTERN]);
  const line = r => r.breakdown.find(l => l.kind === "source");
  const room = msg({ asked_housing: true });

  test("a new lead that asked about a room", () => {
    const expected = {
      counsellor: [49, "Medium"], platform: [44, "Medium"], referral: [34, "Potential"], ambassador: [24, "Potential"],
      direct: [19, "Potential"], search: [19, "Potential"], paid: [14, "Potential"], unknown: [9, "Potential"],
    };
    for (const [source, result] of Object.entries(expected)) {
      const r = from(source, [room]);
      assert.deepEqual([r.score, r.bucket], result, source);
    }
  });
  test("a counsellor lead with move-in in 3 weeks, university, city and budget is High", () => {
    const r = from("counsellor", [msg({ asked_housing: true, move_in_days: 21, university: "UCL", city: "London", budget_gbp: 900 })]);
    assert.deepEqual([r.score, r.bucket], [70, "High"]);
  });
  test("a counsellor lead who booked elsewhere scores 0", () => {
    const r = from("counsellor", [msg({ asked_housing: true }, 1), msg({ status: "booked_elsewhere" })]);
    assert.deepEqual([r.score, r.bucket], [0, "Low"]);
  });
  test("one line after the multiplier, named by partner, and the lines add up", () => {
    const r = from("counsellor", [room], { partner_id: LANTERN.id });
    assert.deepEqual(r.breakdown.map(l => l.kind), ["behaviour", "multiplier", "source"]);
    assert.deepEqual([line(r).label, line(r).points], ["Sent by Lantern Study Advisors", 40]);
    assert.equal(r.breakdown.reduce((t, l) => t + l.points, 0), r.score);
    assert.equal(line(from("direct", [room])).label, "Came from the website");
    assert.equal(line(from("counsellor", [room])).label, "Sent by a counsellor");
    assert.equal(line(from("unknown", [room])), undefined);
  });
  test("the score stays at 100 at most", () => {
    const r = scoreLead(lead("visa_granted", { lead_source: "counsellor" }), [web("enquiry_started"), web("enquiry_started"), room], NOW);
    assert.ok(r.rawTotal > 100);
    assert.equal(r.score, 100);
  });
  test("points fade with the student's last activity, or the created date without any", () => {
    const points = (events, created) => line(from("counsellor", events, { created_at: at(created) }))?.points ?? 0;
    assert.deepEqual([14, 15, 30, 31].map(days => points([web("listing_view", days)], 0)), [40, 20, 20, 0]);
    assert.deepEqual([14, 15, 30, 31].map(days => points([], days)), [40, 20, 20, 0]);
    assert.equal(points([web("listing_view", 40), touch(0)], 0), 0, "a stage change by staff is not student activity");
  });
  test("a Medium lead from a counsellor or platform gets a call today", () => {
    assert.equal(from("counsellor", [room]).nextAction.title, "Call today");
    assert.equal(from("platform", [room]).nextAction.title, "Call today");
    const website = from("direct", [room, web("enquiry_started"), web("room_saved"), web("room_saved")]);
    assert.deepEqual([website.bucket, website.nextAction.title], ["Medium", "Reply today and ask for their move-in date"]);
  });
});

describe("fresh enquiries", () => {
  const hours = n => n / 24;
  const REPLY = "Reply today and ask for their move-in date";
  test("a housing question in the last 48 hours is at least Potential, with the same score", () => {
    const r = score("new", [msg({ asked_housing: true }, hours(48))]);
    assert.deepEqual([r.score, r.bucket, r.nextAction.title], [9, "Potential", REPLY]);
    assert.ok(r.flags.includes("new enquiry"));
  });
  test("after 48 hours the normal rules apply again", () => {
    const r = score("new", [msg({ asked_housing: true }, hours(48.1))]);
    assert.deepEqual([r.score, r.bucket, r.nextAction.title], [9, "Low", "Stop active selling"]);
    assert.ok(!r.flags.includes("new enquiry"));
  });
  test("a student who stopped is not a fresh enquiry", () => {
    const r = score("new", [msg({ asked_housing: true }, hours(5)), msg({ status: "not_interested" }, hours(1))]);
    assert.equal(r.bucket, "Low");
    assert.ok(!r.flags.includes("new enquiry"));
  });
  test("a message that does not ask about housing is not a fresh enquiry", () => {
    assert.equal(score("new", [msg({ city: "London" }, hours(1))]).bucket, "Low");
  });
  test("a High lead gets the tag and is still called within 15 minutes", () => {
    const high = score("new", [msg({ asked_housing: true, move_in_days: 7 })]);
    assert.ok(high.flags.includes("new enquiry"));
    assert.equal(high.nextAction.title, "Call within 15 minutes");
  });
});
