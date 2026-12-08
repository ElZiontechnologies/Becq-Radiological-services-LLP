/* Sets light or dark before the page draws, so a dark-mode user never sees a white flash.
   A saved choice wins; with none, the device's own setting is followed. Kept tiny and outside the module
   bundle because it must run before the CSS paints. js/theme-mode.js owns the toggle. */
(function () {
  var saved = null;
  try { saved = localStorage.getItem('crm-theme'); } catch (_) { /* private mode: follow the device */ }
  var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
