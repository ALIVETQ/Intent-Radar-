import { COUNTRIES, CITIES, UNIVERSITIES, PROPERTIES, propertiesIn, propertyById, fromPrice, fromOldPrice } from "./data.js";
import { $, mountChrome, propertyCard, wireSaveButtons, openEnquiry } from "./ui.js";
import { citySkyline, heroLayer, icon, loadPhotos } from "./art.js";
import { setupMotion, revealOnScroll } from "./motion.js";

mountChrome();
await loadPhotos();

/* ---------- Hero skyline: far, middle and near layers, each two identical panels for a seamless loop ---------- */

const SKY = [["far", 240], ["mid", 150], ["near", 90]];
const panel = ({ svg, spots }) => `<div class="sky-panel">${svg}${spots.map(s =>
  `<span class="sky-win" style="left:${s.left}%;top:${s.top}%;--tw:${s.duration}s;--td:${s.delay}s"></span>`).join("")}</div>`;
$("#hero-sky").insertAdjacentHTML("beforeend", SKY.map(([name, seconds]) => {
  const art = panel(heroLayer(name));
  return `<div class="sky-layer sky-${name}"><div class="sky-track" style="--speed:${seconds}s">${art}${art}</div></div>`;
}).join(""));

// The HTML already shows these numbers; this keeps them right if the data changes.
const listedCities = new Set(PROPERTIES.map(p => p.city));
const totals = [PROPERTIES.length, listedCities.size, Object.values(UNIVERSITIES).flat().length];
$("#stats").querySelectorAll("[data-count-to]").forEach((node, i) => {
  node.dataset.countTo = totals[i];
  node.textContent = totals[i];
  node.style.setProperty("--w", `${String(totals[i]).length}ch`);
});

setupMotion();

/* ---------- Country tabs and city cards ---------- */

const tabs = $("#country-tabs");
const grid = $("#city-grid");

function renderCities(countryId) {
  const country = COUNTRIES.find(c => c.id === countryId);
  grid.setAttribute("aria-labelledby", `tab-${countryId}`);
  grid.innerHTML = country.cities.map((slug, i) => {
    const city = CITIES[slug];
    const count = propertiesIn(slug).length;
    return `<div class="city-cell scroll-reveal"><a class="city-card${count ? "" : " is-empty"}" href="city.html?city=${slug}">
      ${citySkyline(slug, city.name)}
      <span class="city-name">${city.name}</span>
      <span class="city-tag label">${count ? `${count} homes` : "Coming soon"}</span>
    </a></div>`;
  }).join("");
  revealOnScroll(grid.children);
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
$("#trending").querySelectorAll(".card").forEach(card => card.classList.add("scroll-reveal"));
revealOnScroll($("#trending").children);

/* ---------- How it works and demo quotes ---------- */

$("#steps").innerHTML = [
  ["search", "Search near campus", "Type your city or university and see homes ranked by distance."],
  ["heart", "Save and compare", "Keep a shortlist, check room types and the full price breakdown."],
  ["chat", "Enquire in a minute", "Send one short form and an adviser calls you back."],
].map(([name, title, text], i) => `<li class="step scroll-reveal">${icon(name)}<p class="label">Step ${i + 1}</p><h3>${title}</h3><p>${text}</p></li>`).join("");

$("#quotes").innerHTML = [
  ["I picked a studio ten minutes from my lab and booked it from Pune.", "Riya S.", "MSc student, Manchester"],
  ["The price breakdown matched what I paid. No surprises at move-in.", "Tom A.", "First year, Leeds"],
  ["My dad liked seeing the deposit terms before we called anyone.", "Mei L.", "MA student, London"],
].map(([quote, name, role]) => `<li><figure class="quote"><blockquote>“${quote}”</blockquote>
  <figcaption><span class="avatar" aria-hidden="true">${name[0]}</span><span><strong>${name}</strong><br><span class="label">${role}</span></span></figcaption></figure></li>`).join("");
$("#quotes").querySelectorAll("li").forEach(li => li.classList.add("scroll-reveal"));
revealOnScroll([...$("#steps").children, ...$("#quotes").children]);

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
