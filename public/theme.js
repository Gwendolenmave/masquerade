import { COPY } from "./ui-copy.js";

const THEME_KEY = "masquerade-color-theme";
const root = document.documentElement;
const toggle = document.querySelector("#theme-toggle");
const label = document.querySelector("#theme-toggle-label");

function storedTheme() {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

function applyTheme(theme, persist = false) {
  const dark = theme === "dark";
  root.dataset.theme = dark ? "dark" : "light";
  toggle.setAttribute("aria-pressed", String(dark));
  toggle.setAttribute("aria-label", dark ? COPY.returnDaylight : COPY.enterNight);
  label.textContent = dark ? COPY.returnDaylight : COPY.enterNight;
  if (persist) {
    try { window.localStorage.setItem(THEME_KEY, root.dataset.theme); } catch { /* Theme persistence is optional. */ }
  }
}

const defaultTheme = root.dataset.defaultTheme === "dark" ? "dark" : "light";
applyTheme(storedTheme() || defaultTheme);
toggle.addEventListener("click", () => applyTheme(root.dataset.theme === "dark" ? "light" : "dark", true));
