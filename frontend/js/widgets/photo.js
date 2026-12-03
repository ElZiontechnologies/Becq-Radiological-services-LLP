/*
 * A hospital's photo: shrunk in the browser to a JPEG before upload, so a 5 MB phone photo becomes about 150 KB and
 * passes the 1 MB limit of the production proxy. The server checks the type and size again.
 */

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LONG_SIDE = 1200;
const LIMIT = 900_000;

/** The size to draw at: the long side at most `max`, never larger than the original. */
export function fitSize(width, height, max = LONG_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const toBlob = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** A JPEG Blob of the photo, or an Error with a message for the person. */
export async function shrinkPhoto(file) {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error('Use a JPEG, PNG or WebP photo');
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch (_) { throw new Error('This photo could not be read. Try another one'); }
  const { width, height } = fitSize(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  // A PNG with transparency gets a white background instead of black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  for (const quality of [0.82, 0.7, 0.55]) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= LIMIT) return blob;
  }
  throw new Error('The photo is too large. Try a smaller one');
}

/** A data: address for showing a Blob (the page's CSP allows data: images, not blob:). */
export const dataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Where a client's photo is served; the version makes a changed photo a new address. */
export const photoUrl = (clientId, version) => `/api/clients/${encodeURIComponent(clientId)}/image?v=${encodeURIComponent(version)}`;
