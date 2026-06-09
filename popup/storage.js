// Petit wrapper Promise sur chrome.storage.local. ES module.

const NS = 'idem.';

export async function get(key, def = null) {
  const k = NS + key;
  const obj = await chrome.storage.local.get(k);
  return obj[k] ?? def;
}

export async function set(key, value) {
  await chrome.storage.local.set({ [NS + key]: value });
}

export async function remove(...keys) {
  await chrome.storage.local.remove(keys.map((k) => NS + k));
}

export const KEYS = {
  apiBase: 'apiBase',
  token: 'token',
  pseudo: 'pseudo',
  matchId: 'matchId',
  // calibration : { tabId, viewportW, viewportH, red: {x,y,w,h}, blue: {x,y,w,h} }
  calibration: 'calibration',
  running: 'running',
};
