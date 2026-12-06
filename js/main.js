import { getLeads, getEvents } from "./db.js";

const wordmark = document.querySelector(".wordmark");
const status = document.getElementById("status");
const leadCount = document.getElementById("lead-count");
const eventCount = document.getElementById("event-count");
const list = document.getElementById("lead-list");
const retry = document.getElementById("retry");

async function load() {
  status.textContent = "Loading leads";
  retry.hidden = true;
  try {
    const [leads, events] = await Promise.all([getLeads(), getEvents()]);
    list.replaceChildren(...leads.map(lead => {
      const li = document.createElement("li");
      li.textContent = lead.name || lead.phone;
      return li;
    }));
    leadCount.textContent = leads.length;
    eventCount.textContent = events.length;
    status.textContent = "";
    wordmark.classList.remove("is-offline");
  } catch (err) {
    status.textContent = `Could not reach the database (${err.message}). Check your connection and retry.`;
    retry.hidden = false;
    wordmark.classList.add("is-offline");
  }
}

retry.addEventListener("click", load);
load();
