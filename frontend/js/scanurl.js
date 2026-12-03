/* Kept free of the page (no document) so it can be tested with node --test. */

/** The address a QR code opens: the public_base_url setting, or else the address this page was opened from. */
export const scanUrl = (base, path, id, origin = globalThis.location && globalThis.location.origin) =>
  `${String(base || origin).replace(/\/+$/, '')}/#${path}/${encodeURIComponent(id)}/scan`;
