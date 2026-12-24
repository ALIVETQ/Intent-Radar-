// Where a lead came from. The allowed values match the check constraints in supabase/part1.sql.
// This is separate from events.source, which is the medium (web, whatsapp, call, crm).

// Listed in the order the pickers show them.
export const SOURCE_NAMES = {
  counsellor: "Counsellor",
  platform: "Platform",
  referral: "Referral",
  ambassador: "Ambassador",
  direct: "Website",
  search: "Google search",
  paid: "Paid ad",
  unknown: "Unknown",
};

// The sources that come through a partner. The names match partners.type.
export const PARTNER_SOURCES = ["counsellor", "platform", "ambassador"];

const REASONS = {
  counsellor: "Sent by a counsellor",
  platform: "Sent by a platform",
  referral: "Referred by someone they know",
  ambassador: "Sent by an ambassador",
  direct: "Came from the website",
  search: "Came from Google search",
  paid: "Came from a paid ad",
};

// Leads created before Part 1, or read before its SQL has run, count as unknown.
export function sourceOf(lead) {
  return Object.hasOwn(SOURCE_NAMES, lead.lead_source) ? lead.lead_source : "unknown";
}

export function sourceName(source) {
  return SOURCE_NAMES[source] || SOURCE_NAMES.unknown;
}

const partnerName = (id, partners) => partners.find(p => p.id === id)?.name || id;

// The line in "Why this score", for example "Sent by Lantern Study Advisors".
export function sourceReason(lead, partners = []) {
  const source = sourceOf(lead);
  const partner = PARTNER_SOURCES.includes(source) && partners.find(p => p.id === lead.partner_id);
  return partner ? `Sent by ${partner.name}` : REASONS[source];
}

// The small label under a lead's name, for example "Counsellor · Lantern Study Advisors".
export function sourceLabel(lead, partners = []) {
  const source = sourceOf(lead);
  if (source === "unknown") return "Source unknown";
  return lead.partner_id ? `${sourceName(source)} · ${partnerName(lead.partner_id, partners)}` : sourceName(source);
}

// Rows for the drawer's "Where they came from".
export function originRows(lead, partners = [], identities = []) {
  const contacts = identities.filter(i => i.lead_phone === lead.phone).map(i => i.value);
  const known = contacts.length ? contacts : [lead.phone, lead.email].filter(Boolean);
  return [
    ["First source", sourceName(sourceOf(lead))],
    ["Latest source", lead.latest_source ? sourceName(lead.latest_source) : null],
    ["Partner", lead.partner_id ? partnerName(lead.partner_id, partners) : null],
    ["Referred by", lead.referrer_phone],
    ["Matched contacts", known.join(", ")],
  ].filter(([, value]) => value).map(([label, value]) => ({ key: label, label, value }));
}
