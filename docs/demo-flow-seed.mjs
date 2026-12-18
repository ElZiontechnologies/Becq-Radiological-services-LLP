// Demo data made by running BECQ's own flow through the API, so every record passes the app's rules:
//   client -> machines -> SRF -> signed copy -> SRF approved (request with the hospital's SRF number)
//   -> visit booked -> engineer assigned -> QA report (readings that PASS the app's calculator) -> authorised (ULR)
//   -> visit task completed with a photo -> invoice from the completed request -> receipt with its UTR.
// Every machine ends with an issued QA report and a ULR, every request carries the hospital's SRF number, and every
// receipt carries a UTR. Nothing is written to the database directly.
//
// For a local development or demo copy only. NEVER run it against production: it refuses any address other than
// localhost, and a database that already has clients.
//
// Needs: the backend running on a fresh, migrated database, and Node 22+.
//   BECQ_URL=http://127.0.0.1:8080 BECQ_ADMIN_USER=<bootstrap admin> BECQ_ADMIN_PASSWORD=<its password> \
//   DEMO_USER_PASSWORD=<password for the demo staff logins> node docs/demo-flow-seed.mjs
// The demo staff logins (office, technical manager, six engineers) are printed at the end; they all use
// DEMO_USER_PASSWORD. The ULR prefix is set only when Settings has none yet (DEMO_ULR_PREFIX, default TC0000<yy>).

const BASE = (process.env.BECQ_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const ADMIN_USER = process.env.BECQ_ADMIN_USER;
const ADMIN_PASSWORD = process.env.BECQ_ADMIN_PASSWORD;
const USER_PASSWORD = process.env.DEMO_USER_PASSWORD;

if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(BASE)) {
  console.error(`Refusing ${BASE}: demo data goes only into a local copy (localhost).`);
  process.exit(1);
}
if (!ADMIN_USER || !ADMIN_PASSWORD || !USER_PASSWORD) {
  console.error('Set BECQ_ADMIN_USER, BECQ_ADMIN_PASSWORD and DEMO_USER_PASSWORD.');
  process.exit(1);
}

const today = new Date();
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const TODAY = iso(today);
const plusDays = (n) => iso(new Date(today.getTime() + n * 86400000));
const yy = String(today.getFullYear() % 100).padStart(2, '0');

/* ---------- HTTP with the app's session cookie and CSRF token ---------- */

class Session {
  constructor(label) { this.label = label; this.cookies = new Map(); }

