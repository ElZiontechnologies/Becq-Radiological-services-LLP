/* Reads the cells of an Excel workbook (.xlsx). No library: an .xlsx file is a zip of XML parts, and the browser
   can inflate zip entries itself (DecompressionStream). Kept free of the page so node --test can run it. */

const decoder = new TextDecoder();

/** The workbook's sheets, in order: [{ name, rows: string[][] }]. Dates come out as YYYY-MM-DD. */
export async function readXlsx(buffer) {
  const files = await unzip(new Uint8Array(buffer));
  const text = (path) => (files.has(path) ? files.get(path)() : Promise.resolve(''));
  const workbook = await text('xl/workbook.xml');
  if (!workbook) throw new Error('This is not an Excel (.xlsx) file');
  const rels = await text('xl/_rels/workbook.xml.rels');
  const strings = sharedStrings(await text('xl/sharedStrings.xml'));
  const dateStyles = dateStyleIndexes(await text('xl/styles.xml'));
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(workbook);

  const targets = new Map();
  for (const tag of rels.match(/<Relationship\b[^>]*>/g) || []) {
    targets.set(attr(tag, 'Id'), attr(tag, 'Target'));
  }
  const sheets = [];
  for (const tag of workbook.match(/<sheet\b[^>]*>/g) || []) {
    const target = targets.get(attr(tag, 'r:id'));
    if (!target) continue;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = await text(path);
    if (xml) sheets.push({ name: unescape(attr(tag, 'name')), rows: sheetRows(xml, strings, dateStyles, date1904) });
  }
  return sheets;
}

/* ---------- Zip ---------- */

/** Entry name → () => Promise<string>, inflated only when asked for. */
async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This is not an Excel (.xlsx) file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('The Excel file is damaged');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extra + comment;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    files.set(name, async () => {
      if (method === 0) return decoder.decode(data);
      if (method !== 8) throw new Error('The Excel file uses a compression this page can\'t read');
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return decoder.decode(await new Response(stream).arrayBuffer());
    });
  }
  return files;
}

/* ---------- XML parts ---------- */

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`));
  return m ? m[1] : '';
};

function unescape(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}

/** Text of every <t> in a run of rich text, phonetic hints (<rPh>) left out. */
const runText = (xml) => unescape((xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || [])
  .map((t) => t.replace(/^<t\b[^>]*>|<\/t>$/g, '')).join(''));

const sharedStrings = (xml) => (xml.match(/<si\b[\s\S]*?<\/si>/g) || []).map(runText);

/** Built-in number formats that are dates (14–22, 45–47), and custom ones whose code has d, m or y outside quotes. */
function dateStyleIndexes(xml) {
  const custom = new Map();
  for (const tag of xml.match(/<numFmt\b[^>]*>/g) || []) custom.set(Number(attr(tag, 'numFmtId')), unescape(attr(tag, 'formatCode')));
  const isDate = (id) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) ||
    (custom.has(id) && /[dmy]/i.test(custom.get(id).replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')));
  const xfs = (xml.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [''])[0].match(/<xf\b[^>]*>/g) || [];
  const dates = new Set();
  xfs.forEach((tag, i) => { if (isDate(Number(attr(tag, 'numFmtId')))) dates.add(i); });
  return dates;
}

/** "B12" → column 1 (zero-based). */
function column(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
  return n - 1;
}

function excelDate(serial, date1904) {
  const days = Math.floor(serial) + (date1904 ? 1462 : 0);
  // Excel counts 1900-02-29, which never existed: serials from 61 on are one day ahead.
  const ms = Date.UTC(1899, 11, days < 61 ? 31 : 30) + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function sheetRows(xml, strings, dateStyles, date1904) {
  const rows = [];
  for (const rowXml of xml.match(/<row\b[\s\S]*?<\/row>|<row\b[^>]*\/>/g) || []) {
    const r = Number(attr(rowXml.match(/<row\b[^>]*>/)[0], 'r')) || rows.length + 1;
    const cells = [];
    let next = 0;
    for (const cellXml of rowXml.match(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g) || []) {
      const tag = cellXml.match(/<c\b[^>]*>/)[0];
      const ref = attr(tag, 'r');
      const col = ref ? column(ref) : next;
      next = col + 1;
      const type = attr(tag, 't');
      const v = (cellXml.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let value = '';
      if (type === 's') value = strings[Number(v)] ?? '';
      else if (type === 'inlineStr') value = runText((cellXml.match(/<is>[\s\S]*?<\/is>/) || [''])[0]);
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else if (v !== undefined) {
        value = unescape(v);
        if (type !== 'str' && type !== 'e' && dateStyles.has(Number(attr(tag, 's'))) && value !== '' && !isNaN(value)) {
          value = excelDate(Number(value), date1904);
        }
      }
      cells[col] = value.trim();
    }
    rows[r - 1] = Array.from(cells, (c) => c ?? '');
  }
  return Array.from(rows, (row) => row || []);
}
