import { COUNTRIES, CITIES, UNIVERSITIES, PROPERTIES, propertiesIn, propertyById, fromPrice, fromOldPrice } from "./data.js";
import { $, mountChrome, propertyCard, wireSaveButtons, openEnquiry } from "./ui.js";
import { citySkyline, heroSkyline, icon, loadPhotos } from "./art.js";

mountChrome();
await loadPhotos();

$("#hero-sky").innerHTML = `
  <div class="layer" style="--speed:160s;opacity:.7">${heroSkyline("far")}</div>
  <div class="layer" style="--speed:90s">${heroSkyline("near")}</div>`;

const listedCities = new Set(PROPERTIES.map(p => p.city));
$("#stats").innerHTML = [
  `<strong>${PROPERTIES.length}</strong> demo homes`,
  `<strong>${listedCities.size}</strong> cities`,
  `<strong>${Object.values(UNIVERSITIES).flat().length}</strong> universities`,
  `Updated live`,
].map(s => `<li>${s}</li>`).join("");

/* ---------- Country tabs and city cards ---------- */

const tabs = $("#country-tabs");
const grid = $("#city-grid");

function renderCities(countryId) {
  const country = COUNTRIES.find(c => c.id === countryId);
  grid.setAttribute("aria-labelledby", `tab-${countryId}`);
  grid.innerHTML = country.cities.map((slug, i) => {
    const city = CITIES[slug];
    const count = propertiesIn(slug).length;
    return `<a class="city-card reveal${count ? "" : " is-empty"}" style="--i:${i}" href="city.html?city=${slug}">
      ${citySkyline(slug, city.name)}
      <span class="city-name">${city.name}</span>
      <span class="city-tag label">${count ? `${count} homes` : "Coming soon"}</span>
    </a>`;
  }).join("");
}

function selectTab(button, focus) {
  tabs.querySelectorAll("[role=tab]").forEach(tab => {
    const on = tab === button;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
  });
  if (focus) button.focus();
  renderCities(button.dataset.country);
}

tabs.innerHTML = COUNTRIES.map(c => `<button type="button" role="tab" id="tab-${c.id}" data-country="${c.id}"
  aria-controls="city-grid" aria-selected="false" tabindex="-1">${c.name}</button>`).join("");
tabs.addEventListener("click", event => {
  const tab = event.target.closest("[role=tab]");
  if (tab) selectTab(tab, false);
});
// Arrow keys move between tabs, as in a standard tab list.
tabs.addEventListener("keydown", event => {
  const all = [...tabs.querySelectorAll("[role=tab]")];
  const index = all.indexOf(document.activeElement);
  if (index < 0) return;
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (event.key === "Home") { event.preventDefault(); selectTab(all[0], true); }
  else if (event.key === "End") { event.preventDefault(); selectTab(all[all.length - 1], true); }
  else if (step) { event.preventDefault(); selectTab(all[(index + step + all.length) % all.length], true); }
});
selectTab(tabs.querySelector("[role=tab]"), false);

/* ---------- Trending: the most enquired homes ---------- */

const trending = [...PROPERTIES].sort((a, b) => b.enquiries - a.enquiries).slice(0, 4);
$("#trending").innerHTML = trending.map(p => {
  const [uni, miles] = Object.entries(p.distances).reduce((a, b) => (b[1] < a[1] ? b : a));
  return propertyCard(p, { price: fromPrice(p), oldPrice: fromOldPrice(p), near: `${miles} mi to ${uni}` });
}).join("");
$("#trending").addEventListener("click", event => {
  const enquire = event.target.closest("[data-enquire]");
  if (enquire) openEnquiry(propertyById(enquire.dataset.enquire), enquire);
});
wireSaveButtons($("#trending"), propertyById);

/* ---------- How it works and demo quotes ---------- */

$("#steps").innerHTML = [
  ["search", "Search near campus", "Type your city or university and see homes ranked by distance."],
  ["heart", "Save and compare", "Keep a shortlist, check room types and the full price breakdown."],
  ["chat", "Enquire in a minute", "Send one short form and an adviser calls you back."],
].map(([name, title, text], i) => `<li class="step reveal" style="--i:${i}">${icon(name)}<p class="label">Step ${i + 1}</p><h3>${title}</h3><p>${text}</p></li>`).join("");

$("#quotes").innerHTML = [
  ["I picked a studio ten minutes from my lab and booked it from Pune.", "Riya S.", "MSc student, Manchester"],
  ["The price breakdown matched what I paid. No surprises at move-in.", "Tom A.", "First year, Leeds"],
  ["My dad liked seeing the deposit terms before we called anyone.", "Mei L.", "MA student, London"],
].map(([quote, name, role]) => `<li><figure class="quote"><blockquote>“${quote}”</blockquote>
  <figcaption><span class="avatar" aria-hidden="true">${name[0]}</span><span><strong>${name}</strong><br><span class="label">${role}</span></span></figcaption></figure></li>`).join("");

/* ---------- Search ---------- */

const options = [
  ...Object.entries(CITIES).map(([slug, c]) => ({ label: c.name, url: `city.html?city=${slug}` })),
  ...Object.entries(UNIVERSITIES).flatMap(([slug, unis]) => unis.map(u => ({ label: u, url: `city.html?city=${slug}&uni=${encodeURIComponent(u)}` }))),
];
$("#search-options").innerHTML = options.map(o => `<option value="${o.label}"></option>`).join("");

$("#search").addEventListener("submit", event => {
  event.preventDefault();
  const query = $("#search-input").value.trim().toLowerCase();
  const message = $("#search-message");
  if (!query) { message.textContent = "Type a city or university, for example Leeds or UCL."; return; }
  const match = options.find(o => o.label.toLowerCase() === query) || options.find(o => o.label.toLowerCase().includes(query));
  if (match) location.href = match.url;
  else message.textContent = `No match for "${$("#search-input").value.trim()}". Try London, Birmingham, Manchester or Leeds.`;
});
