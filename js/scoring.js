import { isAutoStage } from "./stages.js";
import { sourceOf, sourceReason } from "./sources.js";
import { TIMES } from "./times.js";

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
  // Each web type is capped on its recency-weighted sum, so repeated clicks stop adding points.
  webCaps: { room_saved: 20, price_view: 20, enquiry_started: 40 },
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
  // By the lead's first source, faded by the student's last activity. The stage multiplier does not apply.
  sources: { counsellor: 40, platform: 35, referral: 25, ambassador: 15, direct: 10, search: 10, paid: 5, unknown: 0 },
  callTodaySources: ["counsellor", "platform"],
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

export function firstName(lead) {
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
      title: `Call within ${TIMES.firstCallMinutes} minutes`,
      detail: "Strong, recent buying signals. Call before they book somewhere else.",
      suggestedMessage: `${opener} I have rooms near ${university} available ${intake}. Can I call you in the next ${TIMES.firstCallMinutes} minutes?`,
    };
  }
  if (bucket === "Medium" && RULES.callTodaySources.includes(sourceOf(lead))) {
    return {
      title: "Call today",
      detail: "A partner sent them and they are interested. Call while the introduction is fresh.",
      suggestedMessage: `Hi ${first}, I can help you find a room near ${university}. Are you free for a quick call today?`,
    };
  }
  if (flags.includes("new enquiry")) {
    return {
      title: "Reply today and ask for their move-in date",
      detail: `They asked about housing in the last ${TIMES.freshEnquiryHours} hours.`,
      suggestedMessage: `Hi ${first}, thanks for asking about a room. What is your exact move-in date? Then I can send you rooms that are free.`,
    };
  }
  if (bucket === "Medium") {
    return {
      title: "Send shortlist within 48 hours",
      detail: "Interested but not committed. Send three options that fit their budget.",
      suggestedMessage: `Hi ${first}, here are three options near ${university} within your budget. The ones on your list go quickly. Want me to hold one?`,
    };
  }
  // A reopened lead asked about housing again, so even a Low one gets the nurture action, never "Stop active selling".
  if (bucket === "Potential" || (bucket === "Low" && flags.includes("reopened"))) {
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

const isStop = fields => STOPPED.includes(fields.status);
// Events with the same timestamp keep the order they were stored in, by event id.
function compareIds(a, b) {
  if (a == null || b == null) return 0;
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  return String(a).localeCompare(String(b));
}
const byTime = (a, b) => new Date(a.created_at) - new Date(b.created_at) || compareIds(a.id, b.id);

// The newest message whose fields pass the test, or null.
function newestWith(messages, test) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (test(messages[i].fields)) return messages[i];
  }
  return null;
}

// The latest decisive message wins: a stop ("booked elsewhere" or "not interested") or a housing ask.
// A housing ask after the newest stop reopens the lead; a stop after that closes it again.
function stopState(messages) {
  const stop = newestWith(messages, isStop);
  if (!stop) return { stop: null, stopped: false, reopened: false };
  const decisive = newestWith(messages, f => isStop(f) || f.asked_housing === true);
  const stopped = isStop(decisive.fields);
  return { stop, stopped, reopened: !stopped };
}

export function compareBuckets(a, b) {
  const rank = item => ["High", "Medium", "Potential", "Low"].indexOf(item.result.bucket);
  return rank(a) - rank(b);
}

export function compareLeads(a, b) {
  const time = item => (item.result.lastActivityAt ? new Date(item.result.lastActivityAt).getTime() : 0);
  return compareBuckets(a, b)
    || b.result.score - a.result.score
    || time(b) - time(a)
    || (a.lead.name || "").localeCompare(b.lead.name || "")
    || String(a.lead.phone).localeCompare(String(b.lead.phone));
}

