// Service worker MV3 — coeur de la détection.
// F3 : capture + classification. F4 : envoi à l'API au changement de score + fin auto à 5.

import { captureAsBitmap, cropToImageData, looksLikeDigit } from './vision.js';
import { classify, loadTemplates, saveTemplate, templatesReady } from './templates.js';
import { api } from '../popup/api.js';

const POLL_MS = 1500;
const TARGET_SCORE = 5; // basket_random : premier à 5

let timer = null;
let lastDetected = { red: -1, blue: -1 };
let inflight = false;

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
    stopDetection('user');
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

async function getMatchId() {
  const obj = await chrome.storage.local.get('idem.matchId');
  return obj['idem.matchId'] || null;
}

async function startDetection() {
  stopDetection('restart');
  const cal = await getCalibration();
  if (!cal) throw new Error('not_calibrated');
  const matchId = await getMatchId();
  if (!matchId) throw new Error('no_match_selected');
  const { okRed, okBlue } = await templatesReady();
  if (!okRed || !okBlue) throw new Error('templates_incomplete');
  await chrome.storage.local.set({ 'idem.running': true });
  lastDetected = { red: -1, blue: -1 };
  timer = setInterval(tick, POLL_MS);
}

function stopDetection(reason = 'unknown') {
  if (timer) { clearInterval(timer); timer = null; }
  chrome.storage.local.set({ 'idem.running': false, 'idem.stopReason': reason });
}

async function tick() {
  if (inflight) return; // évite l'empilement si l'API est lente
  inflight = true;
  try {
    const cal = await getCalibration();
    if (!cal) return stopDetection('no_calibration');
    const matchId = await getMatchId();
    if (!matchId) return stopDetection('no_match');

    const bitmap = await captureAsBitmap();
    const redImg = cropToImageData(bitmap, cal.red, cal.captureW, cal.captureH);
    const blueImg = cropToImageData(bitmap, cal.blue, cal.captureW, cal.captureH);
    if (!looksLikeDigit(redImg) || !looksLikeDigit(blueImg)) return; // pub / transition

    const t = await loadTemplates();
    const red = classify(redImg, t.red);
    const blue = classify(blueImg, t.blue);
    if (red.confidence < 0.05 || blue.confidence < 0.05) return;

    const changed = red.digit !== lastDetected.red || blue.digit !== lastDetected.blue;
    if (!changed) return;

    // Garde-fou : le score ne peut que monter ou redescendre à 0 (nouveau match) — on rejette
    // les sauts impossibles type "5 → 2" qui trahissent une mauvaise classification.
    if (lastDetected.red >= 0 && red.digit !== 0 && red.digit < lastDetected.red) return;
    if (lastDetected.blue >= 0 && blue.digit !== 0 && blue.digit < lastDetected.blue) return;

    lastDetected = { red: red.digit, blue: blue.digit };
    chrome.storage.local.set({ 'idem.lastDetected': lastDetected });

    // Broadcast au popup (live UI)
    chrome.runtime.sendMessage({ type: 'detection:score', red: red.digit, blue: blue.digit }).catch(() => {});

    // Envoi API
    try {
      await api.patchScore(matchId, red.digit, blue.digit);
    } catch (e) {
      // Si l'API renvoie 409 (match déjà terminé) ou 401 (token expiré), on stoppe proprement.
      if (e?.status === 401) return stopDetection('unauthorized');
      if (e?.status === 409) return stopDetection('match_closed');
      console.warn('[idem-stats] patchScore failed:', e);
    }

    // Fin auto si un camp atteint 5. L'API auto-finalise déjà côté serveur pour basket_random,
    // mais on appelle finish() en filet de sécurité et on stoppe.
    if (red.digit >= TARGET_SCORE || blue.digit >= TARGET_SCORE) {
      try { await api.finish(matchId); } catch { /* déjà fini côté serveur — ok */ }
      stopDetection('match_finished');
      chrome.runtime.sendMessage({
        type: 'detection:done',
        red: red.digit, blue: blue.digit,
      }).catch(() => {});
    }
  } catch (e) {
    console.warn('[idem-stats] tick error:', e);
  } finally {
    inflight = false;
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