  cookieHeader() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }

  keep(res) {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const at = pair.indexOf('=');
      this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    }
  }

  async raw(method, path, { json, form, accept = 'application/json' } = {}) {
    if (method !== 'GET' && !this.cookies.has('XSRF-TOKEN')) await this.raw('GET', '/api/auth/csrf');
    const headers = { Accept: accept, Cookie: this.cookieHeader() };
    if (method !== 'GET') headers['X-XSRF-TOKEN'] = this.cookies.get('XSRF-TOKEN');
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, { method, headers, body: json !== undefined ? JSON.stringify(json) : form });
    this.keep(res);
    return res;
  }

  async call(method, path, json) {
    const res = await this.raw(method, path, { json });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`${this.label}: ${method} ${path} -> ${res.status} ${text.slice(0, 300)}`);
    return data;
  }

  async upload(path, field, name, type, bytes) {
    const form = new FormData();
    form.append(field, new Blob([bytes], { type }), name);
    const res = await this.raw('POST', path, { form });
    const text = await res.text();
    if (!res.ok) throw new Error(`${this.label}: POST ${path} -> ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  }

  async bytes(path) {
    const res = await this.raw('GET', path, { accept: '*/*' });
    if (!res.ok) throw new Error(`${this.label}: GET ${path} -> ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async login(username, password) {
    await this.raw('GET', '/api/auth/csrf');
    await this.call('POST', '/api/auth/login', { username, password });
    await this.raw('GET', '/api/auth/csrf');
    return this;
  }
}

/* ---------- Small helpers ---------- */

/** A GSTIN with a correct check character for the state code and PAN. */
function gstin(stateCode, pan) {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const body = stateCode + pan + '1Z';
  let total = 0;
  [...body].forEach((ch, i) => {
    const v = chars.indexOf(ch) * (i % 2 ? 2 : 1);
    total += Math.floor(v / 36) + (v % 36);
  });
  return body + chars[(36 - (total % 36)) % 36];
}

/** A plain 320x240 PNG, the proof photo for a completed visit. */
async function photoPng() {
  const { deflateSync } = await import('node:zlib');
  const width = 320, height = 240;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const o = y * (width * 3 + 1) + 1 + x * 3;
      raw[o] = 40 + (x * 120) / width; raw[o + 1] = 110 + (y * 80) / height; raw[o + 2] = 150;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------- The demo world ---------- */

const ENGINEERS = [
  ['arun.k', 'Arun Kumar'], ['priya.s', 'Priya Selvam'], ['karthik.r', 'Karthik Raman'],
  ['divya.m', 'Divya Mohan'], ['vignesh.p', 'Vignesh Prabhu'], ['meena.a', 'Meena Anand']
];

const MODALITY = {
  FIXED_RADIOGRAPHY: { label: 'Radiography (Fixed)', calc: 'FIXED', price: 6500 },
  MOBILE_PORTABLE_RADIOGRAPHY: { label: 'Radiography (Mobile / Portable)', calc: 'MOBILE', price: 5500 },
  C_ARM: { label: 'Radiography (C-Arm)', calc: 'CARM', price: 7500 },
  CATH_LAB: { label: 'Interventional Radiology (Cath Lab)', calc: 'CATH', price: 12000 },
  MAMMOGRAPHY: { label: 'Mammography', calc: 'MAMMO', price: 9000 },
  IOPA: { label: 'Dental Intra-oral (IOPA)', calc: 'IOPA', price: 2500 },
  OPG: { label: 'Dental Panoramic (OPG)', calc: 'OPG', price: 4000 },
  CBCT: { label: 'Dental CBCT', calc: 'CBCT', price: 6000 },
  BMD: { label: 'Bone Mineral Densitometer (BMD)', calc: 'BMD', price: 4500 }
};

// Each machine: modality, make, model, serial, AERB equipment id, max kVp, max mA, room.
const HOSPITALS = [
  { name: 'Sunrise Multispeciality Hospital', type: 'HOSPITAL', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', stateCode: '33', pin: '641018',
    address: '14 Avinashi Road, Peelamedu', pan: 'AAFCS4821K', phone: '0422 4500101', email: 'biomedical@sunrise-hospital.example', contact: ['R. Saravanan', 'Biomedical Engineer', '9000000101'],
    machines: [['C_ARM', 'Siemens', 'Cios Fusion', 'CF-20391', 'G-XR-104331', 110, 24, 'OT 2'],
      ['FIXED_RADIOGRAPHY', 'Philips', 'DuraDiagnost', 'DD-88120', 'G-XR-104332', 150, 630, 'X-ray 1'],
      ['MOBILE_PORTABLE_RADIOGRAPHY', 'Allengers', 'MARS 3.6', 'AL-36-5521', 'G-XR-104333', 125, 100, 'ICU'],
      ['CATH_LAB', 'GE Healthcare', 'Innova IGS 520', 'IGS-520-7781', 'G-XR-104334', 125, 1000, 'Cath Lab 1']] },
  { name: 'Lotus Diagnostics', type: 'DIAGNOSTIC_CENTRE', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', stateCode: '33', pin: '641002',
    address: '22 DB Road, RS Puram', pan: 'AACFL7302M', phone: '0422 4500202', email: 'office@lotus-diagnostics.example', contact: ['K. Lakshmi', 'Centre Manager', '9000000202'],
    machines: [['FIXED_RADIOGRAPHY', 'Siemens', 'Multix Select DR', 'MSD-41207', 'G-XR-204101', 150, 500, 'X-ray Room'],
      ['MAMMOGRAPHY', 'Fujifilm', 'Amulet Innovality', 'AMI-60988', 'G-MG-204102', 39, 200, 'Mammo Suite'],
      ['BMD', 'Hologic', 'Horizon A', 'HZA-301156', 'G-BD-204103', 140, 3, 'BMD Room']] },
  { name: 'Pearl Dental Care', type: 'DENTAL_CLINIC', city: 'Tiruppur', district: 'Tiruppur', state: 'Tamil Nadu', stateCode: '33', pin: '641601',
    address: '5 Kumaran Road', pan: 'AAQFP3391H', phone: '0421 4500303', email: 'pearldental@clinic.example', contact: ['Dr. N. Kavitha', 'Dentist', '9000000303'],
    machines: [['IOPA', 'Carestream', 'CS 2200', 'CS22-88014', 'G-DX-304101', 70, 7, 'Operatory 1'],
      ['OPG', 'Planmeca', 'ProMax 2D', 'PM2D-55120', 'G-DX-304102', 84, 16, 'Imaging'],
      ['CBCT', 'Vatech', 'PaX-i3D Green', 'PXG-30077', 'G-DX-304103', 99, 16, 'Imaging']] },
  { name: 'Greenfield Ortho Hospital', type: 'HOSPITAL', city: 'Erode', district: 'Erode', state: 'Tamil Nadu', stateCode: '33', pin: '638011',
    address: '88 Perundurai Road', pan: 'AAHCG5519Q', phone: '0424 4500404', email: 'admin@greenfield-ortho.example', contact: ['M. Gopinath', 'OT In-charge', '9000000404'],
    machines: [['C_ARM', 'GE Healthcare', 'OEC Elite', 'OEC-E-90412', 'G-XR-404101', 120, 20, 'OT 1'],
      ['MOBILE_PORTABLE_RADIOGRAPHY', 'Siemens', 'Mobilett Mira Max', 'MMM-12093', 'G-XR-404102', 133, 400, 'Wards']] },
  { name: 'Riverside Medical Centre', type: 'HOSPITAL', city: 'Palakkad', district: 'Palakkad', state: 'Kerala', stateCode: '32', pin: '678001',
    address: 'Stadium Bypass Road', pan: 'AAJCR6634L', phone: '0491 4500505', email: 'radiology@riverside-mc.example', contact: ['S. Anil', 'Radiology Manager', '9000000505'],
    machines: [['FIXED_RADIOGRAPHY', 'Allengers', 'HF 525 Plus', 'HF525-77310', 'G-XR-504101', 125, 500, 'X-ray 2'],
      ['C_ARM', 'Philips', 'Zenition 50', 'ZN50-40218', 'G-XR-504102', 120, 24, 'OT 3'],
      ['MAMMOGRAPHY', 'Siemens', 'Mammomat Revelation', 'MMR-22874', 'G-MG-504103', 35, 200, 'Mammo']] },
  { name: 'Hillview Imaging Centre', type: 'DIAGNOSTIC_CENTRE', city: 'Udhagamandalam', district: 'The Nilgiris', state: 'Tamil Nadu', stateCode: '33', pin: '643001',
    address: '3 Commercial Road', pan: 'AAKFH2208D', phone: '0423 4500606', email: 'hillview@imaging.example', contact: ['P. Deepa', 'Administrator', '9000000606'],
    machines: [['FIXED_RADIOGRAPHY', 'Fujifilm', 'FDR Smart X', 'FSX-61530', 'G-XR-604101', 150, 630, 'X-ray'],
      ['OPG', 'Carestream', 'CS 8100', 'CS81-20458', 'G-DX-604102', 90, 15, 'Dental Imaging']] }
];

/**
 * Readings that the app's calculator rates PASS for every test of each report type: the original calculator's
 * reference set for the type, with any out-of-tolerance measurement brought to an in-tolerance value.
 */
const READINGS = await (async () => {
  const { readFile } = await import('node:fs/promises');
  const file = new URL('./demo-flow-readings.json', import.meta.url);
  return JSON.parse(await readFile(file, 'utf8'));
})();

/* ---------- Run ---------- */

const say = (text) => console.log(text);
const admin = await new Session('admin').login(ADMIN_USER, ADMIN_PASSWORD);

const existing = await admin.call('GET', '/api/clients?page=1');
if (existing.total > 0) {
  console.error(`This database already has ${existing.total} client(s). Load the demo data into a fresh database only.`);
  process.exit(1);
}

// Report settings: a ULR series is needed to issue reports.
const settings = await admin.call('GET', '/api/reports/settings');
if (!settings.ulrPrefix) {
  settings.ulrPrefix = process.env.DEMO_ULR_PREFIX || `TC0000${yy}`;
  settings.ulrNext = 1;
  await admin.call('PUT', '/api/reports/settings', settings);
  say(`ULR prefix set to ${settings.ulrPrefix}`);
}

// Staff logins.
const roles = Object.fromEntries((await admin.call('GET', '/api/settings/roles')).filter((r) => r.builtIn).map((r) => [r.baseRole, r.id]));
const logins = [['office', 'Office Desk', 'ACCOUNTS'], ['techmanager', 'Ravi Shankar', 'TECHNICAL_MANAGER'],
  ...ENGINEERS.map(([u, n]) => [u, n, 'ENGINEER'])];
const userIds = {};
for (const [username, name, role] of logins) {
  userIds[username] = (await admin.call('POST', '/api/settings/users', { name, username, password: USER_PASSWORD, roleId: roles[role] })).id;
}
for (const [username, name] of ENGINEERS) {
  await admin.call('POST', '/api/staff/people', { staff: { name, category: 'QA_ENGINEER', active: true, userId: userIds[username] }, login: null });
}
const office = await new Session('office').login('office', USER_PASSWORD);
const tm = await new Session('techmanager').login('techmanager', USER_PASSWORD);
say(`Staff logins created: ${logins.map(([u]) => u).join(', ')}`);

const instruments = (await admin.call('GET', '/api/compliance/instruments')).items.filter((i) => i.status === 'VALID').slice(0, 2);
if (!instruments.length) throw new Error('No valid instrument in the instrument register');
const photo = await photoPng();

const summary = [];
let utrSerial = 4127;
for (const [index, h] of HOSPITALS.entries()) {
  const [engUser, engName] = ENGINEERS[index % ENGINEERS.length];
  const engineer = await new Session(engUser).login(engUser, USER_PASSWORD);

  // 1. Client and its machines.
  const client = await office.call('POST', '/api/clients', {
    name: h.name, type: h.type, phone: h.phone, email: h.email, address: h.address, city: h.city, district: h.district,
    state: h.state, pin: h.pin, gstin: h.pan ? gstin(h.stateCode, h.pan) : null,
    contacts: [{ name: h.contact[0], designation: h.contact[1], phone: h.contact[2], email: h.email, isPrimary: true }]
  });
  const machines = [];
  for (const [modality, make, model, serial, aerbId, kvp, ma, room] of h.machines) {
    const m = await admin.call('POST', '/api/equipment', {
      clientId: client.id, modality, make, model, serialNo: serial, aerbEquipmentId: aerbId, aerbStatus: 'REGISTRATION',
      licenceRegNo: `AERB/REG/${aerbId.slice(-6)}`, maxKvp: kvp, maxMa: ma, room, status: 'IN_SERVICE', qaFrequencyMonths: 24
    });
    machines.push({ id: m.id, modality, make, model, serial, kvp });
  }

  // 2. SRF for the machines, its signed copy, approval: the request with the hospital's SRF number.
  const srf = await office.call('POST', '/api/srf', {
    clientId: client.id, srfDate: TODAY, requesterName: h.name, requesterAddress: `${h.address}, ${h.city} - ${h.pin}`,
    siteName: h.name, siteAddress: `${h.address}, ${h.city} - ${h.pin}`, emails: h.email,
    conformityText: 'As per AERB Protocol, laboratory always specify the statement of conformity.',
    decisionRule: 'Decision rule will be provided as per the tolerances given in AERB Test protocol.',
    equipment: machines.map((m) => ({ type: MODALITY[m.modality].label, make: m.make, model: m.model, serialNo: m.serial, qaFrequency: '2 Years', remarks: '' })),
    capability: ['AERB_APPROVAL', 'QA_DXE', 'NABL_SCOPE', 'COMPETENT_PERSON', 'SUITABLE_EQUIPMENT', 'ONSITE_TESTING'].map((item) => ({ item, yes: true, remark: '' }))
  });
  const signed = await office.bytes(`/api/srf/${srf.id}/pdf`);
  await office.upload(`/api/srf/${srf.id}/signed-copy`, 'file', `${srf.srfNo.replace(/\W+/g, '-')}-signed.pdf`, 'application/pdf', signed);
  const approved = await tm.call('POST', `/api/srf/${srf.id}/approve`);

  // 3. Visit for the request, engineer assigned.
  const visit = await office.call('POST', '/api/scheduler/visits', { requestId: approved.requestId, visitDate: TODAY });
  const { version } = await tm.call('GET', `/api/scheduler/visits/${visit.id}`);
  await tm.call('PUT', `/api/scheduler/visits/${visit.id}/engineer`, { engineerId: userIds[engUser], version, note: `${h.city} visit`, acknowledge: true });

  // 4. QA test of every machine, authorised: each gets its ULR.
  const ulrs = [];
  for (const m of machines) {
    let report = await engineer.call('POST', '/api/reports', { equipmentId: m.id });
    report = await engineer.call('PUT', `/api/reports/${report.id}`, {
      rowVersion: report.rowVersion,
      readings: READINGS[MODALITY[m.modality].calc],
      details: {
        ...report.details, customerName: h.name, customerAddress: `${h.address}, ${h.city} - ${h.pin}`, make: m.make, model: m.model,
        serialNo: m.serial, maxKvp: String(m.kvp), testDate: TODAY, engineerName: engName, engineerDesignation: 'QA Engineer',
        temperature: '24', humidity: '55', workingCondition: 'Good',
        instruments: instruments.map((i) => ({ instrumentId: i.id }))
      }
    });
    await engineer.call('POST', `/api/reports/${report.id}/submit`);
    const issued = await tm.call('POST', `/api/reports/${report.id}/authorise`);
    ulrs.push(issued.ulr);
  }

  // 5. The engineer closes the visit task with a photo.
  const work = await engineer.call('GET', '/api/staff/my-work');
  const tasks = [...(work.items || []), ...(work.open || []), ...(work.tasks || [])].filter((t) => t.status !== 'DONE');
  for (const task of tasks) {
    if (task.status === 'OPEN' || task.status === 'TODO' || task.status === 'ASSIGNED') await engineer.call('POST', `/api/staff/tasks/${task.id}/start`);
    await engineer.upload(`/api/staff/tasks/${task.id}/complete`, 'photo', 'visit-completed.png', 'image/png', photo);
  }

  // 6. Invoice from the completed request, and its receipt with the UTR.
  const invoice = await office.call('POST', '/api/accounts/invoices', {
    clientId: client.id, requestId: approved.requestId, invoiceDate: TODAY, dueDate: plusDays(15), issue: true, withGst: true, gstRate: 18,
    lines: machines.map((m) => ({ description: `AERB QA testing - ${MODALITY[m.modality].label} (S/N ${m.serial})`, sacCode: '998346', quantity: 1, unitPrice: MODALITY[m.modality].price, discountPct: 0 }))
  });
  const issuedInvoice = await office.call('GET', `/api/accounts/invoices/${invoice.id}`);
  const total = Number(issuedInvoice.total);
  const upi = index % 2 === 1;
  // UPI: the 12-digit reference number; bank transfer: a 16-character NEFT UTR.
  const utr = upi ? `6${yy}${String(350000000 + utrSerial).padStart(9, '0')}` : `SBINN${yy}${String(350000000 + utrSerial).padStart(9, '0')}`;
  utrSerial += 1;
  await office.call('POST', `/api/accounts/invoices/${invoice.id}/receipts`, { receiptDate: TODAY, amount: total, tds: 0, mode: upi ? 'UPI' : 'BANK_TRANSFER', reference: utr });

  summary.push({ hospital: h.name, srfNo: srf.srfNo, request: approved.requestNo, machines: machines.length, ulrs: ulrs.join(', '), invoice: issuedInvoice.invoiceNo, total, utr });
  say(`${h.name}: SRF ${srf.srfNo}, ${machines.length} machine(s), ULR ${ulrs.join(', ')}, invoice ${issuedInvoice.invoiceNo} paid (UTR ${utr})`);
}

console.log('\nDone.');
console.table(summary);
console.log(`Demo logins (password: DEMO_USER_PASSWORD): ${logins.map(([u, , r]) => `${u} (${r})`).join(', ')}`);
