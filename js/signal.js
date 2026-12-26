import { CONFIG } from "./config.js";
import { intakeTouch } from "./db.js";

const DAY_MS = 86_400_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_PATTERN = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

export const FIELD_KEYS = [
  "asked_housing", "move_in_days", "university", "city", "budget_gbp",
  "parent", "objection", "status", "intake", "visa_status", "stage_claim",
];

export const PHONE_PATTERN = /^\+\d{10,15}$/;
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const WEBHOOK_TIMEOUT_MS = 10_000;

// The local fallback reader. Every keyword list and number it uses lives here.
export const RULES = {
  housing: /\b(rooms?|accommodation|hostels?|flats?|housing|somewhere to stay|place to stay|rent|where to live|deposit for a room|availability|available)\b/i,
  moveIn: {
    asapDays: 7,
    unitDays: { day: 1, week: 7, month: 30 },
    numberWords: { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 },
    within: /\b(?:within|in|after)\s+(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|week|month)s?\b/i,
    asap: /\b(immediately|asap|right away|urgently)\b/i,
    tomorrow: /\btomorrow\b/i,
    tomorrowDays: 1,
    week: /\b(?:next|this) week\b/i,
    weekDays: 7,
    coupleOfWeeks: /\b(?:in|within) a couple of weeks\b/i,
    coupleOfWeeksDays: 14,
    endOfMonth: /\bend of (?:the|this) month\b/i,
    nextMonth: /\bnext month\b/i,
    thisMonth: /\bthis month\b/i,
    byMonth: new RegExp(`\\b(?:by|before)\\s+(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+)?${MONTH_PATTERN}\\b`, "i"),
  },
  // budget_gbp is a monthly figure in pounds (ARCHITECTURE.md section 5), so weekly amounts are converted.
  budget: {
    amount: /£\s?(\d[\d,]*(?:\.\d+)?)(k)?\s*(per\s+week|pw|p\/w|a\s+week|\/\s*week|weekly|per\s+month|pm|pcm|p\/m|a\s+month|\/\s*month|monthly)?/i,
    plain: /\bbudget\s+(?:is\s+|of\s+|around\s+|about\s+|max\s+|under\s+)?£?\s?(\d[\d,]*)\b/i,
    weekly: /week|pw|p\/w/i,
    weeksPerMonth: 4.33,
    roundTo: 5,
  },
  parent: /\b(mom|mum|mummy|mother|dad|daddy|father|papa|parents?)\b/i,
  objections: [
    [/\b(too expensive|expensive|costly|can'?t afford|cannot afford|cheaper|too much)\b/i, "price too high"],
    [/\btoo far\b/i, "too far"],
  ],
  status: [
    [/\b(booked elsewhere|already booked|found a (?:place|room)|booked a (?:place|room) (?:elsewhere|through))\b/i, "booked_elsewhere"],
    [/\b(not interested|no longer interested|no longer looking|no longer need (?:a|any) (?:room|accommodation|housing|place)|(?:don'?t|do not) need (?:a|any) (?:room|accommodation|housing|place)|stop messaging)\b/i, "not_interested"],
  ],
  intake: [
    [/\b(september|sept|sep)\b/i, "Sep"],
    [/\b(january|jan)\b/i, "Jan"],
    [/\b(?:in|for|from|starting)\s+may\b|\bmay\s+(?:intake|start|20\d\d)\b/i, "May"],
  ],
  intakeYear: /\b(20\d\d)\b/,
  visaApplied: /\bapplied\s+for\s+(?:my\s+|the\s+|a\s+)?visa\b|\bvisa\s+(?:applied|application)\b/i,
  // How far the student says they are, read one clause at a time. When in doubt it is null: nobody's stage moves on a guess.
  stage: {
    clauses: /[.!;,:\n]+|(?<=\?)|\b(?:and|but|so|then|because|since)\b|(?=\b(?:do|can|could|is|are|how|where|which)\s+(?:you|i|we|there|the|much|many|long|soon)\b)/i,
    question: /\?\s*$|^\s*(?:do|does|did|can|could|is|are|was|has|have you|have i|how|what|when|where|which|who|will|would|should)\b/i,
    notDone: /\b(?:not|never|no|none|without|yet|if|unless|until|till|once|when|before|after|hop(?:e|es|ing|efully)|wish|pray(?:ing)?|plan(?:s|ning)?|expect(?:s|ed|ing)?|wait(?:ing)?|await(?:ing)?|pending|will|would|could|might|should|soon|tomorrow|going to|gonna|about to|try(?:ing)? to|(?:want|wants|need|needs|have|has) to|(?:want|need) (?:a|an|my|the)|may (?:be|get|have|not)|reject(?:ed|ion)?|refus(?:ed|al)|denied|declined|cancell?ed|withdrawn|revoked|expired|refund(?:ed)?)\b|n't\b|\b(?:have|has|had|did|do|is|was|ca|wo)nt\b|'ll\b/i,
    someoneElse: /\b(?:friends?|room ?mates?|flat ?mates?|classmates?|cousins?|brothers?|sisters?)\b/i,
    housing: /\b(?:rooms?|flats?|hostels?|accommodation|housing|studio|en-?suite|property|landlord|rent|holding|booking|places?|dorms?|halls?)\b/i,
    // Checked from the furthest stage back.
    visa: /\bvisa\s+(?:application\s+)?(?:(?:is|was|has|have|been|got|gets|now|just|also|finally|already|status)\s+)*(?:granted|approved|issued|stamped)\b|\bvisa\s+(?:(?:is|has|have|just|also|finally|already|now)\s+)*(?:came|come|arrived|received|here)\b|\b(?:got|received|have|hold)\s+(?:my\s+|the\s+|a\s+|our\s+)?(?:uk\s+|student\s+|study\s+)*visa\b(?!\s+(?:appointment|interview|application|letter|date|slot|fees?|question|issue|problem|refus|reject|form|doc))|\b(?:granted|approved|issued|given)\s+(?:me\s+)?(?:my\s+|the\s+|a\s+|our\s+)?(?:uk\s+|student\s+|study\s+)*visa\b/i,
    deposit: /\b(?:paid|transferred|sent|submitted)\b.{0,40}\bdeposit\b|\bdeposit\b.{0,25}\b(?:paid|done|sent|cleared|transferred)\b/i,
    university: /\b(?:universit(?:y|ies)|uni|college|tuition|cas|campus|course|admissions?)\b/i,
    offer: /\b(?:got|have|'ve|received|accepted|hold|holding|with|given|made)\s+(?:me\s+)?(?:(?:an?|my|the|our|his|her|\d+|two|three)\s+)?(?:[a-z'-]+\s+){0,4}?(?:offers?|admission)\b|\b(?:offer|admission)(?:\s+letter)?\s+(?:(?:is|was|has|have|been|just|finally|already|got)\s+)*(?:came|come|received|arrived|confirmed|accepted|here)\b|\b(?:got|been|was|am|i'm)\s+(?:just\s+)?(?:accepted|admitted)\b|\bgot into\b/i,
    notAnOffer: /\b(?:your|you|job|work|discount|cheaper|price|deal|on offer|special|scholarship|internship)\b/i,
    applied: /\bapplied\s+(?:to|at)\b|\bapplied\b.*\b(?:masters?|msc|ma|mba|bsc|ba|phd|degree|ucas)\b|\bsubmitted\b.*\bapplications?\b/i,
    notAnApplication: /\b(?:visa|job|work|loan|scholarship|internship|you|your)\b/i,
  },
  universities: [
    { name: "King's College London", aliases: ["king's college london", "kings college london", "king's college", "kings college", "kcl"], city: "London" },
    { name: "UCL", aliases: ["university college london", "ucl"], city: "London" },
    { name: "Imperial College London", aliases: ["imperial college london", "imperial college", "imperial"], city: "London" },
    { name: "LSE", aliases: ["london school of economics", "lse"], city: "London" },
    { name: "Queen Mary University of London", aliases: ["queen mary", "qmul"], city: "London" },
    { name: "City, University of London", aliases: ["city, university of london", "city university"], city: "London" },
    { name: "University of Westminster", aliases: ["university of westminster", "westminster uni"], city: "London" },
    { name: "University of the Arts London", aliases: ["university of the arts london", "ual"], city: "London" },
    { name: "Brunel University London", aliases: ["brunel"], city: "London" },
    { name: "University of Greenwich", aliases: ["university of greenwich", "greenwich uni"], city: "London" },
    { name: "University of Manchester", aliases: ["university of manchester", "manchester uni"], city: "Manchester" },
    { name: "University of Birmingham", aliases: ["university of birmingham"], city: "Birmingham" },
    { name: "University of Leeds", aliases: ["university of leeds"], city: "Leeds" },
    { name: "University of Edinburgh", aliases: ["university of edinburgh"], city: "Edinburgh" },
    { name: "University of Glasgow", aliases: ["university of glasgow"], city: "Glasgow" },
    { name: "University of Bristol", aliases: ["university of bristol"], city: "Bristol" },
    { name: "University of Warwick", aliases: ["university of warwick", "warwick"], city: "Coventry" },
  ],
  cities: ["London", "Manchester", "Birmingham", "Leeds", "Glasgow", "Edinburgh", "Bristol", "Liverpool",
    "Sheffield", "Nottingham", "Coventry", "Leicester", "Newcastle", "Cardiff", "Oxford", "Cambridge",
    "Southampton", "Brighton"],
};

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordMatch = (text, phrase) => new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(phrase)}(?:$|[^a-z0-9])`, "i").test(text);

function daysUntil(target, now) {
  return Math.max(0, Math.ceil((target - now) / DAY_MS));
}

function monthIndex(word) {
  return MONTHS.indexOf(word.slice(0, 3).toLowerCase());
}

function readMoveIn(text, now) {
  const r = RULES.moveIn;
  const within = text.match(r.within);
  if (within) {
    const raw = within[1].toLowerCase();
    const n = Number(raw) || r.numberWords[raw] || 1;
    return n * r.unitDays[within[2].toLowerCase()];
  }
  if (r.coupleOfWeeks.test(text)) return r.coupleOfWeeksDays;
  if (r.tomorrow.test(text)) return r.tomorrowDays;
  if (r.week.test(text)) return r.weekDays;
  if (r.endOfMonth.test(text)) return daysUntil(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)), now);
  if (r.asap.test(text)) return r.asapDays;
  const by = text.match(r.byMonth);
  if (by) {
    const month = monthIndex(by[2]);
    const day = by[1] ? Number(by[1]) : 1;
    let target = new Date(Date.UTC(now.getUTCFullYear(), month, day));
    if (target < now && now - target > DAY_MS) target = new Date(Date.UTC(now.getUTCFullYear() + 1, month, day));
    return daysUntil(target, now);
  }
  if (r.nextMonth.test(text)) return daysUntil(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)), now);
  if (r.thisMonth.test(text)) return daysUntil(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)), now);
  return null;
}

export function readBudget(text) {
  const b = RULES.budget;
  const match = text.match(b.amount);
  let amount = null;
  let weekly = false;
  if (match) {
    amount = Number(match[1].replace(/,/g, "")) * (match[2] ? 1000 : 1);
    weekly = Boolean(match[3] && b.weekly.test(match[3]));
  } else {
    const plain = text.match(b.plain);
    if (plain) amount = Number(plain[1].replace(/,/g, ""));
  }
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  const monthly = weekly ? amount * b.weeksPerMonth : amount;
  return Math.round(monthly / b.roundTo) * b.roundTo;
}

function readUniversity(text, known) {
  const candidates = [
    ...known.filter(Boolean).map(name => ({ name, aliases: [name.toLowerCase()], city: null })),
    ...RULES.universities,
  ];
  const lower = text.toLowerCase().replace(/[’`]/g, "'");
  let best = null;
  for (const uni of candidates) {
    for (const alias of uni.aliases) {
      if (wordMatch(lower, alias) && (!best || alias.length > best.alias.length)) best = { ...uni, alias };
    }
  }
  if (!best) return null;
  const listed = RULES.universities.find(u => u.name.toLowerCase() === best.name.toLowerCase());
  return { name: listed ? listed.name : best.name, city: best.city || (listed && listed.city) || null };
}

function readStage(text) {
  const s = RULES.stage;
  const namesUniversity = part => s.university.test(part) || Boolean(readUniversity(part, []));
  const claims = part => {
    if (s.visa.test(part)) return "visa_granted";
    const housing = s.housing.test(part);
    // "I paid the deposit" alone could be a room deposit, so the message must be about a university and not a room.
    if (s.deposit.test(part) && !housing && (namesUniversity(part) || (namesUniversity(text) && !RULES.housing.test(text)))) return "deposit_paid";
    if (s.offer.test(part) && !housing && !s.notAnOffer.test(part)) return "offer";
    if (!housing && !s.notAnApplication.test(part) && (s.applied.test(part) || (/\bapplied\b/i.test(part) && namesUniversity(part)))) return "applied";
    return null;
  };
  const stages = text.split(s.clauses)
    .filter(part => part && !s.question.test(part) && !s.notDone.test(part) && !s.someoneElse.test(part))
    .map(claims);
  return ["visa_granted", "deposit_paid", "offer", "applied"].find(stage => stages.includes(stage)) || null;
}

function readIntake(text, now) {
  for (const [pattern, month] of RULES.intake) {
    if (!pattern.test(text)) continue;
    const explicit = text.match(RULES.intakeYear);
    let year = now.getUTCFullYear();
    if (MONTH_NAMES.indexOf(month) < now.getUTCMonth()) year += 1;
    return `${month} ${explicit ? explicit[1] : year}`;
  }
  return null;
}

export function extractFields(text, { universities = [], now = new Date() } = {}) {
  const input = String(text || "").replace(/[’`]/g, "'");
  const when = new Date(now);
  const university = readUniversity(input, universities);
  const cityWord = RULES.cities.find(city => new RegExp(`\\b${city}\\b`, "i").test(input));
  const objection = RULES.objections.find(([pattern]) => pattern.test(input));
  const status = RULES.status.find(([pattern]) => pattern.test(input));
  const stage = readStage(input);
  let visa = null;
  if (stage === "visa_granted") visa = "granted";
  else if (RULES.visaApplied.test(input)) visa = "applied";

  return {
    asked_housing: RULES.housing.test(input),
    move_in_days: readMoveIn(input, when),
    university: university ? university.name : null,
    city: cityWord || (university && university.city) || null,
    budget_gbp: readBudget(input),
    parent: RULES.parent.test(input),
    objection: objection ? objection[1] : null,
    status: status ? status[1] : "active",
    intake: readIntake(input, when),
    visa_status: visa,
    stage_claim: stage,
  };
}

export function validateNewLead(name, phone, email = "") {
  const errors = {};
  if (!String(name || "").trim()) errors.name = "Enter a name.";
  if (!PHONE_PATTERN.test(String(phone || "").trim())) errors.phone = "Use international format, for example +919812345678.";
  if (String(email || "").trim() && !EMAIL_PATTERN.test(String(email).trim())) errors.email = "Enter a full email, or leave it empty.";
  return errors;
}

export function nextOwner(leads) {
  const owners = [...new Set(leads.map(l => l.owner).filter(Boolean))].sort();
  if (!owners.length) return null;
  return owners[leads.length % owners.length];
}

async function askWebhook(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const res = await fetch(CONFIG.N8N_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const raw = await res.json();
    // n8n's Respond to Webhook node can wrap the object in an array.
    const body = Array.isArray(raw) ? raw[0] : raw;
    return body && (body.ok === true || body.ok === "true") ? body : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Sends one WhatsApp message or call note. Returns who read it, the fields, and the lead it was saved on.
// origin is where the student came from: lead_source, partner_id, referrer_phone and utm.
// requestPrefix marks where the message was typed; the demo site uses "web-enquiry-".
// n8n and the local fallback share one request_id, so a slow n8n run that finishes later saves nothing twice.
export async function sendMessage({ phone, name, email, source, text, owner, visitorId, origin = {}, requestPrefix = "", universities }) {
  const touch = { request_id: `${requestPrefix}${crypto.randomUUID()}`, phone, name, email, owner, visitor_id: visitorId, source, text, ...origin };
  let fellBack = false;
  if (CONFIG.N8N_WEBHOOK_URL) {
    const reply = await askWebhook(touch);
    if (reply) {
      return {
        readBy: reply.read === false ? "NOBODY (Gemini failed, message saved)" : "GEMINI",
        fellBack: false,
        fields: reply.fields || {},
        leadPhone: reply.lead_phone || phone,
        merged: reply.merged_events || 0,
      };
    }
    fellBack = true;
  }

  const fields = extractFields(text, { universities });
  const saved = await intakeTouch({ ...touch, type: source === "call" ? "call_note" : "message", fields });
  return { readBy: "LOCAL RULES", fellBack, fields, leadPhone: saved.lead_phone, merged: saved.merged_events };
}

export async function sendWebEvent({ phone, name, email, type, owner, origin = {} }) {
  const saved = await intakeTouch({
    request_id: crypto.randomUUID(), phone, name, email, owner,
    source: "web", type, text: "Simulated in the signal panel", fields: {}, ...origin,
  });
  return { leadPhone: saved.lead_phone };
}
