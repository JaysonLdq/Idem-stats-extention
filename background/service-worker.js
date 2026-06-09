// Service worker MV3 — coeur de la détection.
// F3 : capture + classification par template matching. F4/F5 : envoi à l'API et fin auto.

import { captureAsBitmap, cropToImageData, looksLikeDigit } from './vision.js';
import { classify, loadTemplates, saveTemplate, templatesReady } from './templates.js';

const POLL_MS = 1500;
let timer = null;
let lastDetected = { red: -1, blue: -1 };

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'ping') {
    sendResponse({ ok: true, ts: Date.now() });
    return;
  }
  if (msg?.type === 'detection:start') {
    startDetection().then(() => sendResponse({ ok: true })).catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg?.type === 'detection:stop') {
    stopDetection();
    sendResponse({ ok: true });
    return;
  }
  if (msg?.type === 'detection:status') {
    sendResponse({ ok: true, running: timer != null, lastDetected });
    return;
  }
  if (msg?.type === 'templates:learn') {
    learnOnce(msg.color, msg.digit).then((r) => sendResponse(r)).catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg?.type === 'templates:status') {
    templatesReady().then(({ okRed, okBlue }) => sendResponse({ ok: true, okRed, okBlue }));
    return true;
  }
});

async function getCalibration() {
  const obj = await chrome.storage.local.get('idem.calibration');
  return obj['idem.calibration'] || null;
}

async function startDetection() {
  stopDetection();
  const cal = await getCalibration();
  if (!cal) throw new Error('not_calibrated');
  const { okRed, okBlue } = await templatesReady();
  if (!okRed || !okBlue) throw new Error('templates_incomplete');
  await chrome.storage.local.set({ 'idem.running': true });
  lastDetected = { red: -1, blue: -1 };
  timer = setInterval(tick, POLL_MS);
}

function stopDetection() {
  if (timer) { clearInterval(timer); timer = null; }
  chrome.storage.local.set({ 'idem.running': false });
}

async function tick() {
  try {
    const cal = await getCalibration();
    if (!cal) return stopDetection();
    const bitmap = await captureAsBitmap();
    const redImg = cropToImageData(bitmap, cal.red, cal.captureW, cal.captureH);
    const blueImg = cropToImageData(bitmap, cal.blue, cal.captureW, cal.captureH);
    if (!looksLikeDigit(redImg) || !looksLikeDigit(blueImg)) return;

    const t = await loadTemplates();
    const red = classify(redImg, t.red);
    const blue = classify(blueImg, t.blue);
    if (red.confidence < 0.05 || blue.confidence < 0.05) return;

    if (red.digit !== lastDetected.red || blue.digit !== lastDetected.blue) {
      lastDetected = { red: red.digit, blue: blue.digit };
      chrome.storage.local.set({ 'idem.lastDetected': lastDetected });
      // F4 enverra le score à l'API ici, en écoutant detection:score côté worker lui-même.
      chrome.runtime.sendMessage({ type: 'detection:score', red: red.digit, blue: blue.digit }).catch(() => {});
    }
  } catch (e) {
    console.warn('[idem-stats] tick error:', e);
  }
}

async function learnOnce(color, digit) {
  const cal = await getCalibration();
  if (!cal) throw new Error('not_calibrated');
  const bitmap = await captureAsBitmap();
  const rect = color === 'red' ? cal.red : cal.blue;
  const img = cropToImageData(bitmap, rect, cal.captureW, cal.captureH);
  await saveTemplate(color, digit, img);
  return { ok: true };
}
