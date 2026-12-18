// BECQ WhatsApp service: keeps one WhatsApp Web session (open-wa) linked to BECQ's phone and sends text messages
// for the backend. It listens on 127.0.0.1 only and needs the shared token on every call.
//
// Environment:
//   WHATSAPP_SERVICE_TOKEN  required; the backend sends it as X-Service-Token
//   WHATSAPP_SERVICE_PORT   default 3010
//   WHATSAPP_SESSION_DIR    where the linked session is kept, default ./session
//   CHROME_PATH             Chrome/Chromium to use; default: the installed Chrome

import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { chatId, readJson, sameToken } from './lib.js';

const TOKEN = process.env.WHATSAPP_SERVICE_TOKEN || '';
const PORT = Number(process.env.WHATSAPP_SERVICE_PORT || 3010);
const SESSION_ID = 'becq';
const MAX_TEXT = 4000;

if (TOKEN.length < 24) {
  console.error('WHATSAPP_SERVICE_TOKEN must be set (at least 24 characters).');
  process.exit(1);
}

/** What the backend sees: STARTING, NEEDS_QR (scan the code), CONNECTED, DISCONNECTED or ERROR. */
const state = { status: 'STARTING', qr: null, number: null, error: null };
let client = null;
let openWa = null;

/** Loads open-wa on first use. It cannot load without the zstd program, so that is checked first and reported. */
async function loadOpenWa() {
  if (openWa) return openWa;
  if (spawnSync('zstd', ['--version']).error) {
    throw Object.assign(new Error('zstd is not installed'), { shown: 'zstd is not installed on the server. Run: sudo apt-get install -y zstd' });
  }
  openWa = await import('@open-wa/wa-automate');
  openWa.ev.on(`qr.${SESSION_ID}`, (qr) => {
    state.status = 'NEEDS_QR';
    state.qr = typeof qr === 'string' ? qr : null;
  });
  return openWa;
}

async function start() {
  state.status = 'STARTING';
  state.error = null;
  try {
    const { create } = await loadOpenWa();
    client = await create({
      sessionId: SESSION_ID,
      sessionDataPath: process.env.WHATSAPP_SESSION_DIR || './session',
      headless: true,
      useChrome: true,
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
      multiDevice: true,
      qrTimeout: 0,
      authTimeout: 0,
      qrLogSkip: true,
      disableSpins: true,
      logConsole: false,
      killProcessOnBrowserClose: false,
      throwErrorOnTosBlock: false
    });
    state.status = 'CONNECTED';
    state.qr = null;
    try { state.number = await client.getHostNumber(); } catch (_) { state.number = null; }
    client.onStateChanged((s) => {
      state.status = s === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED';
      if (s === 'CONFLICT') client.forceRefocus?.();
    });
  } catch (error) {
    state.status = 'ERROR';
    // The details stay in the service log; callers only get a fixed message.
    state.error = error?.shown || 'WhatsApp could not start. See the service log: journalctl -u becq-whatsapp';
    console.error('WhatsApp session failed to start:', error);
    // Try again in a minute: the phone may be offline or Chrome may have been closed.
    setTimeout(start, 60_000);
  }
}

const server = createServer(async (req, res) => {
  const reply = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (!sameToken(req.headers['x-service-token'], TOKEN, timingSafeEqual)) return reply(401, { error: 'Not allowed' });
  try {
    if (req.method === 'GET' && req.url === '/status') {
      return reply(200, { status: state.status, number: state.number, hasQr: !!state.qr, error: state.error });
    }
    if (req.method === 'GET' && req.url === '/qr') {
      return state.qr ? reply(200, { qr: state.qr }) : reply(404, { error: 'No QR code to scan right now' });
    }
    if (req.method === 'POST' && req.url === '/send') {
      const body = await readJson(req, 16_384);
      const to = chatId(body.to);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!to) return reply(400, { error: 'Not a valid mobile number' });
      if (!text || text.length > MAX_TEXT) return reply(400, { error: 'The message is empty or too long' });
      if (state.status !== 'CONNECTED' || !client) return reply(503, { error: 'WhatsApp is not linked. Scan the QR code in Settings → Messaging.' });
      const check = await client.checkNumberStatus(to).catch(() => null);
      if (check && check.numberExists === false) return reply(422, { error: 'This number is not on WhatsApp' });
      const id = await client.sendText(to, text);
      return reply(200, { id: typeof id === 'string' ? id : String(id) });
    }
    return reply(404, { error: 'Not found' });
  } catch (error) {
    console.error('WhatsApp request failed:', error);
    return reply(500, { error: 'The WhatsApp service could not complete the request' });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`WhatsApp service on 127.0.0.1:${PORT}`));
start();
