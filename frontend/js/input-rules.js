/* What a field accepts while it is typed in: a person's name or a city takes letters only, a phone, PIN or account
   number digits only, a GSTIN capital letters and digits, and free text (a hospital's name, a serial number, notes)
   anything. Only what is typed or pasted is checked: a saved value is never stripped, so editing an old record loses
   nothing. The server still checks everything again on save; this only stops mistakes early. */

const DIGITS = /\D/g;
const ALNUM = /[^0-9a-z]/gi;
/** People: letters (any script), spaces and the marks names use: "Dr. K. O'Neil-Raj". */
const PERSON = /[^\p{L}\p{M} .'-]/gu;
/** Places: letters, spaces, dot, hyphen, apostrophe, brackets: "R.S. Puram", "Tiruchirappalli (Trichy)". */
const PLACE = /[^\p{L}\p{M} .'()-]/gu;
/** Titles and degrees: letters and the punctuation they use: "M.Sc. (Medical Physics), RSO". No digits. */
const WORDS = /[^\p{L}\p{M} .,'&()/-]/gu;

/** [rule, match on the field key, what is stripped, upper- or lower-case it, longest value]. First match wins. */
const RULES = [
  ['phone', /^(phone|mobile|contactPhone|clientPhone|companyPhone|waTo)$/i, /[^0-9+\-() ]/g, false, 20],
  ['digits', /^(pin|pincode)$/i, DIGITS, false, 6],
  ['digits', /^(digits|bankAccount|sacCode)$/i, DIGITS, false, null],
  ['taxid', /^(gstin|clientGstin)$/i, ALNUM, true, 15],
  ['taxid', /^pan$/i, ALNUM, true, 10],
  ['taxid', /^bankIfsc$/i, ALNUM, true, 11],
  ['prefix', /^(ulrPrefix|qaPrefix)$/i, /[^0-9a-z/-]/gi, true, null],
  ['email', /^(email|companyEmail|contactEmail|mailTo)$/i, /\s/g, false, 150],
  ['url', /^(website|companyWebsite|publicBaseUrl|link)$/i, /\s/g, false, null],
  ['username', /^(newUsername|loginUsername)$/i, /[^a-z0-9._-]/g, 'lower', 64],
  ['upi', /^upiId$/i, /[^0-9a-z._@-]/gi, false, null],
  ['person', /^(person|rsoName|contactName|signatoryName)$/i, PERSON, false, null],
  ['place', /^(city|district|state)$/i, PLACE, false, null],
  ['words', /^(designation|contactDesignation|signatoryDesignation|signatoryTitle|qualification|bankName)$/i, WORDS, false, null],
  // Names that may hold digits (a hospital, a folder, a machine) only never hold angle brackets.
  ['text', /^(name|requesterName|siteName|companyName|make|model|room|bankBranch|paidTo)$/i, /[<>]/g, false, null]
];

/**
 * A field marked data-chars="name" (a client's name, city, district) or "address" takes letters of any script, numbers,
 * spaces and a few marks only, on top of any rule its key has above (the stricter wins: a client's city is "name"
 * characters and also a place, so no digits). Other fields keep the rules above, so a machine model can still hold a "+".
 */
const CHARS = {
  name: /[^\p{L}\p{M}\p{N} .,&'’()/-]/gu,
  address: /[^\p{L}\p{M}\p{N} .,&'’()/#:;\n-]/gu
};

/** The text a data-chars field may hold, given what was typed. Pure, so Node tests it. */
export const cleanChars = (kind, value) => String(value == null ? '' : value).replace(CHARS[kind], '').replace(/^\s+/, '');

/**
 * The key a field goes by: an explicit data-rule (a person's "name" is data-rule="person", a hospital's is not), else
 * its name or the column it sits in; a field with no rule of its own that asks for a numeric or phone keypad is digits
 * or a phone.
 */
export function keyOf(el) {
  const key = (el.dataset && el.dataset.rule) || el.name || (el.dataset && (el.dataset.k || el.dataset.col)) || '';
  if (RULES.some(([, match]) => match.test(key))) return key;
  if (el.inputMode === 'numeric') return 'digits';
  if (el.inputMode === 'tel') return 'phone';
  return key;
}
const ruleFor = (key) => RULES.find(([, match]) => match.test(key));
/** The data-chars kind a field carries, when it is one this file knows. */
const charsOf = (el) => (el.dataset && CHARS[el.dataset.chars] ? el.dataset.chars : '');
/** A piece of typed text with what a data-chars field refuses taken out (a space typed mid-word stays). */
const charsPart = (kind, text, atStart) => { const out = String(text).replace(CHARS[kind], ''); return atStart ? out.replace(/^\s+/, '') : out; };

/** A piece of typed or pasted text with what the field refuses taken out. */
export function cleanPart(key, text, atStart = false) {
  const rule = ruleFor(key);
  let out = String(text == null ? '' : text);
  if (!rule) return out;
  const [, , strip, cased] = rule;
  if (cased === 'lower') out = out.toLowerCase();
  strip.lastIndex = 0;
  out = out.replace(strip, '');
  if (cased === true) out = out.toUpperCase();
  return atStart ? out.replace(/^\s+/, '') : out;
}

/** The whole value a field may hold, given what was typed. Pure, so Node tests it. */
export function clean(key, value) {
  const rule = ruleFor(key);
  const text = cleanPart(key, value, true);
  return rule && rule[4] ? text.slice(0, rule[4]) : text;
}

/** A number field that has a minimum of 0 or more can't be negative or hold an exponent. */
export const blocksKey = (key, min) => min !== '' && Number(min) >= 0 && ['-', '+', 'e', 'E'].includes(key);

const guarded = (el) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
  !['password', 'number', 'file', 'checkbox', 'radio', 'date', 'hidden'].includes(el.type) && !el.readOnly;
const hasCaret = (el) => { try { return el.selectionStart != null; } catch { return false; } };

let installed = false;

export function inputRules(root = document) {
  if (installed) return;
  installed = true;
  root.addEventListener('keydown', (e) => {
    const el = e.target;
    if (el instanceof HTMLInputElement && el.type === 'number' && !e.ctrlKey && !e.metaKey && blocksKey(e.key, el.min)) e.preventDefault();
  });

  // Typing, pasting and dropping: only the new text is checked, and what is refused never reaches the field.
  root.addEventListener('beforeinput', (e) => {
    const el = e.target;
    if (!guarded(el) || !hasCaret(el) || !/^insert/.test(e.inputType) || e.isComposing) return;
    const key = keyOf(el);
    const chars = charsOf(el);
    if (!ruleFor(key) && !chars) return;
    const text = e.data ?? (e.dataTransfer ? e.dataTransfer.getData('text/plain') : null);
    if (text == null || text === '') return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    let fixed = cleanPart(key, text, start === 0);
    if (chars) fixed = charsPart(chars, fixed, start === 0);
    if (fixed === text) return;
    e.preventDefault();
    const room = el.maxLength > 0 ? el.maxLength - (el.value.length - (end - start)) : Infinity;
    fixed = fixed.slice(0, Math.max(0, room));
    if (!fixed) return;
    el.setRangeText(fixed, start, end, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: fixed }));
  });

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el instanceof HTMLInputElement && el.type === 'number') {
      if (el.min !== '' && Number(el.min) >= 0 && Number(el.value) < 0) el.value = '';      return;
    }
    // Fields with no caret (an email box) and autofill or IME text that came in without a cancellable beforeinput.
    if (!guarded(el) || e.isComposing || (hasCaret(el) && e.inputType && e.inputType !== 'insertReplacementText')) return;
    const key = keyOf(el);
    const chars = charsOf(el);
    if (!ruleFor(key) && !chars) return;
    let after = clean(key, el.value);
    if (chars) after = cleanChars(chars, after);
    setValue(el, after);  });
}

/** Puts the cleaned text in the field, keeping the caret where it was. */
function setValue(el, after) {
  const before = el.value;
  if (after === before) return;
  const caret = el.selectionStart;
  el.value = after;
  try { if (caret != null) el.setSelectionRange(Math.max(0, caret - (before.length - after.length)), Math.max(0, caret - (before.length - after.length))); } catch { /* some input types have no caret */ }
}
