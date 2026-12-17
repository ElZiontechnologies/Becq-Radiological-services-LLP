import { test } from 'node:test';
import assert from 'node:assert/strict';

// core.js touches the page only when its functions run; these stand-ins let it load in Node.
globalThis.document = { cookie: 'XSRF-TOKEN=t', documentElement: { hasAttribute: () => true, setAttribute() {} }, addEventListener() {} };
const { loadFolders, post, setUser, CLIENT_TYPES } = await import('../js/core.js');

let asked;
let folders;
globalThis.fetch = async (path, init = {}) => {
  if (!init.method || init.method === 'GET') {
    if (path === '/api/clients/folders') asked += 1;
    return { ok: true, status: 200, json: async () => (path === '/api/clients/folders' ? folders : {}) };
  }
  return { ok: true, status: 200, json: async () => ({}) };
};
const reset = () => { asked = 0; folders = [{ code: 'HOSPITAL', name: 'Hospital', clients: 3 }]; setUser(null); };

test('the folders are asked once and reused', async () => {
  reset();
  await loadFolders();
  await loadFolders();
  assert.equal(asked, 1);
});

test('fresh always asks again', async () => {
  reset();
  await loadFolders();
  await loadFolders({ fresh: true });
  assert.equal(asked, 2);
});

test('saving anything under /api/clients makes the next load ask again, and shows the new name', async () => {
  reset();
  await loadFolders();
  folders = [{ code: 'HOSPITAL', name: 'Hospital', clients: 3 }, { code: 'MEDICAL_COLLEGE', name: 'Medical college', clients: 0 }];
  await post('/api/clients/folders', { name: 'Medical college' });
  await loadFolders();
  assert.equal(asked, 2);
  assert.equal(CLIENT_TYPES.MEDICAL_COLLEGE, 'Medical college');
});

test('saving something else keeps the folders', async () => {
  reset();
  await loadFolders();
  await post('/api/equipment', {});
  await loadFolders();
  assert.equal(asked, 1);
});

test('signing in or out makes the next load ask again', async () => {
  reset();
  await loadFolders();
  setUser({ role: 'ADMIN' });
  await loadFolders();
  assert.equal(asked, 2);
});

test('a failed ask is not kept', async () => {
  reset();
  const ok = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.deepEqual(await loadFolders(), []);
  globalThis.fetch = ok;
  await loadFolders();
  assert.equal(asked, 1);
});
