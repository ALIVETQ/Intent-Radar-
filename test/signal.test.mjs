import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { extractFields, readBudget, validateNewLead, nextOwner, FIELD_KEYS } from "../js/signal.js";

const NOW = new Date("2026-12-06T12:00:00Z");
const read = (text, universities = []) => extractFields(text, { now: NOW, universities });

const SAMPLE_A = "Hi, I got my offer from King's College London for September. Do you have any rooms under £200 a week near campus? My dad is asking about the deposit.";
const SAMPLE_B = "Is the room still available? I need to move in within 3 weeks, my visa just got approved.";
const SAMPLE_C = "Thanks but I've already booked a place elsewhere.";

describe("the three Try samples", () => {
  test("a) offer from King's, weekly budget, dad asking", () => {
    const f = read(SAMPLE_A);
    assert.equal(f.asked_housing, true);
    assert.equal(f.parent, true);
    assert.equal(f.university, "King's College London");
    assert.equal(f.city, "London");
    assert.equal(f.budget_gbp, 865);
    assert.equal(f.intake, "Sep 2027");
    assert.equal(f.status, "active");
  });
  test("b) room available, moving within 3 weeks, visa approved", () => {
    const f = read(SAMPLE_B);
    assert.equal(f.asked_housing, true);
    assert.equal(f.move_in_days, 21);
    assert.equal(f.visa_status, "granted");
  });
  test("c) already booked elsewhere", () => {
    const f = read(SAMPLE_C);
    assert.equal(f.status, "booked_elsewhere");
    assert.equal(f.asked_housing, false);
  });
});

describe("shape", () => {
  test("always returns all eleven keys with schema types", () => {
    for (const text of ["", "hello", SAMPLE_A, SAMPLE_B, SAMPLE_C]) {
      const f = read(text);
      assert.deepEqual(Object.keys(f).sort(), [...FIELD_KEYS].sort());
      assert.equal(typeof f.asked_housing, "boolean");
      assert.equal(typeof f.parent, "boolean");
      assert.ok(["active", "booked_elsewhere", "not_interested"].includes(f.status));
      for (const key of ["move_in_days", "budget_gbp"]) assert.ok(f[key] === null || Number.isInteger(f[key]), key);
      for (const key of ["university", "city", "objection", "intake", "visa_status", "stage_claim"]) assert.ok(f[key] === null || typeof f[key] === "string", key);
    }
  });
  test("an empty message gives the defaults", () => {
    assert.deepEqual(read(""), {
      asked_housing: false, move_in_days: null, university: null, city: null, budget_gbp: null,
      parent: false, objection: null, status: "active", intake: null, visa_status: null, stage_claim: null,
    });
  });
});

describe("move-in", () => {
  test("within N days, weeks and months", () => {
    assert.equal(read("need it within 10 days").move_in_days, 10);
    assert.equal(read("moving in 2 weeks").move_in_days, 14);
    assert.equal(read("within two months").move_in_days, 60);
  });
  test("asap and immediately mean 7 days", () => {
    assert.equal(read("need a flat asap").move_in_days, 7);
    assert.equal(read("I need to move immediately").move_in_days, 7);
  });
  test("next month and this month count to the month boundary", () => {
    assert.equal(read("moving next month").move_in_days, 26);
    assert.equal(read("need it this month").move_in_days, 25);
  });
  test("by a month counts to the 1st of it", () => {
    assert.equal(read("I need a room by January").move_in_days, 26);
    assert.equal(read("need a room before 8 Jan").move_in_days, 33);
  });
});

describe("budget", () => {
  test("weekly amounts become monthly, rounded to 5", () => {
    assert.equal(readBudget("£150 pw"), 650);
    assert.equal(readBudget("£200 per week"), 865);
  });
  test("monthly and plain budgets stay as they are", () => {
    assert.equal(readBudget("£1,200 per month"), 1200);
    assert.equal(readBudget("budget around 800"), 800);
    assert.equal(readBudget("no money talk"), null);
  });
});

describe("people, objections and status", () => {
  test("a parent writing", () => {
    assert.equal(read("My mum wants to know about rent").parent, true);
    assert.equal(read("I am asking for myself").parent, false);
  });
  test("objections", () => {
    assert.equal(read("That is too expensive for us").objection, "price too high");
    assert.equal(read("Anything cheaper?").objection, "price too high");
    assert.equal(read("The flat is too far from campus").objection, "too far");
    assert.equal(read("Looks great").objection, null);
  });
  test("not interested", () => {
    assert.equal(read("I don't need a room any more, thanks").status, "not_interested");
    assert.equal(read("I'm no longer looking").status, "not_interested");
    assert.equal(read("Please stop messaging me").status, "not_interested");
    assert.equal(read("I found a room already").status, "booked_elsewhere");
  });
});

describe("university, city, intake and visa", () => {
  test("aliases map to the full name and its city", () => {
    const ucl = read("Any rooms near UCL?");
    assert.deepEqual([ucl.university, ucl.city], ["UCL", "London"]);
    const man = read("Starting at the University of Manchester");
    assert.deepEqual([man.university, man.city], ["University of Manchester", "Manchester"]);
  });
  test("universities from the leads data are recognised", () => {
    assert.equal(read("I study at university of westminster", ["University of Westminster"]).university, "University of Westminster");
  });
  test("a city on its own", () => {
    const f = read("Looking for a flat in Leeds");
    assert.deepEqual([f.university, f.city], [null, "Leeds"]);
  });
  test("intake uses the next upcoming year, and May needs context", () => {
    assert.equal(read("Jan se room chahiye, budget 800").intake, "Jan 2027");
    assert.equal(read("starting in May").intake, "May 2027");
    assert.equal(read("May I ask about rent?").intake, null);
    assert.equal(read("joining for September 2028").intake, "Sep 2028");
  });
  test("visa applied and granted", () => {
    assert.equal(read("I have applied for my visa").visa_status, "applied");
    assert.equal(read("Got my visa today").visa_status, "granted");
    assert.equal(read("Visa came!").visa_status, "granted");
    assert.equal(read("What about the visa?").visa_status, null);
  });
});

describe("new lead helpers", () => {
  test("validates name and E.164 phone", () => {
    assert.deepEqual(validateNewLead("Asha Verma", "+919812345678"), {});
    const bad = validateNewLead(" ", "98123");
    assert.ok(bad.name && bad.phone);
  });
  test("owners are assigned round-robin", () => {
    const leads = [{ owner: "Riya" }, { owner: "Kabir" }, { owner: "Riya" }];
    assert.equal(nextOwner(leads), "Riya");
    assert.equal(nextOwner([...leads, { owner: "Kabir" }]), "Kabir");
    assert.equal(nextOwner([]), null);
  });
});

describe("tighter wording", () => {
  test("a visa letter is not a lost lead", () => {
    assert.equal(read("I no longer need a visa letter").status, "active");
    assert.equal(read("Can I cancel the viewing and book another?").status, "active");
  });
  test("next week, tomorrow, a couple of weeks and end of the month", () => {
    assert.equal(read("need a room next week").move_in_days, 7);
    assert.equal(read("moving this week").move_in_days, 7);
    assert.equal(read("arriving tomorrow").move_in_days, 1);
    assert.equal(read("in a couple of weeks").move_in_days, 14);
    assert.equal(read("by the end of the month").move_in_days, 25);
  });
  test("stay alone is not a housing question, a place to stay is", () => {
    assert.equal(read("I will stay in touch").asked_housing, false);
    assert.equal(read("Looking for somewhere to stay").asked_housing, true);
    assert.equal(read("need a place to stay near UCL").asked_housing, true);
  });
});
