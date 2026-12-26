import { track, currentVisitor, signIn, signOut, sendEnquiry, consentChoice, setConsent } from "./tracker.js";
import { validateNewLead } from "../js/signal.js";
import { media, icon } from "./art.js";
import { setupPresenter } from "./presenter.js";
import { syncTheme } from "../js/theme.js";
import { CITIES, propertiesIn, propertyById } from "./data.js";

export { currentVisitor };
const SAVED_KEY = "staynear.saved";

export const $ = (selector, root = document) => root.querySelector(selector);
export const money = value => `£${value}`;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: keep going */ }
}

/* ---------- Saved properties ---------- */

export const isSaved = id => readJson(SAVED_KEY, []).includes(id);

export function heartButton(property) {
  const saved = isSaved(property.id);
  return `<button class="heart" type="button" data-save="${property.id}" aria-pressed="${saved}"
    aria-label="${saved ? "Remove" : "Save"} ${property.name}">${icon("heart")}</button>`;
}

/* ---------- Property card (listings and the home page) ---------- */

// ["Canal views", "Bike store"] reads as "Canal views, bike store".
const tagLine = tags => tags.map((t, i) => (i ? t[0].toLowerCase() + t.slice(1) : t)).join(", ");

export function propertyCard(property, { price, oldPrice, near }) {
  return `<li class="card">
    <div class="card-media">
      ${media(property, 0)}
      <p class="flags">${property.priceDrop ? `<span class="flag">Price drop</span>` : ""}${property.isNew ? `<span class="flag is-new">New</span>` : ""}</p>
      ${heartButton(property)}
    </div>
    <div class="card-body">
      <div class="card-top">
        <h3 class="card-title"><a href="property.html?id=${property.id}">${property.name}</a></h3>
        <span class="rating" role="img" aria-label="Rated ${property.rating} out of 5">${icon("star")}${property.rating}</span>
      </div>
      <p class="card-near">${icon("pin")}${near}</p>
      <p class="card-sub">${property.street}</p>
      <p class="card-sub">${tagLine(property.tags)}</p>
      <div class="card-foot">
        <p class="price-line"><span class="label">From <s>${money(oldPrice)}</s></span><span><strong>${money(price)}</strong> <span class="label">/wk</span></span></p>
        <button class="button button-outline" type="button" data-enquire="${property.id}">Enquire</button>
      </div>
    </div>
  </li>`;
}

/* ---------- Toasts ---------- */

export function toast(message) {
  let stack = $("#toasts");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "toasts";
    stack.className = "toasts";
    stack.setAttribute("aria-live", "polite");
    document.body.append(stack);
  }
  const item = document.createElement("p");
  item.className = "toast";
  item.textContent = message;
  stack.append(item);
  setTimeout(() => item.remove(), 3200);
}

// One delegated listener per page. Only turning a save ON is tracked.
export function wireSaveButtons(root, findProperty) {
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-save]");
    if (!button) return;
    const id = button.dataset.save;
    const saved = new Set(readJson(SAVED_KEY, []));
    const on = !saved.has(id);
    if (on) saved.add(id); else saved.delete(id);
    writeJson(SAVED_KEY, [...saved]);
    const property = findProperty(id);
    document.querySelectorAll(`[data-save="${id}"]`).forEach(other => {
      other.setAttribute("aria-pressed", String(on));
      other.classList.remove("pop");
      if (on) { void other.offsetWidth; other.classList.add("pop"); }
      const label = other.dataset.label;
      if (label) other.querySelector(".save-label").textContent = on ? "Saved" : "Save";
      other.setAttribute("aria-label", `${on ? "Remove" : "Save"} ${property ? property.name : "property"}`);
    });
    toast(on ? `Saved ${property ? property.name : "this home"} to your list` : "Removed from your list");
    if (on) track("room_saved", { property_id: id, city: property && property.city });
  });
}

/* ---------- Dialogs ---------- */

// Native modal dialogs block the page and close on Esc; this adds a Tab loop and focus return.
export function openDialog(dialog, opener) {
  dialog.showModal();
  const first = dialog.querySelector("[autofocus]") || dialog.querySelector("input, select, textarea") || dialog.querySelector("button");
  if (first) first.focus();
  dialog.addEventListener("close", () => { if (opener && opener.isConnected) opener.focus(); }, { once: true });
}

