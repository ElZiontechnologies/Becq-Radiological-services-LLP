import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readXlsx } from '../js/xlsx.js';
import { bestSheet, bodyRows, guess, headingRow, missingFields, newColumns, ownField, related, score, toRecord } from '../js/import-match.js';
import { parseGrid } from '../js/cells.js';
import { CLIENT_IMPORT_FIELDS as CLIENT, CREDENTIAL_IMPORT_FIELDS as LOGIN, EQUIPMENT_IMPORT_FIELDS, ULR_IMPORT_FIELDS as ULR } from '../js/import-fields.js';

const field = (key) => CLIENT.find((f) => f.key === key);

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url));

test('reads a clients workbook: title row skipped, headings found, numbers as text', async () => {
  const [sheet] = await readXlsx(await fixture('import-clients.xlsx'));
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

test('matches the clients workbook headings to our fields', async () => {
  const [sheet] = await readXlsx(await fixture('import-clients.xlsx'));
  const headers = sheet.rows[headingRow(sheet.rows)];
  const got = Object.fromEntries(headers.map((h, i) => [h, guess(headers, CLIENT)[i].field]));
  assert.deepEqual(got, {
    'Sl. No.': '', 'Name of the Hospital': 'name', Category: 'type', 'Door No / Street': 'address', Town: 'city',
    'Dist.': 'district', State: 'state', PIN: 'pin', 'Hospital Phone': 'phone', 'E-mail ID': 'email',
    'Contact Person': 'contact', 'Contact No.': 'contactPhone', Remarks: ''
  });
});

test('reads real Excel dates and text dates in the machines workbook', async () => {
  const [sheet] = await readXlsx(await fixture('import-machines.xlsx'));
  const at = headingRow(sheet.rows);
  const [first, second] = bodyRows(sheet.rows, at);
  assert.equal(first.cells[9], '2021-06-14');
  assert.equal(first.cells[10], '2025-09-18');
  assert.equal(second.cells[10], '22.11.2025');
});

test('matches the machines workbook headings to our fields', async () => {
  const [sheet] = await readXlsx(await fixture('import-machines.xlsx'));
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

const mapped = (headers) => Object.fromEntries(headers.map((h, i) => [h, guess(headers, CLIENT)[i].field]));

test('the eLORA client sheet: every heading in its place, login columns left out', () => {
  assert.deepEqual(mapped(['S.NO', 'HOSPITAL NAME', 'ADDRESS', 'DISTRICT', 'STATE', 'PINCODE', 'LICENSEE', 'REG. MOBILE NO',
    'REG. MAIL ID', 'INS.ELORA NO', 'USERNAME', 'PASSWORD', 'CONTACT PERSON', 'CON.PER.MOBILE NO', 'CON.PER.MAIL ID']), {
    'S.NO': '', 'HOSPITAL NAME': 'name', ADDRESS: 'address', DISTRICT: 'district', STATE: 'state', PINCODE: 'pin',
    LICENSEE: 'rso', 'REG. MOBILE NO': 'phone', 'REG. MAIL ID': 'email', 'INS.ELORA NO': 'elora', USERNAME: '', PASSWORD: '',
    'CONTACT PERSON': 'contact', 'CON.PER.MOBILE NO': 'contactPhone', 'CON.PER.MAIL ID': 'contactEmail'
  });
});

test('the ULR sheet: the institute and its address are taken, the QA columns are not', () => {
  assert.deepEqual(mapped(['SRF NO', 'REQUEST DATE', 'INSTITUTE NAME', 'ADRESS', 'DISTRICT', 'STATE', 'PIN CODE', 'ULR NO',
    'QA REPORT DONE', 'EQUIPMENT DETAILS', 'MODEL', 'SERIAL NUMBER', 'QA TEST DONE DATE', 'RECALIBRATION DATE', 'DAY LEFT', 'REMINDER']), {
    'SRF NO': 'srf', 'REQUEST DATE': '', 'INSTITUTE NAME': 'name', ADRESS: 'address', DISTRICT: 'district', STATE: 'state',
    'PIN CODE': 'pin', 'ULR NO': '', 'QA REPORT DONE': '', 'EQUIPMENT DETAILS': '', MODEL: '', 'SERIAL NUMBER': '',
    'QA TEST DONE DATE': '', 'RECALIBRATION DATE': '', 'DAY LEFT': '', REMINDER: ''
  });
});

test('long headings: the hospital and the contact person are never mixed up', () => {
  assert.deepEqual(mapped(['Sl.No', 'Name of the Institution', 'Category', 'Address Line 1', 'Address Line 2', 'Dist', 'State / UT',
    'Pin Code', 'Hospital Mobile', 'E-mail Address', 'GST No.', 'eLORA Institute ID', 'Name of Licensee', 'RSO Approval No',
    'Contact Person Name', 'Designation', 'Contact Person Mobile No', 'Contact Person E-mail', 'Remarks', 'Units', 'Valid Upto']), {
    'Sl.No': '', 'Name of the Institution': 'name', Category: 'type', 'Address Line 1': 'address', 'Address Line 2': 'address',
    Dist: 'district', 'State / UT': 'state', 'Pin Code': 'pin', 'Hospital Mobile': 'phone', 'E-mail Address': 'email',
    'GST No.': 'gstin', 'eLORA Institute ID': 'elora', 'Name of Licensee': 'rso', 'RSO Approval No': 'rsoNo',
    'Contact Person Name': 'contact', Designation: 'designation', 'Contact Person Mobile No': 'contactPhone',
    'Contact Person E-mail': 'contactEmail', Remarks: '', Units: '', 'Valid Upto': ''
  });
});

test('spelling slips and other words for the same thing', () => {
  assert.deepEqual(mapped(['Hospitl Name', 'Distric', 'Pincod', 'Licencee', 'Mobile Number', 'Mail ID', 'Elora No', 'Coordinator',
    'Coordinator Mobile', 'Coordinator Email', 'City/Town']), {
    'Hospitl Name': 'name', Distric: 'district', Pincod: 'pin', Licencee: 'rso', 'Mobile Number': 'phone', 'Mail ID': 'email',
    'Elora No': 'elora', Coordinator: 'contact', 'Coordinator Mobile': 'contactPhone', 'Coordinator Email': 'contactEmail',
    'City/Town': 'city'
  });
});

test('a second contact column is left out rather than put in the wrong field', () => {
  const g = mapped(['Hospital Name', 'Contact Person', 'Contact Person 2', 'Username', 'Owner Name', 'Doctor Name']);
  assert.deepEqual(g, { 'Hospital Name': 'name', 'Contact Person': 'contact', 'Contact Person 2': '', Username: '', 'Owner Name': '', 'Doctor Name': '' });
});

test('City and State may be left out; with no City column the District stands in', () => {
  const mapping = ['name', 'district', 'state'];
  assert.deepEqual(missingFields(CLIENT, mapping), []);
  assert.deepEqual(missingFields(CLIENT, ['name']), []);
  assert.deepEqual(toRecord(['A Hospital', 'Salem', 'Tamil Nadu'], mapping, CLIENT),
    { name: 'A Hospital', district: 'Salem', state: 'Tamil Nadu', city: 'Salem' });
  assert.equal(toRecord(['A', 'Attur', 'Salem'], ['name', 'city', 'district'], CLIENT).city, 'Attur');
});

test('cells that mean nothing are left blank', () => {
  assert.deepEqual(toRecord(['A', '-', 'NIL', 'N/A', '  ', 'na'], ['name', 'phone', 'email', 'gstin', 'pin', 'elora']), { name: 'A' });
});

test('pasted cells become the same grid', () => {
  const grid = parseGrid('Name\tTown\nA Clinic\tSalem\n\n');
  assert.deepEqual(grid, [['Name', 'Town'], ['A Clinic', 'Salem']]);
});

const ulrMapped = (headers) => Object.fromEntries(headers.map((h, i) => [h, guess(headers, ULR)[i].field]));

test('the ULR sheet goes into the ULR register, column by column', () => {
  assert.deepEqual(ulrMapped(['SRF NO', 'REQUEST DATE', 'INSTITUTE NAME', 'ADRESS', 'DISTRICT', 'STATE', 'PIN CODE', 'ULR NO',
    'QA REPORT DONE', 'EQUIPMENT DETAILS', 'MODEL', 'SERIAL NUMBER', 'QA TEST DONE DATE', 'RECALIBRATION DATE', 'DAY LEFT', 'REMINDER']), {
    'SRF NO': 'srf', 'REQUEST DATE': 'requestDate', 'INSTITUTE NAME': 'client', ADRESS: 'address', DISTRICT: 'district', STATE: 'state',
    'PIN CODE': 'pin', 'ULR NO': 'ulrNo', 'QA REPORT DONE': 'reportDate', 'EQUIPMENT DETAILS': 'modality', MODEL: 'model',
    'SERIAL NUMBER': 'serial', 'QA TEST DONE DATE': 'testDate', 'RECALIBRATION DATE': 'recalibration', 'DAY LEFT': '', REMINDER: ''
  });
});

test("the ULR sheet's client details are taken too, and not mixed up with the machine's columns", () => {
  assert.deepEqual(ulrMapped(['Institute name', 'Licensee', 'Contact', 'Email', 'Ins. eLORA ID', 'Equipment', 'Mobile unit', 'Serial no.', 'Tested person', 'QA test done date']), {
    'Institute name': 'client', Licensee: 'rso', Contact: 'contact', Email: 'email', 'Ins. eLORA ID': 'elora', Equipment: 'modality',
    'Mobile unit': '', 'Serial no.': 'serial', 'Tested person': '', 'QA test done date': 'testDate'
  });
  assert.deepEqual(ulrMapped(['INSTITUTE NAME', 'REG. MOBILE NO', 'REG. MAIL ID', 'CONTACT PERSON', 'CON.PER.MOBILE NO', 'CON.PER.MAIL ID']), {
    'INSTITUTE NAME': 'client', 'REG. MOBILE NO': 'phone', 'REG. MAIL ID': 'email', 'CONTACT PERSON': 'contact',
    'CON.PER.MOBILE NO': 'contactPhone', 'CON.PER.MAIL ID': 'contactEmail'
  });
});

test('our own ULR export comes back in', () => {
  assert.deepEqual(ulrMapped(['SRF no.', 'Request date', 'Institute name', 'City', 'State', 'ULR no.', 'QA report', 'QA report date',
    'Equipment', 'Make / model', 'Serial no.', 'QA test done date', 'QA result', 'Recalibration date', 'Days left', 'Reminder']), {
    'SRF no.': 'srf', 'Request date': 'requestDate', 'Institute name': 'client', City: 'city', State: 'state', 'ULR no.': 'ulrNo',
    'QA report': 'reportDate', 'QA report date': '', Equipment: 'modality', 'Make / model': 'model', 'Serial no.': 'serial',
    'QA test done date': 'testDate', 'QA result': 'qaResult', 'Recalibration date': 'recalibration', 'Days left': '', Reminder: ''
  });
});

test('other ULR spellings', () => {
  assert.deepEqual(ulrMapped(['Job Card No', 'Date of Request', 'Hospital Name', 'Report No', 'Machine Type', 'Manufacturer', 'Model No',
    'Equip. Serial No', 'Date of Test', 'Result', 'Next QA Due']), {
    'Job Card No': 'srf', 'Date of Request': 'requestDate', 'Hospital Name': 'client', 'Report No': 'ulrNo', 'Machine Type': 'modality',
    Manufacturer: 'make', 'Model No': 'model', 'Equip. Serial No': 'serial', 'Date of Test': 'testDate', Result: 'qaResult',
    'Next QA Due': 'recalibration'
  });
  assert.equal(ulrMapped(['Valid Upto'])['Valid Upto'], 'recalibration');
});

const fits = (headers, fields = CLIENT) => {
  const g = guess(headers, fields);
  return related(headers, g.map((x) => x.field), g.map((x) => x.how), fields);
};

test('lists that are not ours are refused', () => {
  for (const headers of [
    ['Employee Name', 'Designation', 'Phone', 'Email', 'Address', 'Salary'],
    ['Name', 'Date of birth', 'Address', 'Salary'],
    ['Name', 'Marks', 'Class'],
    ['Product Name', 'Price', 'Quantity'],
    ['Name of drug', 'Batch', 'Expiry'],
    ['Date', 'Amount', 'Remarks'],
    ['Apple', '20', '30']
  ]) assert.equal(fits(headers), false, headers.join(' | '));
});

test('client lists are taken, however they are headed', () => {
  for (const headers of [
    ['Hospital Name'],
    ['S.No', 'Hospital Name', 'Mobile', 'Price'],
    ['Name', 'Address'],
    ['Institute name', 'Equipment', 'Serial no.', 'ULR no.'],
    ['Unit', 'Address', 'District', 'State']
  ]) assert.equal(fits(headers), true, headers.join(' | '));
  assert.equal(fits(['Name', 'Equipment', 'Serial no.'], ULR), true);
});

test('the right sheet and heading row are found under titles and other sheets', () => {
  const list = [['BECQ', '', '', ''], ['Client list', 'as on', '18-12-2026', 'Chennai'], ['Hospital Name', 'City', 'Phone', ''], ['KG Hospital', 'Salem', '0427', 'x']];
  assert.equal(headingRow(list, CLIENT), 2);
  assert.equal(bestSheet([{ rows: [['Notes'], ['Read me']] }, { rows: list }], CLIENT), 1);
});

test('columns we have no field for are offered as new ones, and known next time', () => {
  const headers = ['S.No', 'Hospital Name', 'Beds', 'Portal Password', '', 'Zone', 'Empty'];
  const rows = [{ n: 2, cells: ['1', 'KG Hospital', '40', 'x', 'y', '-', ''] }, { n: 3, cells: ['2', 'PSG Hospital', '', 'x', 'y', 'South', ''] }];
  const mapping = guess(headers, CLIENT).map((g) => g.field);
  assert.deepEqual(newColumns(headers, rows, mapping).map((i) => headers[i]), ['Beds', 'Zone']);
  const fields = [...CLIENT, ownField('Beds')];
  const again = guess(['Hospital Name', 'BEDS', 'Bed'], fields).map((g) => g.field);
  assert.deepEqual(again, ['name', 'x:Beds', '']);
  assert.deepEqual(toRecord(['KG Hospital', '40', ''], again, fields), { name: 'KG Hospital', 'x:Beds': '40' });
});

test('credentials: usual headings are matched and a password is taken exactly as written', () => {
  const heads = ['S.No', 'Hospital Name', 'eLORA ID', 'Serial No', 'User ID', 'Password'];
  const mapping = guess(heads, LOGIN).map((g) => g.field);
  assert.deepEqual(mapping, ['', 'client', 'elora', 'serial', 'username', 'password']);
  assert.equal(toRecord(['1', 'A  Hospital', '', '', 'u', 'a  b,c'], mapping, LOGIN).password, 'a  b,c');
  assert.deepEqual(guess(['Institute', 'eLORA User Name', 'eLORA Password'], LOGIN).map((g) => g.field), ['client', 'username', 'password']);
});
