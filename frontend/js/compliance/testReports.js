// BECQ's test reports are kept by the QA & Reports module. Here they are only looked up and shown.

/**
 * QA & Reports answers GET /api/qa-reports/test-reports?certificateNo=A&certificateNo=B with a list holding the
 * latest test report of each certificate number it knows: [{ certificateNo, fileId, fileName }].
 */
const ENDPOINT = '/api/qa-reports/test-reports';

/** Test reports by certificate number, as a Map. The module may not be live yet; then nothing is found. */
export async function findTestReports(api, certificateNos) {
  const found = new Map();
  if (!certificateNos.length) return found;
  try {
    const r = await api(ENDPOINT + '?' + certificateNos.map((n) => `certificateNo=${encodeURIComponent(n)}`).join('&'));
    if (r.ok && Array.isArray(r.data)) r.data.forEach((x) => found.set(x.certificateNo, x));
  } catch (_) { /* the certificates still show without their test reports */ }
  return found;
}
