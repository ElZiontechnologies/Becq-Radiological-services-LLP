/** A typed number with at most 3 decimals: more typed digits are dropped, a pasted number is rounded. Other text is left as it is. */
export function threeDecimals(text, pasted = false) {
  const m = /^(\s*[\d,]*\.\d{3})\d+\s*$/.exec(text);
  if (!m) return text;
  return pasted ? String(Number(Number(text.replace(/,/g, '')).toFixed(3))) : m[1];
}
