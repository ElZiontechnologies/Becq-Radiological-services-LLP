// Calls to the backend. Every non-GET request sends the CSRF token the backend issued in the XSRF-TOKEN cookie.

const readCookie = (name) => {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
};

async function csrfToken() {
  let token = readCookie('XSRF-TOKEN');
  if (!token) {
    const res = await fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (res.ok) token = (await res.json()).token;
  }
  return token;
}

/**
 * @param {string} path
 * @param {{method?: string, body?: unknown, raw?: Blob}} options  raw: send a file as the body (its type is the Content-Type)
 * @returns {Promise<{ok: boolean, status: number, data: any}>}
 */
export async function api(path, { method = 'GET', body, raw } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-XSRF-TOKEN'] = await csrfToken();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = raw.type;
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: raw || (body === undefined ? undefined : JSON.stringify(body))
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty body */ }
  return { ok: res.ok, status: res.status, data };
}

/** The message to show for a failed call. */
export function errorText(r, fallback = 'Something went wrong. Try again.') {
  const d = r && r.data;
  if (!d) return r && r.status === 0 ? "Can't reach the server." : fallback;
  const details = d.problems || d.fields;
  return details && details.length ? d.error + ': ' + details.join('; ') : (d.error || fallback);
}
