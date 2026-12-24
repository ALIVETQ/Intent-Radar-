import { CITIES, propertyById, fromPrice } from "./data.js";
import { track } from "./tracker.js";
import { $, mountChrome, wireSaveButtons, isSaved, openEnquiry, openDialog, makeDialog, money } from "./ui.js";
import { media, mapArt, icon, amenities, loadPhotos } from "./art.js";

mountChrome();
await loadPhotos();

const BOOKING_WEEKS = 44;
const DEPOSIT = 250;
const WALK_MIN_PER_MILE = 20;
const CYCLE_MIN_PER_MILE = 6;
const DRIVE_MIN_PER_MILE = 4;
const MIN_DRIVE = 3;
const TILES = 4;

const property = propertyById(new URLSearchParams(location.search).get("id"));

if (!property) {
  $("#not-found").hidden = false;
  $("#crumb-property").textContent = "Not found";
} else {
  const city = CITIES[property.city];
  let room = property.rooms.find(r => r.price === fromPrice(property));

  document.title = `${property.name}, ${city.name} · StayNear`;
  document.body.classList.add("has-mobile-bar");
  $("#property").hidden = false;
  $("#crumb-city").textContent = city.name;
  $("#crumb-city").href = `city.html?city=${property.city}`;
  $("#crumb-property").textContent = property.name;
  $("#p-facts").textContent = `Rated ${property.rating} of 5${property.isNew ? " · New" : ""}`;
  $("#p-name").textContent = property.name;
  $("#p-street").textContent = property.street;
  $("#p-about").textContent = `${property.name} is a made-up student building used to demo StayNear. It has ${property.rooms.length} room types and sits ${Math.min(...Object.values(property.distances))} miles from the nearest university.`;

  /* Save */
  const saved = isSaved(property.id);
  $("#p-save-slot").innerHTML = `<button class="button button-outline save-button" type="button" data-save="${property.id}" data-label="1"
    aria-pressed="${saved}" aria-label="${saved ? "Remove" : "Save"} ${property.name}">${icon("heart")}<span class="save-label">${saved ? "Saved" : "Save"}</span></button>`;
  wireSaveButtons($("#p-save-slot"), propertyById);

  /* Gallery and lightbox */
  $("#p-gallery").innerHTML = Array.from({ length: TILES }, (_, i) => `<button type="button" class="tile tile-${i}" data-tile="${i}" aria-label="Open picture ${i + 1} of ${TILES}">
    ${media(property, i)}${i === TILES - 1 ? `<span class="tile-count label">${TILES} pictures</span>` : ""}</button>`).join("");

  const lightbox = makeDialog("lightbox", property.name, `
    <div class="lightbox-stage" id="lb-stage"></div>
    <div class="lightbox-nav">
      <button class="icon-button" type="button" id="lb-prev" aria-label="Previous picture">${icon("left")}</button>
      <p class="label" id="lb-count" aria-live="polite"></p>
      <button class="icon-button" type="button" id="lb-next" aria-label="Next picture">${icon("right")}</button>
    </div>`);
  lightbox.classList.add("lightbox");
  let shown = 0;
  const showTile = i => {
    shown = (i + TILES) % TILES;
    lightbox.querySelector("#lb-stage").innerHTML = media(property, shown);
    lightbox.querySelector("#lb-count").textContent = `Picture ${shown + 1} of ${TILES}`;
  };
  lightbox.querySelector("#lb-prev").addEventListener("click", () => showTile(shown - 1));
  lightbox.querySelector("#lb-next").addEventListener("click", () => showTile(shown + 1));
  lightbox.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") showTile(shown - 1);
    if (event.key === "ArrowRight") showTile(shown + 1);
  });
  $("#p-gallery").addEventListener("click", event => {
    const tile = event.target.closest("[data-tile]");
    if (!tile) return;
    showTile(Number(tile.dataset.tile));
    openDialog(lightbox, tile);
    lightbox.querySelector("#lb-next").focus();
  });

  /* Room types */
  $("#p-rooms").innerHTML = property.rooms.map((r, i) => `<li class="room-row">
    <div class="room-photo">${media(property, i + 1)}</div>
    <h3>${r.type}</h3>
    <p class="price-line"><span class="label">From <s>${money(r.oldPrice)}</s></span><span><strong>${money(r.price)}</strong> <span class="label">/wk</span></span></p>
    <button class="button button-outline" type="button" data-room="${i}"><span class="room-state">Select</span><span class="visually-hidden"> ${r.type}</span></button>
  </li>`).join("");
  $("#p-rooms").addEventListener("click", event => {
    const button = event.target.closest("[data-room]");
    if (!button) return;
    room = property.rooms[Number(button.dataset.room)];
    renderBooking();
  });

  /* Distance, map and travel times. Times are rough estimates from the distance in miles. */
  const universities = Object.entries(property.distances).sort((a, b) => a[1] - b[1]);
  const uniSelect = $("#p-university");
  for (const [name] of universities) uniSelect.add(new Option(name, name));
  function renderTimes() {
    const miles = property.distances[uniSelect.value];
    const walk = Math.round(miles * WALK_MIN_PER_MILE);
    const cycle = Math.max(2, Math.round(miles * CYCLE_MIN_PER_MILE));
    const drive = Math.max(MIN_DRIVE, Math.round(miles * DRIVE_MIN_PER_MILE));
    $("#p-map").innerHTML = mapArt(property, uniSelect.value, miles);
    $("#p-times").innerHTML = `<li>${icon("pin")}<strong>${miles} mi</strong></li><li>${icon("walk")}<strong>${walk} min</strong> walk</li><li>${icon("bike")}<strong>${cycle} min</strong> cycle</li><li>${icon("car")}<strong>${drive} min</strong> drive</li>`;
  }
  uniSelect.addEventListener("change", renderTimes);
  renderTimes();

  $("#p-amenities").innerHTML = amenities(property).map(([label, name]) => `<li>${icon(name)}<span>${label}</span></li>`).join("");

  /* Booking panel */
  function renderBooking() {
    $("#b-old").textContent = money(room.oldPrice);
    $("#b-price").textContent = money(room.price);
    $("#m-price").textContent = money(room.price);
    $("#b-room").textContent = `${room.type} selected`;
    $("#p-rooms").querySelectorAll("[data-room]").forEach((button, i) => {
      const on = property.rooms[i] === room;
      button.classList.toggle("is-selected", on);
      button.querySelector(".room-state").textContent = on ? "Selected" : "Select";
    });
    const rent = room.price * BOOKING_WEEKS;
    $("#b-breakdown").innerHTML = `<dl>
      <div><dt>${room.type}, ${money(room.price)} × ${BOOKING_WEEKS} weeks</dt><dd>${money(rent.toLocaleString("en-GB"))}</dd></div>
      <div><dt>Booking deposit, taken off your first payment</dt><dd>${money(DEPOSIT)}</dd></div>
      <div class="total"><dt>Total rent for the year</dt><dd>${money(rent.toLocaleString("en-GB"))}</dd></div>
    </dl><p class="muted small">Demo figures. Bills are ${property.tags.includes("Bills included") ? "included" : "not included"}.</p>`;
  }
  renderBooking();

  /* Room picker: opening it is a price view. */
  const picker = makeDialog("room-picker", "Choose a room type", `
    <form class="form" id="room-form">
      <fieldset class="room-options">
        <legend class="visually-hidden">Room type</legend>
        ${property.rooms.map((r, i) => `<label class="room-option">
          <input type="radio" name="room" value="${i}">
          <span class="room-option-name">${r.type}</span>
          <span class="price-line"><span class="label">From <s>${money(r.oldPrice)}</s></span><span><strong>${money(r.price)}</strong> <span class="label">/wk</span></span></span>
        </label>`).join("")}
      </fieldset>
      <button class="button button-primary" type="submit">Select room</button>
    </form>`);
  const roomForm = picker.querySelector("#room-form");
  roomForm.addEventListener("submit", event => {
    event.preventDefault();
    room = property.rooms[Number(roomForm.room.value)];
    renderBooking();
    picker.close();
  });
  $("#b-choose").addEventListener("click", event => {
    roomForm.room.value = String(property.rooms.indexOf(room));
    openDialog(picker, event.currentTarget);
    picker.querySelector("input:checked").focus();
    track("price_view", { property_id: property.id, via: "room_picker" });
  });

  /* Price breakdown: only opening it is a price view, not closing it. */
  $("#b-breakdown-toggle").addEventListener("click", event => {
    const button = event.currentTarget;
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    button.firstChild.textContent = open ? "Hide price breakdown " : "Show price breakdown ";
    $("#b-breakdown").hidden = !open;
    if (open) track("price_view", { property_id: property.id, via: "breakdown" });
  });

  $("#b-enquire").addEventListener("click", event => openEnquiry(property, event.currentTarget));
  $("#m-enquire").addEventListener("click", event => openEnquiry(property, event.currentTarget));

  $("#b-proof").innerHTML = `<strong>${property.enquiries}</strong> students enquired about this property`;

  track("listing_view", { property_id: property.id, city: property.city });
}
