/* What a field accepts while it is typed in: a phone takes digits, a PIN six digits, a GSTIN capital letters and
   digits, and so on. The server still checks everything again on save; this only stops mistakes early. */

const DIGITS = /\D/g;
const ALNUM = /[^0-9a-z]/gi;

/** [match on the field key, what is stripped, upper-case it, longest value]. First match wins. */
const RULES = [
  [/^(phone|mobile|contactPhone|clientPhone)$/i, /[^0-9+\-() ]/g, false, 20],
  [/^(pin|pincode)$/i, DIGITS, false, 6],
  [/^(gstin|clientGstin)$/i, ALNUM, true, 15],
  [/^pan$/i, ALNUM, true, 10],
  [/^bankIfsc$/i, ALNUM, true, 11],
  [/^bankAccount$/i, DIGITS, false, 18],
  [/^email$/i, /\s/g, false, 150],
  // Names of people, places and machines never hold angle brackets.
  [/^(name|requesterName|siteName|rsoName|companyName|designation|city|district|make|model|room|bankName|bankBranch|qualification|paidTo)$/i, /[<>]/g, false, null]
];

/**
 * A field marked data-chars="name" (a client's name, city, district) or "address" takes letters of any script, numbers,
 * spaces and a few marks only. Other fields keep the rules above, so a machine model can still hold a "+".
 */
const CHARS = {
  name: /[^\p{L}\p{M}\p{N} .,&'’()/-]/gu,
  address: /[^\p{L}\p{M}\p{N} .,&'’()/#:;\n-]/gu
};

/** The text a data-chars field may hold, given what was typed. Pure, so Node tests it. */
export const cleanChars = (kind, value) => String(value == null ? '' : value).replace(CHARS[kind], '').replace(/^\s+/, '');

/** The key a field goes by: its name, or the column it sits in inside a table or a contact row. */
export const keyOf = (el) => el.name || el.dataset.k || el.dataset.col || '';

/** The value a field may hold, given what was typed. Pure, so Node tests it. */
export function clean(key, value) {
  let text = String(value == null ? '' : value);
  const rule = RULES.find(([match]) => match.test(key));
  if (!rule) return text;
  const [, strip, upper, max] = rule;
  text = text.replace(strip, '');
  if (upper) text = text.toUpperCase();
  text = text.replace(/^\s+/, '');
  return max ? text.slice(0, max) : text;
}

/** A number field that has a minimum of 0 or more can't be negative or hold an exponent. */
export const blocksKey = (key, min) => min !== '' && Number(min) >= 0 && ['-', '+', 'e', 'E'].includes(key);

let installed = false;

export function inputRules(root = document) {
  if (installed) return;
  installed = true;
  root.addEventListener('keydown', (e) => {
    const el = e.target;
    if (el instanceof HTMLInputElement && el.type === 'number' && !e.ctrlKey && !e.metaKey && blocksKey(e.key, el.min)) e.preventDefault();
  });
  root.addEventListener('input', (e) => {
    const el = e.target;
    if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && CHARS[el.dataset.chars]) {
      setValue(el, cleanChars(el.dataset.chars, el.value));
      return;
    }
    if (!(el instanceof HTMLInputElement) || el.type === 'password' || el.type === 'number' || el.type === 'file') {
      if (el instanceof HTMLInputElement && el.type === 'number' && el.min !== '' && Number(el.min) >= 0 && Number(el.value) < 0) el.value = '';
      return;
    }
    const key = keyOf(el);
    if (!key) return;
    setValue(el, clean(key, el.value));
  });
}

/** Puts the cleaned text in the field, keeping the caret where it was. */
function setValue(el, after) {
  const before = el.value;
  if (after === before) return;
  const caret = el.selectionStart;
  el.value = after;
  try { if (caret != null) el.setSelectionRange(Math.max(0, caret - (before.length - after.length)), Math.max(0, caret - (before.length - after.length))); } catch { /* some input types have no caret */ }
}
