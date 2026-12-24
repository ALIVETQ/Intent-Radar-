// Presenter view: the signed-in visitor's live Intent Radar score, toggled with the D key.
// Scoring is ../js/scoring.js, used as it is; nothing here decides points or buckets.

import { scoreLead } from "../js/scoring.js";
import { getLeadWithEvents, getAnonymousEvents, getPartners } from "../js/db.js";
import { currentVisitor, resetVisitor, consentChoice, visitorId } from "./tracker.js";

const REFRESH_MS = 4000;
const TYPING = new Set(["INPUT", "TEXTAREA", "SELECT"]);

let panel = null;
let timer = null;
let partners = [];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const signed = points => (points > 0 ? `+${points}` : `${points}`);

// One line on the anonymous browser ID: waiting, declined, anonymous with N events, or identified.
function identityLine(anonCount) {
  const choice = consentChoice();
  if (choice !== "accepted") {
    return choice === "declined" ? "Visitor declined tracking. No browser ID, no events." : "Waiting for the visitor to accept or decline tracking.";
  }
  const visitor = currentVisitor();
  if (visitor && visitor.mergedId && visitor.mergedId === visitorId()) {
    const merged = visitor.merged || 0;
    return `Identified as ${visitor.phone}, ${merged} ${merged === 1 ? "event" : "events"} merged`;
  }
  if (anonCount == null) return "Anonymous visitor, not yet identified";
  return `Anonymous visitor, ${anonCount} ${anonCount === 1 ? "event" : "events"}, not yet identified`;
}

function render(body, { lead, events, error, anonCount }) {
  body.replaceChildren();
  body.append(el("p", "label presenter-identity", identityLine(anonCount)));
  const visitor = currentVisitor();
  if (!visitor) {
    if (error) body.append(el("p", "presenter-error label", "Could not reach Intent Radar. Trying again in 4 seconds."));
    body.append(el("p", "muted", "Sign in or send an enquiry on the site as the student. Their live score appears here."));
    return;
  }
  body.append(el("p", "presenter-who", `${visitor.name} · ${visitor.phone}`));
  if (error) body.append(el("p", "presenter-error label", "Could not reach Intent Radar. Trying again in 4 seconds."));
  if (!lead) {
    if (!error) body.append(el("p", "muted", "No lead yet. It is created when sign-in reaches the database."));
    return;
  }

  const result = scoreLead(lead, events, new Date(), partners);
  const score = el("div", "presenter-score");
  score.dataset.bucket = result.bucket;
  score.append(el("strong", null, String(result.score)), el("span", "label", result.bucket));
  body.append(score, el("p", "label", `${events.length} events · stage ${result.stage.replace(/_/g, " ")}`));

  if (result.flags.length) {
    const flags = el("ul", "chips");
    for (const flag of result.flags) flags.append(el("li", flag === "urgent move-in" || flag === "reopened" ? "is-hot" : flag === "stopped / booked elsewhere" ? "is-stopped" : "", flag));
    body.append(flags);
  }

  body.append(el("p", "label presenter-heading", "Why this score"));
  const reasons = el("ul", "presenter-reasons");
  for (const line of result.breakdown) {
    const item = el("li");
    const points = el("span", `presenter-points${line.points < 0 ? " is-negative" : line.points === 0 ? " is-zero" : ""}`, signed(line.points));
    item.append(el("span", null, line.label), points);
    reasons.append(item);
  }
  body.append(reasons);

  body.append(el("p", "label presenter-heading", "Next best action"));
  body.append(el("p", "presenter-action", result.nextAction.title), el("p", "muted small", result.nextAction.detail));
  if (result.nextAction.suggestedMessage) body.append(el("p", "presenter-message", result.nextAction.suggestedMessage));
}

async function refresh() {
  if (!panel || panel.hidden) return;
  const body = panel.querySelector(".presenter-body");
  const visitor = currentVisitor();
  const id = visitorId();
  const merged = Boolean(visitor && id && visitor.mergedId === id);
  try {
    const [data, anon, partnerRows] = await Promise.all([
      visitor ? getLeadWithEvents(visitor.leadPhone || visitor.phone) : {},
      id && !merged ? getAnonymousEvents(id) : null,
      partners.length ? partners : getPartners().catch(() => []),
    ]);
    partners = partnerRows;
    render(body, { ...data, anonCount: anon ? anon.length : null });
  } catch {
    render(body, { error: true });
  }
  panel.querySelector(".presenter-updated").textContent = `Updated ${new Date().toLocaleTimeString("en-GB")}`;
}

function setOpen(open) {
  panel.hidden = !open;
  clearInterval(timer);
  if (open) {
    refresh();
    timer = setInterval(refresh, REFRESH_MS);
    panel.querySelector(".presenter-close").focus();
  }
}

export function setupPresenter() {
  panel = el("aside", "presenter on-dark");
  panel.id = "presenter";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Presenter view");
  panel.innerHTML = `
    <div class="presenter-head">
      <p class="label presenter-tag">Presenter view, not shown to students</p>
      <button class="icon-button presenter-close" type="button" aria-label="Close presenter view">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
    <div class="presenter-body" aria-live="polite"></div>
    <div class="presenter-foot">
      <p class="label presenter-updated"></p>
      <button class="link-button label" type="button" data-reset>Reset demo visitor</button>
    </div>`;
  document.body.append(panel);

  panel.querySelector(".presenter-close").addEventListener("click", () => setOpen(false));
  panel.querySelector("[data-reset]").addEventListener("click", () => {
    resetVisitor();
    document.querySelectorAll("[data-save][aria-pressed='true']").forEach(button => button.setAttribute("aria-pressed", "false"));
    refresh();
  });
  window.addEventListener("staynear:visitor", refresh);

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden && !document.querySelector("dialog[open]")) { setOpen(false); return; }
    if (event.key !== "d" && event.key !== "D") return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (TYPING.has(document.activeElement && document.activeElement.tagName) || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    setOpen(panel.hidden);
  });
}
