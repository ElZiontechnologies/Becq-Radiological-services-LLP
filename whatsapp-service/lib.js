// Small helpers kept apart from the WhatsApp session so they can be tested without starting Chrome.

/** A WhatsApp chat id from a mobile number: Indian 10-digit numbers get 91 in front. Null when it is not a number. */
export function chatId(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = '91' + digits;
  return digits.length >= 11 && digits.length <= 15 ? `${digits}@c.us` : null;
}

/** Constant-time comparison of the token the caller sent with the expected one. */
export function sameToken(given, expected, timingSafeEqual) {
  if (typeof given !== 'string' || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reads a JSON request body of at most `limit` bytes. */
export function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('Request too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (_) { reject(new Error('Not valid JSON')); }
    });
    req.on('error', reject);
  });
}
