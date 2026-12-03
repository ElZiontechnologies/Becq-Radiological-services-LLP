/* Rupee amounts for Accounts: Indian digit grouping and amount in words. No document, so Node tests it. */

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

/** 0–99 in words. */
const twoDigits = (n) => n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`;

/** 0–999 in words. */
const threeDigits = (n) => {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  return [hundred ? `${ONES[hundred]} Hundred` : '', rest ? twoDigits(rest) : ''].filter(Boolean).join(' ');
};

/** A whole number of rupees in words, in crore, lakh and thousand. */
function wholeInWords(n) {
  if (n === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${wholeInWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  return parts.join(' ');
}

/** 18290.5 → "Rupees Eighteen Thousand Two Hundred Ninety and Fifty Paise Only". */
export function amountInWords(value) {
  const paiseTotal = Math.round(Math.abs(Number(value) || 0) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  return `Rupees ${wholeInWords(rupees)}${paise ? ` and ${twoDigits(paise)} Paise` : ''} Only`;
}

/** Swipe's wording on invoices: 25000 → "INR Twenty-Five Thousand Rupees Only." */
export function amountInWordsInr(value) {
  const paiseTotal = Math.round(Math.abs(Number(value) || 0) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  const hyphen = (words) => words.replace(/\b(Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety) (One|Two|Three|Four|Five|Six|Seven|Eight|Nine)\b/g, '$1-$2');
  return `INR ${hyphen(wholeInWords(rupees))} Rupees${paise ? ` and ${hyphen(twoDigits(paise))} Paise` : ''} Only.`;
}

/** 1234567.5 → "₹12,34,567.50": Indian grouping, always two decimals. */
export function rupees(value) {
  const n = Number(value) || 0;
  const [whole, fraction] = Math.abs(n).toFixed(2).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${n < 0 ? '−' : ''}₹${grouped}.${fraction}`;
}

/** The same sums the server makes, for the live totals on the form. The server's figures are the ones saved. */
export function invoiceTotals(lines, gstRate, intraState) {
  const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const taxable = r2(lines.reduce((sum, l) => sum + r2((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (100 - (Number(l.discountPct) || 0)) / 100), 0));
  const rate = Number(gstRate) || 0;
  const half = intraState ? r2(taxable * rate / 200) : 0;
  const igst = intraState ? 0 : r2(taxable * rate / 100);
  const exact = r2(taxable + half + half + igst);
  const total = Math.round(exact);
  return { taxable, cgst: half, sgst: half, igst, roundOff: r2(total - exact), total };
}
