import { REDUCED, el, setText } from "./ui.js";
import { PHONE_PATTERN, validateNewLead } from "./signal.js";
import { SOURCE_NAMES, PARTNER_SOURCES, sourceOf, sourceName } from "./sources.js";

const NEW_LEAD = "__new__";
const SAMPLES = [
  "Hi, I got my offer from King's College London for September. Do you have any rooms under £200 a week near campus? My dad is asking about the deposit.",
  "Is the room still available? I need to move in within 3 weeks, my visa just got approved.",
  "Thanks but I've already booked a place elsewhere.",
];
const MAX_CHARS = 500;
const TYPING = new Set(["INPUT", "TEXTAREA", "SELECT"]);

const $ = id => document.getElementById(id);

function formatValue(value) {
  if (value === true) return "yes";
  return String(value);
}

export function createPanel({ onMessage, onWeb }) {
  const body = document.body;
  const toggle = $("console-toggle");
  const form = $("console-body");
  const lead = $("c-lead");
  const newBox = $("c-new");
  const name = $("c-name");
  const phone = $("c-phone");
  const email = $("c-email");
  const cameFrom = $("c-source");
  const partner = $("c-partner");
  const partnerBox = $("c-partner-box");
  const referrer = $("c-referrer");
  const referrerBox = $("c-referrer-box");
  const originNote = $("c-origin-note");
  const text = $("c-text");
  const count = $("c-count");
  const send = $("c-send");
  const messageBox = $("c-message");
  const webBox = $("c-web");
  const readBy = $("c-readby");
  const lines = $("c-fields");
  const status = $("c-status");
  const errors = { name: $("c-name-error"), phone: $("c-phone-error"), email: $("c-email-error"), text: $("c-text-error"), referrer: $("c-referrer-error") };
  const options = form.querySelectorAll(".segment-option");
  const webButtons = form.querySelectorAll(".web-action");

  let source = "whatsapp";
  let busy = false;
  let leadSig = "";
  let leadsByPhone = new Map();
  let partners = [];

  function setOpen(open) {
    body.classList.toggle("console-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    form.inert = !open;
    if (open && !REDUCED) setTimeout(() => (source === "web" ? webButtons[0] : text).focus({ preventScroll: true }), 280);
    else if (open) (source === "web" ? webButtons[0] : text).focus({ preventScroll: true });
  }

  function showError(key, message) {
    const node = errors[key];
    setText(node, message || "");
    node.hidden = !message;
    const field = { name, phone, email, text, referrer }[key];
    if (message) field.setAttribute("aria-invalid", "true"); else field.removeAttribute("aria-invalid");
  }

  function setSource(next) {
    source = next;
    options.forEach(option => option.setAttribute("aria-checked", String(option.dataset.source === next)));
    messageBox.hidden = next === "web";
    webBox.hidden = next !== "web";
    text.placeholder = next === "call" ? "Type the call note" : "Type what the student says";
  }

  function setBusy(next) {
    busy = next;
    send.disabled = next;
    setText(send, next ? "Sending…" : "Send");
    webButtons.forEach(button => { button.disabled = next; });
  }

  function updateCount() {
    setText(count, `${text.value.length}/${MAX_CHARS}`);
  }

  // Counsellor, Platform and Ambassador need a partner of that type; Referral needs the friend's phone.
  function syncOrigin() {
    const type = cameFrom.value;
    const matching = PARTNER_SOURCES.includes(type) ? partners.filter(p => p.type === type) : [];
    const current = partner.value;
    partner.replaceChildren(...matching.map(p => new Option(p.name, p.id)));
    if (matching.some(p => p.id === current)) partner.value = current;
    partnerBox.hidden = !matching.length;
    referrerBox.hidden = type !== "referral";
    showError("referrer", "");
  }

  function syncNote() {
    const chosen = leadsByPhone.get(lead.value);
    const first = chosen ? sourceOf(chosen) : "unknown";
    originNote.hidden = first === "unknown";
    setText(originNote, first === "unknown" ? "" : `First source stays ${sourceName(first)}. Choose New lead to test another channel.`);
  }

  function origin() {
    return {
      lead_source: cameFrom.value,
      partner_id: partner.value || null,
      referrer_phone: cameFrom.value === "referral" ? referrer.value.trim() || null : null,
    };
  }

  function referrerProblem(student) {
    const { referrer_phone } = origin();
    if (!referrer_phone) return "";
    if (!PHONE_PATTERN.test(referrer_phone)) return "Use international format, or leave it empty.";
    return referrer_phone === student ? "This is the student's own phone." : "";
  }

  function target() {
    const referrerError = referrerProblem(lead.value === NEW_LEAD ? phone.value.trim() : lead.value);
    showError("referrer", referrerError);
    if (lead.value !== NEW_LEAD) {
      if (referrerError) return null;
      return { phone: lead.value, isNew: false, origin: origin() };
    }
    const problems = validateNewLead(name.value, phone.value, email.value);
    for (const key of ["name", "phone", "email"]) showError(key, problems[key]);
    if (Object.keys(problems).length || referrerError) return null;
    return { phone: phone.value.trim(), name: name.value.trim(), email: email.value.trim(), isNew: true, origin: origin() };
  }

  function clearReadout(message, isError = false) {
    readBy.hidden = true;
    lines.replaceChildren();
    setText(status, message || "");
    status.classList.toggle("is-error", isError);
  }

  async function run(task) {
    if (busy) return;
    setBusy(true);
    clearReadout("");
    try {
      await task();
    } finally {
      setBusy(false);
    }
  }

  // leadPhone can differ from the typed phone when the email matched an existing lead.
  function afterNewLead(who, leadPhone) {
    if (!who.isNew) return;
    name.value = "";
    phone.value = "";
    email.value = "";
    referrer.value = "";
    if ([...lead.options].some(o => o.value === leadPhone)) {
      lead.value = leadPhone;
      newBox.hidden = true;
    } else {
      pendingSelect = leadPhone;
    }
    syncNote();
  }

  let pendingSelect = null;

  form.addEventListener("submit", e => {
    e.preventDefault();
    if (source === "web") return;
    const who = target();
    const message = text.value.trim();
    showError("text", message ? "" : "Type a message first.");
    if (!who || !message) return;
    run(async () => {
      const result = await onMessage({ ...who, source, text: message });
      if (result.error) { clearReadout(result.error, true); return; }
      text.value = "";
      updateCount();
      afterNewLead(who, result.leadPhone);
      showReadout(result);
    });
  });

  webButtons.forEach(button => button.addEventListener("click", () => {
    const who = target();
    if (!who) return;
    run(async () => {
      const result = await onWeb({ ...who, type: button.dataset.web, label: button.textContent });
      if (result.error) { clearReadout(result.error, true); return; }
      afterNewLead(who, result.leadPhone);
      clearReadout(`Wrote a web event: ${button.textContent.toLowerCase()}.`);
    });
  }));

  function showReadout({ readBy: reader, fellBack, fields, scoring }) {
    readBy.replaceChildren(el("span", null, `Read by: ${reader}`));
    if (fellBack) readBy.append(el("span", "readby-note", "(webhook unavailable)"));
    readBy.hidden = false;
    const shown = Object.entries(fields || {}).filter(([, value]) => value !== null && value !== false && value !== undefined && value !== "");
    lines.replaceChildren(...shown.map(([key, value], i) => {
      const line = el("li", "readout-line");
      line.style.setProperty("--i", i);
      if (scoring[key] === "positive") line.classList.add("is-positive");
      if (scoring[key] === "negative") line.classList.add("is-negative");
      line.append(el("span", null, key), el("span", "readout-value", formatValue(value)));
      return line;
    }));
    setText(status, shown.length ? "" : "Nothing specific was understood.");
    status.classList.remove("is-error");
  }

  toggle.addEventListener("click", () => setOpen(!body.classList.contains("console-open")));

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && body.classList.contains("console-open") && !e.defaultPrevented) {
      const inConsole = toggle.closest(".console").contains(document.activeElement);
      if (inConsole || !body.classList.contains("has-drawer")) {
        e.preventDefault();
        setOpen(false);
        toggle.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key !== "s" && e.key !== "S") return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (TYPING.has(document.activeElement && document.activeElement.tagName) || document.activeElement?.isContentEditable) return;
    e.preventDefault();
    setOpen(!body.classList.contains("console-open"));
  });

  options.forEach(option => option.addEventListener("click", () => setSource(option.dataset.source)));

  lead.addEventListener("change", () => {
    newBox.hidden = lead.value !== NEW_LEAD;
    showError("name", "");
    showError("phone", "");
    showError("email", "");
    syncNote();
    if (lead.value === NEW_LEAD) name.focus();
  });

  text.addEventListener("input", () => { updateCount(); if (text.value.trim()) showError("text", ""); });
  text.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.querySelectorAll("[data-sample]").forEach(link => link.addEventListener("click", () => {
    text.value = SAMPLES[Number(link.dataset.sample)];
    updateCount();
    showError("text", "");
    text.focus();
  }));

  function syncLeads(leads) {
    leadsByPhone = new Map(leads.map(l => [l.phone, l]));
    syncOptions(leads);
    syncNote();
  }

  function syncOptions(leads) {
    const sorted = [...leads].sort((a, b) => (a.name || a.phone).localeCompare(b.name || b.phone));
    const sig = sorted.map(l => `${l.phone}|${l.name}`).join("\n");
    if (sig === leadSig && !pendingSelect) return;
    const current = pendingSelect || lead.value;
    if (sig !== leadSig) {
      leadSig = sig;
      const items = sorted.map(l => {
        const option = el("option", null, l.name || l.phone);
        option.value = l.phone;
        return option;
      });
      const add = el("option", null, "New lead…");
      add.value = NEW_LEAD;
      lead.replaceChildren(...items, add);
    }
    if (current && [...lead.options].some(o => o.value === current)) {
      lead.value = current;
      if (pendingSelect === current) pendingSelect = null;
    }
    newBox.hidden = lead.value !== NEW_LEAD;
  }

  function syncPartners(rows) {
    partners = rows;
    syncOrigin();
  }

  function selectLead(phoneNumber) {
    if (busy || lead.value === NEW_LEAD) return;
    if ([...lead.options].some(o => o.value === phoneNumber)) lead.value = phoneNumber;
    syncNote();
  }

  cameFrom.replaceChildren(...Object.entries(SOURCE_NAMES).map(([value, label]) => new Option(label, value)));
  cameFrom.value = "unknown";
  cameFrom.addEventListener("change", syncOrigin);
  syncOrigin();
  setSource("whatsapp");
  updateCount();
  clearReadout("Send a message to see what the reader understood.");
  return { syncLeads, syncPartners, selectLead };
}
