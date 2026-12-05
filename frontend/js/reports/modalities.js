// Modality and test definitions from the backend, loaded once.
import { api } from '../api.js';

let cache;

/** @returns {Promise<Array<{key: string, name: string, equipmentType: string, tests: Array<{key, title, tolerance, options, defaults}>}>>} */
export function modalities() {
  if (!cache) {
    cache = api('/api/reports/modalities').then((r) => {
      if (!r.ok) { cache = null; throw new Error('Could not load the modalities'); }
      return r.data;
    });
  }
  return cache;
}

export async function modality(key) {
  return (await modalities()).find((m) => m.key === key);
}
