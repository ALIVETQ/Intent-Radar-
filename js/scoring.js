export const RULES = {
  recency: [
    { maxDays: 14, weight: 1.0 },
    { maxDays: 30, weight: 0.5 },
  ],
  web: {
    listing_view: 5,
    room_saved: 10,
    price_view: 10,
    enquiry_started: 20,
  },
  listingViewCap: 15,
  message: {
    askedHousing: 15,
    // The first tier whose maxDays covers move_in_days applies; nothing after 120 days.
    moveInTiers: [
      { maxDays: 7, points: 35 },
      { maxDays: 14, points: 30 },
      { maxDays: 30, points: 25 },
      { maxDays: 60, points: 20 },
      { maxDays: 120, points: 10 },
    ],
    profileComplete: 10,
    parent: 10,
    objection: -5,
    stopped: -40,
  },
  stages: {
    new:          { points: 0,  multiplier: 0.6 },
    applied:      { points: 5,  multiplier: 0.6 },
    offer:        { points: 15, multiplier: 1.0 },
    deposit_paid: { points: 30, multiplier: 1.0 },
    visa_granted: { points: 35, multiplier: 1.2 },
  },
  goneQuietDays: 21,
  goneQuietPenalty: -10,
  overrideWindowDays: 30,
  urgentMoveInDays: 14,
  urgentWindowDays: 7,
  buckets: { High: 70, Medium: 40, Potential: 15 },
};

const DAY_MS = 86_400_000;
const STOPPED = ["booked_elsewhere", "not_interested"];
const MESSAGE_SOURCES = ["whatsapp", "call"];

const WEB_LABELS = {
  listing_view: "Viewed listings",
  room_saved: "Saved a room",
  price_view: "Viewed prices",
  enquiry_started: "Started an enquiry",
};

const STAGE_LABELS = {
  applied: "Applied to university",
  offer: "Has an offer",
  deposit_paid: "Deposit paid",
  visa_granted: "Visa granted",
};

const CONGRATS = {
  applied: "your application",
  offer: "your offer",
  deposit_paid: "your deposit",
  visa_granted: "your visa",
};

const ageInDays = (event, now) => (now - new Date(event.created_at)) / DAY_MS;

function recencyWeight(days) {
  const band = RULES.recency.find(r => days <= r.maxDays);
  return band ? band.weight : 0;
}

const round1 = n => Math.round(n * 10) / 10;

// Each contribution names the extracted fields behind it, so the signal panel can show which ones moved the score.
export function messageContributions(fields) {
  const m = RULES.message;
  const out = [];
  const push = (label, points, keys) => out.push({ label, points, fields: keys });
  if (fields.asked_housing === true) push("Asked about price or availability", m.askedHousing, ["asked_housing"]);
  const days = fields.move_in_days;
  const tier = days == null ? null : m.moveInTiers.find(t => days <= t.maxDays);
  if (tier) push(`Moving in within ${tier.maxDays} days`, tier.points, ["move_in_days"]);
  if (fields.university && fields.city && fields.budget_gbp != null) push("Shared university, city and budget", m.profileComplete, ["university", "city", "budget_gbp"]);
  if (fields.parent === true) push("Parent is involved", m.parent, ["parent"]);
  if (fields.objection != null) push(`Raised an objection: ${fields.objection}`, m.objection, ["objection"]);
  if (fields.status === "booked_elsewhere") push("Said they booked elsewhere", m.stopped, ["status"]);
  if (fields.status === "not_interested") push("Said they are not interested", m.stopped, ["status"]);
  return out;
}

function firstName(lead) {
  return (lead.name || "").trim().split(/\s+/)[0] || "there";
}

function nextBestAction(lead, bucket, flags) {
  const first = firstName(lead);
  const university = lead.university || "your university";
  const stage = lead.crm_stage;

  if (flags.includes("stopped / booked elsewhere")) {
    return {
      title: "Close the lead, no further outreach",
      detail: "They said they booked elsewhere or are not interested.",
      suggestedMessage: null,
    };
  }
  if (bucket === "High") {
    const opener = CONGRATS[stage] ? `Hi ${first}, congratulations on ${CONGRATS[stage]}!` : `Hi ${first},`;
    const intake = lead.intake ? `for ${lead.intake}` : "for your move-in";
    return {
      title: "Call within 2 hours",
      detail: "Strong, recent buying signals. Call before they book somewhere else.",
      suggestedMessage: `${opener} I have rooms near ${university} available ${intake}. Can I call you in the next hour?`,
    };
  }
  if (bucket === "Medium") {
    return {
      title: "Send shortlist within 48 hours",
      detail: "Interested but not committed. Send three options that fit their budget.",
      suggestedMessage: `Hi ${first}, here are three options near ${university} within your budget. The ones on your list go quickly. Want me to hold one?`,
    };
  }
  if (bucket === "Potential") {
    return {
      title: "Nurture and check weekly",
      detail: "Early interest. Keep in touch with useful information each week.",
      suggestedMessage: `Hi ${first}, here is a short guide to student housing in London and the key dates to know.`,
    };
  }
  if ((stage === "offer" || stage === "deposit_paid") && flags.includes("gone quiet")) {
    const start = lead.intake ? `your ${lead.intake} start` : "your start date";
    return {
      title: "One last re-engagement",
      detail: `Reached ${STAGE_LABELS[stage].toLowerCase()} but no activity for ${RULES.goneQuietDays} days or more.`,
      suggestedMessage: `Hi ${first}, ${start} is close. Still looking for a room? I can send live options today.`,
    };
  }
  const intake = lead.intake ? ` for ${lead.intake}` : "";
  return {
    title: "Stop active selling",
    detail: "Low intent. Monthly update only.",
    suggestedMessage: `Hi ${first}, a short monthly note: rooms near ${university}${intake} are still open if your plans change. No need to reply.`,
  };
}

