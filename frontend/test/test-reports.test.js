import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findTestReports } from '../js/compliance/testReports.js';

const answer = (status, data) => async () => ({ ok: status >= 200 && status < 300, status, data });

test('finds the latest test report of each certificate number', async () => {
  let asked = '';
  const api = async (url) => { asked = url; return { ok: true, status: 200, data: [{ certificateNo: 'A/1', fileId: 5, fileName: 'a.pdf' }] }; };
  const found = await findTestReports(api, ['A/1', 'B 2']);
  assert.equal(asked, '/api/qa-reports/test-reports?certificateNo=A%2F1&certificateNo=B%202');
  assert.equal(found.get('A/1').fileId, 5);
  assert.equal(found.has('B 2'), false);
});

test('does not ask when there is no certificate', async () => {
  const api = async () => { throw new Error('should not be called'); };
  assert.equal((await findTestReports(api, [])).size, 0);
});

test('finds nothing while QA & Reports is not live, or when it fails', async () => {
  assert.equal((await findTestReports(answer(404, null), ['A'])).size, 0);
  assert.equal((await findTestReports(answer(500, { error: 'x' }), ['A'])).size, 0);
  assert.equal((await findTestReports(answer(200, { not: 'a list' }), ['A'])).size, 0);
  assert.equal((await findTestReports(async () => { throw new Error('offline'); }, ['A'])).size, 0);
});
