import { CITIES, COUNTRIES, UNIVERSITIES, ROOM_TYPES, propertiesIn, propertyById, fromPrice, fromOldPrice } from "./data.js";
import { $, mountChrome, propertyCard, wireSaveButtons, openEnquiry, money } from "./ui.js";
import { emptyArt, loadPhotos } from "./art.js";

const SKELETON_MS = 220;

mountChrome();
await loadPhotos();
$("#empty-art").innerHTML = emptyArt();

const params = new URLSearchParams(location.search);
const slug = CITIES[params.get("city")] ? params.get("city") : "birmingham";
const city = CITIES[slug];
const country = COUNTRIES.find(c => c.id === city.country);
const all = propertiesIn(slug);

document.title = `Student rooms in ${city.name} · StayNear`;
$("#city-title").textContent = `Student rooms in ${city.name}`;
$("#crumb-city").textContent = city.name;
$("#crumb-country").textContent = country.name;

const form = $("#filter-form");
const priceInput = $("#f-price");
const priceOut = $("#f-price-out");

// Filter options come from this city's data only.
for (const uni of UNIVERSITIES[slug] || []) form.university.add(new Option(uni, uni));
for (const type of ROOM_TYPES) form.room.add(new Option(type, type));
const prices = all.flatMap(p => p.rooms.map(r => r.price));
const minPrice = prices.length ? Math.floor(Math.min(...prices) / 5) * 5 : 0;
const maxPrice = prices.length ? Math.ceil(Math.max(...prices) / 5) * 5 : 0;
priceInput.min = minPrice;
priceInput.max = maxPrice;
priceInput.value = maxPrice;
if (params.get("uni") && (UNIVERSITIES[slug] || []).includes(params.get("uni"))) form.university.value = params.get("uni");
if (!all.length) form.querySelectorAll("input, select, button").forEach(el => { el.disabled = true; });

// The card shows the price of the chosen room type, or the cheapest room.
function shownPrice(property, roomType) {
  const room = roomType && property.rooms.find(r => r.type === roomType);
  return room ? { price: room.price, oldPrice: room.oldPrice } : { price: fromPrice(property), oldPrice: fromOldPrice(property) };
}

function nearest(property, university) {
  const entries = Object.entries(property.distances);
  const [name, miles] = university && property.distances[university] != null
    ? [university, property.distances[university]]
    : entries.reduce((a, b) => (b[1] < a[1] ? b : a));
  return `${miles} mi to ${name}`;
}

function card(property, filters) {
  return propertyCard(property, { ...shownPrice(property, filters.room), near: nearest(property, filters.university) });
}

const skeleton = count => Array.from({ length: Math.max(1, count) }, () => `<li class="card skeleton-card" aria-hidden="true">
  <div class="card-media"></div>
  <div class="card-body"><span class="skeleton-line"></span><span class="skeleton-line w60"></span><span class="skeleton-line w40"></span></div>
</li>`).join("");

function readFilters() {
  return {
    university: form.university.value,
    room: form.room.value,
    maxPrice: Number(priceInput.value),
    moveIn: form.movein.value,
    isNew: form.isNew.checked,
    sort: $("#sort").value,
  };
}

let skeletonTimer = null;

// The first paint is immediate; later filter changes show a short skeleton of the same size, so nothing jumps.
function render(withSkeleton = false) {
  const f = readFilters();
  priceOut.textContent = money(f.maxPrice);
  const span = Number(priceInput.max) - Number(priceInput.min) || 1;
  priceInput.style.setProperty("--fill", `${((f.maxPrice - Number(priceInput.min)) / span) * 100}%`);
  let list = all.filter(p =>
    (!f.university || p.distances[f.university] != null)
    && (!f.room || p.rooms.some(r => r.type === f.room))
    && shownPrice(p, f.room).price <= f.maxPrice
    && (!f.moveIn || p.availableFrom <= f.moveIn)
    && (!f.isNew || p.isNew));

  const sorters = {
    recommended: (a, b) => b.enquiries - a.enquiries,
    "price-asc": (a, b) => shownPrice(a, f.room).price - shownPrice(b, f.room).price,
    "price-desc": (a, b) => shownPrice(b, f.room).price - shownPrice(a, f.room).price,
    rating: (a, b) => b.rating - a.rating,
  };
  list = [...list].sort((a, b) => sorters[f.sort](a, b) || a.name.localeCompare(b.name));

  $("#result-count").textContent = all.length
    ? `${list.length} of ${all.length} ${all.length === 1 ? "home" : "homes"}`
    : "No demo listings in this city yet";
  clearTimeout(skeletonTimer);
  const paint = () => {
    $("#cards").innerHTML = list.map(p => card(p, f)).join("");
    $("#empty").hidden = list.length > 0;
  };
  if (withSkeleton && list.length) {
    $("#empty").hidden = true;
    $("#cards").innerHTML = skeleton(list.length);
    skeletonTimer = setTimeout(paint, SKELETON_MS);
  } else {
    paint();
  }
  if (!all.length) {
    $("#empty-title").textContent = `No demo listings in ${city.name} yet.`;
    $("#empty-text").innerHTML = `Try <a href="city.html?city=london">London</a>, <a href="city.html?city=birmingham">Birmingham</a>, <a href="city.html?city=manchester">Manchester</a> or <a href="city.html?city=leeds">Leeds</a>.`;
  }
}

// The slider repaints live while dragging; every settled change shows the skeleton.
priceInput.addEventListener("input", () => render(false));
form.addEventListener("change", () => render(true));
// "reset" fires before the fields reset, so render on the next frame; the price slider goes back to its maximum.
form.addEventListener("reset", () => requestAnimationFrame(() => { priceInput.value = maxPrice; render(true); }));
$("#sort").addEventListener("change", () => render(true));

document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
  $("#cards").dataset.view = button.dataset.view;
}));

/* On phones the filters open as a bottom sheet. */
const toggle = $("#filter-toggle");
function setSheet(open) {
  toggle.setAttribute("aria-expanded", String(open));
  $("#filters").classList.toggle("is-open", open);
  $("#sheet-scrim").hidden = !open;
  if (open) $("#f-university").focus();
  else toggle.focus();
}
toggle.addEventListener("click", () => setSheet(toggle.getAttribute("aria-expanded") !== "true"));
$("#filters-close").addEventListener("click", () => setSheet(false));
$("#sheet-scrim").addEventListener("click", () => setSheet(false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && toggle.getAttribute("aria-expanded") === "true" && !document.querySelector("dialog[open]")) setSheet(false);
});

$("#cards").addEventListener("click", event => {
  const enquire = event.target.closest("[data-enquire]");
  if (enquire) openEnquiry(propertyById(enquire.dataset.enquire), enquire);
});
wireSaveButtons($("#cards"), propertyById);

render();
