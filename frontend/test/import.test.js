import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readXlsx } from '../js/xlsx.js';
import { bodyRows, guess, headingRow, score, toRecord } from '../js/import-match.js';
import { parseGrid } from '../js/cells.js';
import { CLIENT_IMPORT_FIELDS as CLIENT, EQUIPMENT_IMPORT_FIELDS } from '../js/import-fields.js';

const field = (key) => CLIENT.find((f) => f.key === key);

const demo = (name) => readFile(new URL(`../../docs/demo-import/${name}`, import.meta.url));

test('reads the demo clients workbook: title row skipped, headings found, numbers as text', async () => {
  const [sheet] = await readXlsx(await demo('BECQ-demo-clients.xlsx'));
  assert.equal(sheet.name, 'Hospital list');
  const at = headingRow(sheet.rows);
  assert.equal(at, 2, 'headings are in row 3, under the title');
  assert.equal(sheet.rows[at][1], 'Name of the Hospital');
  const rows = bodyRows(sheet.rows, at);
  assert.equal(rows.length, 12);
  assert.equal(rows[0].n, 4, 'first data row is sheet row 4');
  assert.equal(rows[0].cells[7], '636007');
  assert.equal(rows[0].cells[11], '9000010001');
});

test('matches the demo clients headings to our fields', async () => {
  const [sheet] = await readXlsx(await demo('BECQ-demo-clients.xlsx'));
  const headers = sheet.rows[headingRow(sheet.rows)];
  const got = Object.fromEntries(headers.map((h, i) => [h, guess(headers, CLIENT)[i].field]));
  assert.deepEqual(got, {
    'Sl. No.': '', 'Name of the Hospital': 'name', Category: 'type', 'Door No / Street': 'address', Town: 'city',
    'Dist.': 'district', State: 'state', PIN: 'pin', 'Hospital Phone': 'phone', 'E-mail ID': 'email',
    'Contact Person': 'contact', 'Contact No.': 'contactPhone', Remarks: ''
  });
});

test('reads real Excel dates and text dates in the machines workbook', async () => {
  const [sheet] = await readXlsx(await demo('BECQ-demo-machines.xlsx'));
  const at = headingRow(sheet.rows);
  const [first, second] = bodyRows(sheet.rows, at);
  assert.equal(first.cells[9], '2021-06-14');
  assert.equal(first.cells[10], '2025-09-18');
  assert.equal(second.cells[10], '22.11.2025');
});

test('matches the demo machines headings to our fields', async () => {
  const [sheet] = await readXlsx(await demo('BECQ-demo-machines.xlsx'));
  const headers = sheet.rows[headingRow(sheet.rows)];
  const got = Object.fromEntries(headers.map((h, i) => [h, guess(headers, EQUIPMENT_IMPORT_FIELDS)[i].field]));
  assert.deepEqual(got, {
    'S.No': '', Hospital: 'client', 'Equipment Type': 'modality', Manufacturer: 'make', Model: 'model',
    'Equip. Serial No': 'serial', 'Tube Sl No': 'tube', kVp: 'kvp', mA: 'ma', 'Installed On': 'installationDate',
    'Last QA Done': 'lastQa', 'AERB Licence No': 'licence', 'Room No': 'room', Remarks: ''
  });
});

test('remembered choices win over guesses, and a skip is remembered too', () => {
  const headers = ['Mobile', 'Town', 'Remarks'];
  const saved = { mobile: 'contactPhone', town: '' };
  assert.deepEqual(guess(headers, CLIENT, saved), [
    { field: 'contactPhone', how: 'saved' }, { field: '', how: 'saved' }, { field: '', how: '' }
  ]);
});

test('each field is guessed for one column only; the surer column wins', () => {
  const g = guess(['Hospital', 'Hospital Name'], CLIENT);
  assert.equal(g.filter((x) => x.field === 'name').length, 1);
});

test('row-number columns are never matched', () => {
  for (const h of ['Sl. No.', 'S.No', 'Sr No', 'No.']) assert.equal(score(h, { key: 'serial', label: 'Serial no.', aliases: ['serialno'] }), 0, h);
});

test('small spelling mistakes still match', () => {
  assert.ok(score('Pincod', field('pin')) >= 45);
  assert.ok(score('Adress', field('address')) >= 45);
});

test('toRecord uses our keys and joins two columns for one field', () => {
  assert.deepEqual(toRecord(['12 Main Rd', 'Near bus stand', 'Salem', ''], ['address', 'address', 'city', 'state']),
    { address: '12 Main Rd, Near bus stand', city: 'Salem' });
});

test('pasted cells become the same grid', () => {
  const grid = parseGrid('Name\tTown\nA Clinic\tSalem\n\n');
  assert.deepEqual(grid, [['Name', 'Town'], ['A Clinic', 'Salem']]);
});