// partners is only used to name the partner in the source line.
export function scoreLead(lead, events, now = new Date(), partners = []) {
  const nowMs = new Date(now).getTime();
  const stage = RULES.stages[lead.crm_stage] ? lead.crm_stage : "new";
  const { points: crmPoints, multiplier } = RULES.stages[stage];

  const totals = new Map();
  const add = (label, source, points, count = 1) => {
    if (points === 0) return;
    const key = `${source}|${label}`;
    const entry = totals.get(key) || { label, source, points: 0, count: 0 };
    entry.points += points;
    entry.count += count;
    totals.set(key, entry);
  };

  let newest = null;
  let studentNewest = null;
  const webSums = {};
  const webCounts = {};
  const messages = [];

  for (const event of events) {
    // An automatic stage move is nobody's activity. Its points come from lead.crm_stage.
    if (isAutoStage(event)) continue;
    if (!newest || new Date(event.created_at) > new Date(newest)) newest = event.created_at;
    // A stage change is a staff action, so it does not keep the source points fresh.
    if (event.source !== "crm" && (!studentNewest || new Date(event.created_at) > new Date(studentNewest))) studentNewest = event.created_at;
    const weight = recencyWeight(ageInDays(event, nowMs));
    if (event.source === "web" && event.type in RULES.web) {
      webSums[event.type] = (webSums[event.type] || 0) + RULES.web[event.type] * weight;
      webCounts[event.type] = (webCounts[event.type] || 0) + 1;
    }
    if (MESSAGE_SOURCES.includes(event.source)) messages.push({ ...event, fields: event.fields || {} });
  }
  messages.sort(byTime);

  let behaviour = 0;
  for (const type of Object.keys(RULES.web)) {
    if (!webSums[type]) continue;
    const cap = type === "listing_view" ? RULES.listingViewCap : RULES.webCaps[type];
    const points = Math.min(webSums[type], cap);
    behaviour += points;
    add(WEB_LABELS[type], "web", points, webCounts[type]);
  }

  // Each message signal counts once, from the newest message that carries it, at that message's recency weight.
  const ageOf = m => ageInDays(m, nowMs);
  const weightOf = m => recencyWeight(ageOf(m));
  const count = (message, fields) => {
    if (!message) return;
    for (const { label, points } of messageContributions(fields)) {
      const weighted = points * weightOf(message);
      behaviour += weighted;
      add(label, message.source, weighted);
    }
  };

  const asked = newestWith(messages, f => f.asked_housing === true);
  count(asked, { asked_housing: true });

  // The latest move-in statement wins, counted down from the day it was sent.
  const moveIn = newestWith(messages, f => f.move_in_days != null);
  const remaining = moveIn ? Math.max(0, moveIn.fields.move_in_days - ageOf(moveIn)) : null;
  count(moveIn, { move_in_days: remaining });

  const profile = {};
  let profileSource = null;
  for (const key of ["university", "city", "budget_gbp"]) {
    const m = newestWith(messages, f => f[key] != null && f[key] !== "");
    if (!m) continue;
    profile[key] = m.fields[key];
    if (!profileSource || byTime(m, profileSource) > 0) profileSource = m;
  }
  if (Object.keys(profile).length === 3) count(profileSource, profile);

  const parentMessage = newestWith(messages, f => f.parent === true);
  count(parentMessage, { parent: true });

  const objectionMessage = newestWith(messages, f => f.objection != null);
  count(objectionMessage, { objection: objectionMessage && objectionMessage.fields.objection });

  // A reopened lead's stop no longer costs points; it stays in the breakdown as a 0-point line.
  const { stop, stopped, reopened } = stopState(messages);
  if (stopped) count(stop, { status: stop.fields.status });
  const ignoredStop = reopened
    ? messageContributions({ status: stop.fields.status }).map(c => ({ label: `${c.label} (reopened, ignored)`, source: stop.source }))[0]
    : null;

  const recentHousingAsk = messages.some(m => m.fields.asked_housing === true && ageOf(m) <= RULES.overrideWindowDays);
  const urgentMoveIn = Boolean(moveIn) && remaining <= RULES.urgentMoveInDays && ageOf(moveIn) <= RULES.urgentWindowDays
    && messages.some(m => m.fields.asked_housing === true && ageOf(m) <= RULES.urgentWindowDays);

  // A fresh enquiry always gets a reply, however low the score is.
  const newEnquiry = Boolean(asked) && !stopped && ageOf(asked) * 24 <= TIMES.freshEnquiryHours;

  const activeAt = studentNewest || lead.created_at;
  const sourcePoints = RULES.sources[sourceOf(lead)] * recencyWeight(ageInDays({ created_at: activeAt }, nowMs));
  if (sourcePoints) add(sourceReason(lead, partners), "source", sourcePoints);

  let total = behaviour * multiplier + sourcePoints + crmPoints;
  if (crmPoints) add(STAGE_LABELS[stage], "crm", crmPoints);

  const goneQuiet = newest !== null && ageInDays({ created_at: newest }, nowMs) >= RULES.goneQuietDays;
  if (goneQuiet) {
    total += RULES.goneQuietPenalty;
    add(`No activity for ${RULES.goneQuietDays}+ days`, "timing", RULES.goneQuietPenalty);
  }

  // A lead who booked elsewhere or is not interested shows 0, whatever the arithmetic gives.
  const score = stopped ? 0 : Math.min(100, Math.max(0, Math.round(total)));

  const objection = objectionMessage && objectionMessage.fields.objection;
  const flags = [];
  if (parentMessage) flags.push("parent involved");
  if (objection) flags.push(/price|expens|cost|afford|budget/i.test(objection) ? "price objection" : "objection");
  if (goneQuiet) flags.push("gone quiet");
  if (newEnquiry) flags.push("new enquiry");
  if (urgentMoveIn) flags.push("urgent move-in");
  if (stopped) flags.push("stopped / booked elsewhere");
  if (reopened) flags.push("reopened");

  let bucket;
  const t = RULES.buckets;
  if (stopped) bucket = "Low";
  else if (urgentMoveIn) bucket = "High";
  else if ((stage === "visa_granted" || stage === "deposit_paid") && recentHousingAsk) bucket = "High";
  else if (score >= t.High) bucket = "High";
  else if (score >= t.Medium) bucket = "Medium";
  else if (score >= t.Potential || newEnquiry) bucket = "Potential";
  else bucket = "Low";

  // Sorted by size of effect, so a -40 "booked elsewhere" outranks small positives when explaining a Low.
  const bySize = (a, b) => Math.abs(b.points) - Math.abs(a.points) || b.points - a.points;
  const lines = [...totals.entries()].map(([key, r]) => ({
    key,
    label: r.count > 1 && r.source === "web" && r.label !== WEB_LABELS.listing_view ? `${r.label} ×${r.count}` : r.label,
    points: round1(r.points),
    source: r.source,
  }));
  const reasons = lines.map(({ label, points, source }) => ({ label, points, source })).sort(bySize);

  // Every line here sums to rawTotal, so the drawer can show the arithmetic behind the score.
  const breakdown = lines
    .filter(l => !["crm", "timing", "source"].includes(l.source))
    .map(l => ({ ...l, kind: "behaviour" }))
    .sort(bySize);
  if (ignoredStop) {
    breakdown.push({ key: `${ignoredStop.source}|${ignoredStop.label}`, label: ignoredStop.label, points: 0, source: ignoredStop.source, kind: "behaviour" });
  }
  if (multiplier !== 1 && behaviour !== 0) {
    breakdown.push({ key: "multiplier", label: `Stage multiplier ×${multiplier}`, points: round1(behaviour * (multiplier - 1)), source: "crm", kind: "multiplier" });
  }
  // A fixed key, so the line stays in place when the partner's name loads.
  const sourceLine = lines.find(l => l.source === "source");
  if (sourceLine) breakdown.push({ ...sourceLine, key: "source", kind: "source" });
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