function trapFocus(dialog) {
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Tab") return;
    const items = [...dialog.querySelectorAll("button, input, select, textarea, [href]")].filter(el => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
}

export function makeDialog(id, title, bodyHtml) {
  const dialog = document.createElement("dialog");
  dialog.id = id;
  dialog.className = "dialog";
  dialog.setAttribute("aria-labelledby", `${id}-title`);
  dialog.innerHTML = `
    <div class="dialog-head">
      <h2 id="${id}-title">${title}</h2>
      <button class="icon-button" type="button" data-close aria-label="Close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
    <div class="dialog-body">${bodyHtml}</div>`;
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  trapFocus(dialog);
  document.body.append(dialog);
  return dialog;
}

function showError(input, message) {
  const error = document.getElementById(`${input.id}-error`);
  error.textContent = message || "";
  input.setAttribute("aria-invalid", message ? "true" : "false");
}

/* ---------- Visitor sign-in ---------- */

function renderAccount(slot) {
  const visitor = currentVisitor();
  slot.replaceChildren();
  if (!visitor) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-primary";
    button.textContent = "Sign in";
    button.addEventListener("click", () => openSignIn(button));
    slot.append(button);
    return;
  }
  const first = visitor.name.split(" ")[0];
  slot.innerHTML = `
    <button class="account-button" type="button" aria-expanded="false" aria-controls="account-menu">
      <span class="avatar" aria-hidden="true"></span><span class="account-name"></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
    </button>
    <div class="account-menu" id="account-menu" hidden>
      <p class="account-who"><b></b><span></span></p>
      <a class="menu-radar" href="../index.html" target="_blank" rel="noopener">Open Intent Radar</a>
      <button type="button" data-sign-out>Sign out</button>
    </div>`;
  const button = slot.querySelector(".account-button");
  const menu = slot.querySelector(".account-menu");
  button.setAttribute("aria-label", `Account: ${first}`);
  slot.querySelector(".avatar").textContent = [...first][0].toUpperCase();
  slot.querySelector(".account-name").textContent = first;
  slot.querySelector(".account-who b").textContent = visitor.name;
  slot.querySelector(".account-who span").textContent = visitor.phone;
  button.addEventListener("click", () => toggleAccountMenu(slot, menu.hidden));
  slot.querySelector("[data-sign-out]").addEventListener("click", () => {
    signOut();
    slot.querySelector("button").focus();
  });
}

function toggleAccountMenu(slot, open) {
  const menu = slot.querySelector(".account-menu");
  if (!menu) return;
  menu.hidden = !open;
  slot.querySelector(".account-button").setAttribute("aria-expanded", String(open));
}

// Closes on a click elsewhere, on Escape, and when focus moves on.
function setupAccountMenu(slot) {
  document.addEventListener("click", event => { if (!event.composedPath().includes(slot)) toggleAccountMenu(slot, false); });
  slot.addEventListener("focusout", event => { if (event.relatedTarget && !slot.contains(event.relatedTarget)) toggleAccountMenu(slot, false); });
  slot.addEventListener("keydown", event => {
    const menu = slot.querySelector(".account-menu");
    if (event.key !== "Escape" || !menu || menu.hidden) return;
    toggleAccountMenu(slot, false);
    slot.querySelector(".account-button").focus();
  });
}

// The city this page is about: the one listed, or the one the property is in.
function currentCity() {
  const params = new URLSearchParams(location.search);
  const property = propertyById(params.get("id"));
  return property ? property.city : params.get("city");
}

let signInDialog = null;

