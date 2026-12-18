import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountInWordsInr, invoiceTotals, rupees } from '../js/money.js';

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

test('live totals round halves up to the paisa, as the server does', () => {
  // 871330.125 and 121986.2175: both came out one paisa off when counted in decimals.
  assert.deepEqual(invoiceTotals([{ quantity: 19.65, unitPrice: 44342.5 }], 28, true),
    { taxable: 871330.13, cgst: 121986.22, sgst: 121986.22, igst: 0, roundOff: 0.43, total: 1115303 });
  assert.equal(invoiceTotals([{ quantity: '', unitPrice: '1e400' }], 18, true).total, 0);
});

test('invoice wording follows Swipe', () => {
  assert.equal(amountInWordsInr(25000), 'INR Twenty-Five Thousand Rupees Only.');
  assert.equal(amountInWordsInr(7080), 'INR Seven Thousand Eighty Rupees Only.');
  assert.equal(amountInWordsInr(1234567.5), 'INR Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven Rupees and Fifty Paise Only.');
});
