import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords, amountInWordsInr, invoiceTotals, rupees } from '../js/money.js';

test('amount in words uses lakh and crore', () => {
  assert.equal(amountInWords(18290), 'Rupees Eighteen Thousand Two Hundred Ninety Only');
  assert.equal(amountInWords(7080), 'Rupees Seven Thousand Eighty Only');
  assert.equal(amountInWords(1234567), 'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Only');
  assert.equal(amountInWords(25000000), 'Rupees Two Crore Fifty Lakh Only');
  assert.equal(amountInWords(100.5), 'Rupees One Hundred and Fifty Paise Only');
  assert.equal(amountInWords(0), 'Rupees Zero Only');
  assert.equal(amountInWords(11), 'Rupees Eleven Only');
});

test('rupees are grouped the Indian way', () => {
  assert.equal(rupees(1234567.5), '₹12,34,567.50');
  assert.equal(rupees(999), '₹999.00');
  assert.equal(rupees(100000), '₹1,00,000.00');
  assert.equal(rupees(-0.47), '−₹0.47');
});

test('live totals match the server for the same lines', () => {
  // Same cases as InvoiceMathTest on the server.
  assert.deepEqual(invoiceTotals([{ quantity: 2, unitPrice: 6000 }, { quantity: 1, unitPrice: 3500 }], 18, true),
    { taxable: 15500, cgst: 1395, sgst: 1395, igst: 0, roundOff: 0, total: 18290 });
  assert.equal(invoiceTotals([{ quantity: 4, unitPrice: 3200 }], 18, false).total, 15104);
  const discounted = invoiceTotals([{ quantity: 1, unitPrice: 4999.99, discountPct: 10 }], 18, true);
  assert.equal(discounted.taxable, 4499.99);
  assert.equal(discounted.total, 5310);
  assert.equal(discounted.roundOff, 0.01);
  assert.equal(invoiceTotals([{ quantity: 1, unitPrice: 100.4 }], 18, false).roundOff, -0.47);
});

test('invoice wording follows Swipe', () => {
  assert.equal(amountInWordsInr(25000), 'INR Twenty-Five Thousand Rupees Only.');
  assert.equal(amountInWordsInr(7080), 'INR Seven Thousand Eighty Rupees Only.');
  assert.equal(amountInWordsInr(1234567.5), 'INR Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven Rupees and Fifty Paise Only.');
});
