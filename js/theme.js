// Light and dark theme, shared by Intent Radar and the StayNear demo site.
// A small inline script in each page's <head> sets data-theme on <html> before first paint;
// this module wires the toggle buttons and keeps every open tab in step.

const KEY = "theme";
const root = document.documentElement;
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function saved() {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export const currentTheme = () => (root.dataset.theme === "dark" ? "dark" : "light");

function syncButtons() {
  const dark = currentTheme() === "dark";
  for (const button of document.querySelectorAll("[data-theme-toggle]")) {
    button.setAttribute("aria-pressed", String(dark));
    const label = button.querySelector("[data-theme-label]");
    if (label) label.textContent = dark ? "Switch to light mode" : "Switch to dark mode";
  }
  // Browser chrome colour on phones follows the page background, and the favicon follows the theme.
  const css = getComputedStyle(root);
  const token = name => css.getPropertyValue(name).trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && token("--bg")) meta.setAttribute("content", token("--bg"));
  const icon = document.querySelector('link[rel="icon"]');
  if (icon && token("--panel")) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${token("--panel")}"/>`
      + `<g fill="none" stroke="${token("--accent")}" stroke-width="2"><circle cx="16" cy="16" r="13"/><circle cx="16" cy="16" r="8.5"/><circle cx="16" cy="16" r="4"/></g></svg>`;
    icon.setAttribute("type", "image/svg+xml");
    icon.setAttribute("href", `data:image/svg+xml,${encodeURIComponent(svg)}`);
  }
}

function apply(theme, animate) {
  if (theme === currentTheme()) { syncButtons(); return; }
  if (animate) {
    root.classList.add("theme-switching");
    setTimeout(() => root.classList.remove("theme-switching"), 250);
  }
  root.dataset.theme = theme;
  syncButtons();
}

let wired = false;

// Call after the toggle buttons are in the page. Safe to call more than once.
export function initTheme() {
  syncButtons();
  if (wired) return;
  wired = true;

  document.addEventListener("click", event => {
    const button = event.target.closest("[data-theme-toggle]");
    if (!button) return;
    const next = currentTheme() === "dark" ? "light" : "dark";
    try { localStorage.setItem(KEY, next); } catch { /* private mode: the choice lasts for this page only */ }
    apply(next, true);
  });

  // Until the user picks a theme, follow the system setting as it changes.
  systemDark.addEventListener("change", event => {
    if (!saved()) apply(event.matches ? "dark" : "light", true);
  });

  // The board and the demo site share this origin, so a choice made in one tab reaches the other.
  window.addEventListener("storage", event => {
    if (event.key === KEY && (event.newValue === "light" || event.newValue === "dark")) apply(event.newValue, true);
  });
}
