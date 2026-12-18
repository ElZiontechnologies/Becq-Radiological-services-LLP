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

/** A typed number in hundredths (paise, hundredths of a percent), as a whole number. */
const hundredths = (value) => {
  const n = Math.round(Number(value) * 100);
  return Number.isSafeInteger(n) ? BigInt(n) : 0n;
};

/** a / b rounded to a whole number, halves away from zero, as the server's HALF_UP. */
const divide = (a, b) => (a < 0n ? -((-a * 2n + b) / (b * 2n)) : (a * 2n + b) / (b * 2n));

/**
 * The same sums the server makes, for the live totals on the form. The server's figures are the ones saved. Counted in
 * whole paise, because decimals such as 871330.125 are not exact in JavaScript and can round to the wrong paisa.
 */
export function invoiceTotals(lines, gstRate, intraState) {
  const taxable = lines.reduce((sum, l) => sum
    + divide(hundredths(l.quantity) * hundredths(l.unitPrice) * (10000n - hundredths(l.discountPct)), 1000000n), 0n);
  const rate = hundredths(gstRate);
  const half = intraState ? divide(taxable * rate, 20000n) : 0n;
  const igst = intraState ? 0n : divide(taxable * rate, 10000n);
  const exact = taxable + half + half + igst;
  const total = divide(exact, 100n);
  const money = (paise) => Number(paise) / 100;
  return { taxable: money(taxable), cgst: money(half), sgst: money(half), igst: money(igst), roundOff: money(total * 100n - exact), total: Number(total) };
}
