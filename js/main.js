import { getLeads, getEvents } from "./db.js";

const wordmark = document.querySelector(".wordmark");
const status = document.getElementById("status");
const errorBox = document.getElementById("load-error");
const errorText = document.getElementById("load-error-text");
const staleBox = document.getElementById("stale");
const staleText = document.getElementById("stale-text");
const leadCount = document.getElementById("lead-count");
const eventCount = document.getElementById("event-count");
const list = document.getElementById("lead-list");

let latestLoad = 0;
let lastGoodAt = null;

const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

function render(leads, events) {
  list.replaceChildren(...leads.map(lead => {
    const li = document.createElement("li");
    li.textContent = lead.name || lead.phone;
    return li;
  }));
  leadCount.textContent = leads.length;
  eventCount.textContent = events.length;
}

function showSuccess() {
  status.textContent = "";
  errorBox.hidden = true;
  staleBox.hidden = true;
  wordmark.classList.remove("is-offline");
}

function showFailure(err) {
  status.textContent = "";
  wordmark.classList.add("is-offline");
  if (lastGoodAt) {
    errorBox.hidden = true;
    staleText.textContent = `Could not refresh. Showing data from ${timeFormat.format(lastGoodAt)}.`;
    staleBox.hidden = false;
  } else {
    staleBox.hidden = true;
    errorText.textContent = `Could not reach the database (${err.message}). Check your connection and retry.`;
    errorBox.hidden = false;
  }
}

async function load() {
  const id = ++latestLoad;
  if (!lastGoodAt) status.textContent = "Loading leads";
  try {
    const [leads, events] = await Promise.all([getLeads(), getEvents()]);
    if (id !== latestLoad) return;
    render(leads, events);
    lastGoodAt = new Date();
    showSuccess();
  } catch (err) {
    if (id !== latestLoad) return;
    showFailure(err);
  }
}

document.querySelectorAll("[data-retry]").forEach(btn => btn.addEventListener("click", load));
load();