function openSignIn(opener) {
  if (!signInDialog) {
    signInDialog = makeDialog("sign-in", "Sign in", `
      <p class="muted">This is a demo. Your details create a test lead in Intent Radar.</p>
      <form class="form" novalidate>
        <label for="signin-name">Name</label>
        <input id="signin-name" name="name" autocomplete="name" required aria-describedby="signin-name-error">
        <p id="signin-name-error" class="field-error" role="alert"></p>
        <label for="signin-phone">Phone (international format)</label>
        <input id="signin-phone" name="phone" type="tel" autocomplete="tel" placeholder="+919812345678" required aria-describedby="signin-phone-error">
        <p id="signin-phone-error" class="field-error" role="alert"></p>
        <label for="signin-email">Email (optional)</label>
        <input id="signin-email" name="email" type="email" autocomplete="email" placeholder="you@example.com" aria-describedby="signin-email-error">
        <p id="signin-email-error" class="field-error" role="alert"></p>
        <button class="button button-primary" type="submit">Sign in</button>
      </form>`);
    const form = signInDialog.querySelector("form");
    form.addEventListener("submit", event => {
      event.preventDefault();
      const name = form.name.value.trim();
      const phone = form.phone.value.trim();
      const email = form.email.value.trim();
      const errors = validateNewLead(name, phone, email);
      for (const field of ["name", "phone", "email"]) showError(form[field], errors[field]);
      if (Object.keys(errors).length) return;
      signInDialog.close();
      signIn({ name, phone, email });
      toast(consentChoice() === "accepted"
        ? `Signed in as ${name.split(" ")[0]}. Your earlier browsing is now linked to you (demo).`
        : `Signed in as ${name.split(" ")[0]}.`);
    });
  }
  openDialog(signInDialog, opener);
}

/* ---------- Enquiry form (shared by the listings and detail pages) ---------- */

let enquiryDialog = null;

export function openEnquiry(property, opener) {
  if (!enquiryDialog) {
    enquiryDialog = makeDialog("enquiry", "Enquire about this property", `
      <p class="muted" id="enquiry-for"></p>
      <form class="form" novalidate>
        <label for="enquiry-name">Name</label>
        <input id="enquiry-name" name="name" autocomplete="name" required aria-describedby="enquiry-name-error">
        <p id="enquiry-name-error" class="field-error" role="alert"></p>
        <label for="enquiry-phone">Phone (international format)</label>
        <input id="enquiry-phone" name="phone" type="tel" autocomplete="tel" placeholder="+919812345678" required aria-describedby="enquiry-phone-error">
        <p id="enquiry-phone-error" class="field-error" role="alert"></p>
        <label for="enquiry-message">Message</label>
        <textarea id="enquiry-message" name="message" rows="4" maxlength="500" aria-describedby="enquiry-message-error"></textarea>
        <p id="enquiry-message-error" class="field-error" role="alert"></p>
        <button class="button button-primary" type="submit">Send enquiry</button>
      </form>
      <div class="done" hidden>
        <p class="done-title">Thanks, your enquiry is in.</p>
        <p class="muted">An adviser would call you back. This is a demo, so no one will.</p>
        <p class="label done-reader"></p>
        <button class="button button-outline" type="button" data-close-done>Close</button>
      </div>`);
    const form = enquiryDialog.querySelector("form");
    const done = enquiryDialog.querySelector(".done");
    enquiryDialog.querySelector("[data-close-done]").addEventListener("click", () => enquiryDialog.close());
    form.addEventListener("submit", event => {
      event.preventDefault();
      const name = form.name.value.trim();
      const phone = form.phone.value.trim();
      const message = form.message.value.trim();
      const errors = validateNewLead(name, phone);
      if (!message) errors.message = "Tell us what you are looking for.";
      for (const field of ["name", "phone", "message"]) showError(form[field], errors[field]);
      if (Object.keys(errors).length) return;
      submitEnquiry(form, done, { name, phone, message });
    });
  }
  const form = enquiryDialog.querySelector("form");
  const visitor = currentVisitor();
  form.hidden = false;
  enquiryDialog.querySelector(".done").hidden = true;
  form.reset();
  ["name", "phone", "message"].forEach(field => showError(form[field], ""));
  if (visitor) { form.name.value = visitor.name; form.phone.value = visitor.phone; }
  form.message.value = `Hi, I am interested in ${property.name}. Is a room available?`;
  enquiryDialog.querySelector("#enquiry-for").textContent = `${property.name}, ${property.street}`;
  openDialog(enquiryDialog, opener);
  track("enquiry_started", { property_id: property.id, city: property.city });
}

