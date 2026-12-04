// Draws a PDF onto canvases inside the page, so it can be read in a popup without frames.
// The PDF library is large, so it is loaded only when the first PDF is opened.

const MAX_PAGES = 20;

/** Draws the file into box. Returns a function that frees the memory it used. */
export async function drawPdf(box, url) {
  const [pdfjs, { default: PdfWorker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker')
  ]);
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(String(res.status));
  const port = new PdfWorker();
  const worker = new pdfjs.PDFWorker({ port });
  const task = pdfjs.getDocument({ data: await res.arrayBuffer(), worker });
  const free = () => task.destroy().finally(() => { worker.destroy(); port.terminate(); });
  try {
    const doc = await task.promise;
    box.className = 'co-pdf';
    box.replaceChildren();
    const width = box.clientWidth - 24;
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && box.isConnected; n++) {
      const page = await doc.getPage(n);
      const scale = (width / page.getViewport({ scale: 1 }).width) * sharp;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
      box.append(canvas);
      await page.render({ canvas, viewport }).promise;
    }
    if (doc.numPages > MAX_PAGES) box.insertAdjacentHTML('beforeend', `<p class="co-sub">First ${MAX_PAGES} of ${doc.numPages} pages. Download the file to see the rest.</p>`);
  } catch (error) {
    free();
    throw error;
  }
  return free;
}