export function scoreLead(lead, events, now = new Date()) {
  const nowMs = new Date(now).getTime();
  const stage = RULES.stages[lead.crm_stage] ? lead.crm_stage : "new";
  const { points: crmPoints, multiplier } = RULES.stages[stage];

  const totals = new Map();
  const add = (label, source, points) => {
    if (points === 0) return;
    const key = `${source}|${label}`;
    const entry = totals.get(key) || { label, source, points: 0, count: 0 };
    entry.points += points;
    entry.count += 1;
    totals.set(key, entry);
  };

  let listingViewSum = 0;
  let otherBehaviour = 0;
  let parent = false;
  let objection = null;
  let stopped = false;
  let recentHousingAsk = false;
  let urgentMoveIn = false;
  let newest = null;

  for (const event of events) {
    const days = ageInDays(event, nowMs);
    const weight = recencyWeight(days);
    if (!newest || new Date(event.created_at) > new Date(newest)) newest = event.created_at;

    if (event.source === "web" && event.type in RULES.web) {
      const points = RULES.web[event.type] * weight;
      if (event.type === "listing_view") listingViewSum += points;
      else {
        otherBehaviour += points;
        add(WEB_LABELS[event.type], "web", points);
      }
    }

    if (MESSAGE_SOURCES.includes(event.source)) {
      const fields = event.fields || {};
      for (const { label, points } of messageContributions(fields)) {
        otherBehaviour += points * weight;
        add(label, event.source, points * weight);
      }
      if (fields.parent === true) parent = true;
      if (fields.objection != null) objection = objection ?? fields.objection;
      if (STOPPED.includes(fields.status)) stopped = true;
      if (fields.asked_housing === true && days <= RULES.overrideWindowDays) recentHousingAsk = true;
      if (fields.asked_housing === true && fields.move_in_days != null
        && fields.move_in_days <= RULES.urgentMoveInDays && days <= RULES.urgentWindowDays) urgentMoveIn = true;
    }
  }

  const listingPoints = Math.min(listingViewSum, RULES.listingViewCap);
  add(WEB_LABELS.listing_view, "web", listingPoints);

  const behaviour = listingPoints + otherBehaviour;
  let total = behaviour * multiplier + crmPoints;
  if (crmPoints) add(STAGE_LABELS[stage], "crm", crmPoints);

  const goneQuiet = newest !== null && ageInDays({ created_at: newest }, nowMs) >= RULES.goneQuietDays;
  if (goneQuiet) {
    total += RULES.goneQuietPenalty;
    add(`No activity for ${RULES.goneQuietDays}+ days`, "timing", RULES.goneQuietPenalty);
  }

  // A lead who booked elsewhere or is not interested shows 0, whatever the arithmetic gives.
  const score = stopped ? 0 : Math.min(100, Math.max(0, Math.round(total)));

  const flags = [];
  if (parent) flags.push("parent involved");
  if (objection) flags.push(/price|expens|cost|afford|budget/i.test(objection) ? "price objection" : "objection");
  if (goneQuiet) flags.push("gone quiet");
  if (urgentMoveIn) flags.push("urgent move-in");
  if (stopped) flags.push("stopped / booked elsewhere");

  let bucket;
  const t = RULES.buckets;
  if (stopped) bucket = "Low";
  else if (urgentMoveIn) bucket = "High";
  else if ((stage === "visa_granted" || stage === "deposit_paid") && recentHousingAsk) bucket = "High";
  else if (score >= t.High) bucket = "High";
  else if (score >= t.Medium) bucket = "Medium";
  else if (score >= t.Potential) bucket = "Potential";
  else bucket = "Low";

  // Sorted by size of effect, so a -40 "booked elsewhere" outranks small positives when explaining a Low.
  const bySize = (a, b) => Math.abs(b.points) - Math.abs(a.points) || b.points - a.points;
  const lines = [...totals.entries()].map(([key, r]) => ({
    key,
    label: r.count > 1 && r.source !== "crm" && r.label !== WEB_LABELS.listing_view ? `${r.label} ×${r.count}` : r.label,
    points: round1(r.points),
    source: r.source,
  }));
  const reasons = lines.map(({ label, points, source }) => ({ label, points, source })).sort(bySize);

  // Every line here sums to rawTotal, so the drawer can show the arithmetic behind the score.
  const breakdown = lines
    .filter(l => l.source !== "crm" && l.source !== "timing")
    .map(l => ({ ...l, kind: "behaviour" }))
    .sort(bySize);
  if (multiplier !== 1 && behaviour !== 0) {
    breakdown.push({ key: "multiplier", label: `Stage multiplier ×${multiplier}`, points: round1(behaviour * (multiplier - 1)), source: "crm", kind: "multiplier" });
  }
  for (const l of lines) {
    if (l.source === "crm") breakdown.push({ ...l, kind: "crm" });
    if (l.source === "timing") breakdown.push({ ...l, kind: "penalty" });
  }
  // Worth 0 points so the lines still add up to rawTotal; it explains why the score is 0.
  if (stopped) {
    breakdown.push({ key: "override|stopped", label: "Booked elsewhere or not interested, score set to 0", points: 0, source: "override", kind: "override" });
  }

  return {
    score,
    bucket,
    stage,
    multiplier,
    reasons,
    breakdown,
    rawTotal: round1(total),
    flags,
    lastActivityAt: newest,
    nextAction: nextBestAction(lead, bucket, flags),
  };
}