// The message is read like a WhatsApp message (Gemini through n8n, or the local rules).
async function submitEnquiry(form, done, { name, phone, message }) {
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  button.textContent = "Sending…";
  if (!currentVisitor()) signIn({ name, phone });
  try {
    const result = await sendEnquiry({ name, phone, text: message });
    const reader = { GEMINI: "Read by Gemini", "LOCAL RULES": "Read by the built-in reader" }[result.readBy] || "Saved, but not read yet";
    done.querySelector(".done-reader").textContent = `${reader}${result.fellBack ? " (n8n unavailable)" : ""}.`;
    toast(`Enquiry sent. ${reader}.`);
    form.hidden = true;
    done.hidden = false;
    done.querySelector("button").focus();
  } catch {
    toast("Could not send your enquiry right now. Please try again in a moment.");
  } finally {
    button.disabled = false;
    button.textContent = "Send enquiry";
  }
}

/* ---------- Tracking consent ---------- */

let consentBox = null;
let consentDismissed = false;

// Shown until the visitor chooses. Closing it without choosing hides it for this page only, and nothing is tracked.
function renderConsent() {
  const show = !consentChoice() && !consentDismissed;
  if (!show) {
    if (consentBox) consentBox.hidden = true;
    return;
  }
  if (!consentBox) {
    consentBox = document.createElement("section");
    consentBox.className = "consent";
    consentBox.setAttribute("aria-label", "Tracking choice");
    consentBox.innerHTML = `
      <p class="consent-text">This demo uses a cookie-free browser ID to remember your activity.</p>
      <div class="consent-actions">
        <button class="button button-primary" type="button" data-consent="accepted">Accept</button>
        <button class="button button-outline" type="button" data-consent="declined">Decline</button>
        <button class="icon-button consent-close" type="button" aria-label="Close without choosing">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>`;
    consentBox.addEventListener("click", event => {
      const choice = event.target.closest("[data-consent]");
      if (choice) {
        setConsent(choice.dataset.consent);
        toast(choice.dataset.consent === "accepted" ? "Thanks. Your activity on this demo is now remembered." : "Got it. Nothing on this demo is tracked.");
        return;
      }
      if (event.target.closest(".consent-close")) {
        consentDismissed = true;
        renderConsent();
      }
    });
    document.body.append(consentBox);
  }
  consentBox.hidden = false;
}

/* ---------- Page chrome ---------- */

export function mountChrome() {
  const header = $("#site-header");
  const cities = Object.entries(CITIES).filter(([slug]) => propertiesIn(slug).length);
  const here = currentCity();
  header.innerHTML = `
    <a class="skip" href="#main">Skip to content</a>
    <div class="header-inner">
      <a class="brand" href="index.html" aria-label="StayNear home">
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 27V14L16 5l11 9v13" fill="none" style="stroke: var(--accent)" stroke-width="2"/><path d="M11 27a5 5 0 0 1 10 0" fill="none" style="stroke: var(--ink)" stroke-width="2"/><circle cx="16" cy="16" r="2.2" style="fill: var(--accent)"/></svg>
        <span>stay<span class="brand-accent">near</span></span>
      </a>
      <span class="demo-tag" title="Demo site. All listings are made up.">Demo<span class="visually-hidden"> site. All listings are made up.</span></span>
      <nav class="site-nav" aria-label="Cities">${cities.map(([slug, c]) => `<a href="city.html?city=${slug}"${slug === here ? ' aria-current="page"' : ""}>${c.name}</a>`).join("")}</nav>
      <a class="radar-link" href="../index.html" target="_blank" rel="noopener" aria-label="Open Intent Radar (opens in a new tab)">Intent Radar<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16.5 7.5M9.5 7.5h7v7" /></svg></a>
      <div class="account" id="account"></div>
    </div>
    <p class="track-banner label" id="track-banner" hidden>Browsing anonymously. Sign in or send an enquiry to link this visit to you (demo)</p>`;
  const account = $("#account");
  const banner = $("#track-banner");
  const refresh = () => {
    renderAccount(account);
    banner.hidden = Boolean(currentVisitor()) || consentChoice() !== "accepted";
    renderConsent();
  };
  setupAccountMenu(account);
  refresh();
  window.addEventListener("staynear:visitor", refresh);
  window.addEventListener("staynear:note", event => toast(event.detail));
  setupPresenter();
  syncTheme();

  const footer = $("#site-footer");
  footer.innerHTML = `<div class="footer-inner">
      <p>StayNear is a made-up brand for a product demo. All listings are made up.</p>
      <ul class="footer-cities">${cities.map(([slug, c]) => `<li><a href="city.html?city=${slug}">${c.name}</a></li>`).join("")}</ul>
    </div>`;
}
