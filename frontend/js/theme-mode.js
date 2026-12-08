/* Light / dark mode. public/theme-boot.js sets the first value before the page draws; this module flips it.
   A choice made with the toggle is saved in this browser; until then the device's own setting is followed,
   and followed live if the user changes it. */
import '../css/dark.css';

const KEY = 'crm-theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');

function saved() {
  try { return localStorage.getItem(KEY); } catch (_) { return null; }
}

export function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function apply(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
}

/** Switches to the other theme and remembers the choice. Returns the new theme. */
export function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch (_) { /* still switches for this visit */ }
  apply(next);
  return next;
}

/** The toggle button for the user card: a moon in light mode, a sun in dark mode. */
export function themeButton() {
  const dark = currentTheme() === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  const icon = dark
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
    : '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>';
  return `<button type="button" class="foot-theme" id="themeToggle" title="${label}" aria-label="${label}">` +
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></button>`;
}

// No saved choice yet: follow the device when its setting changes.
media.addEventListener('change', (e) => { if (!saved()) apply(e.matches ? 'dark' : 'light'); });
