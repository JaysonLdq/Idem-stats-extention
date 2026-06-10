// Service worker MV3 — coeur de la détection.
// F3 : capture + classification. F4 : envoi à l'API au changement de score + fin auto à 5.

import { captureAsBitmap, cropToImageData, looksLikeDigit } from './vision.js';
import { classify, loadTemplates, saveTemplate, templatesReady } from './templates.js';
import { api } from '../popup/api.js';

const POLL_MS = 1500;
const TARGET_SCORE = 5; // basket_random : premier à 5
// Nom d'alarme partagé. chrome.alarms réveille le service worker périodiquement,
// contrairement à setInterval qui meurt avec le worker (MV3 event-driven).
const ALARM_NAME = 'idem.detection.tick';
const ALARM_PERIOD_MIN = 1 / 60; // 1 seconde — le min raisonnable pour chrome.alarms

// État restauré depuis storage à chaque démarrage du worker (qui peut être tué/relancé
// à tout moment en MV3). Le storage est la source de vérité, pas les globales.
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
    stopDetection('user').then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'detection:status') {
    isRunning().then((running) => sendResponse({ ok: true, running, lastDetected }));
    return true;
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

// L'alarme réveille le worker même s'il était endormi. C'est elle qui tient
// la boucle de scan, à la place de setInterval (qui mourrait avec le worker).
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) tick().catch((e) => console.warn('[idem-stats] tick:', e));
});

// Quand le worker redémarre après avoir été tué, on récupère l'état "running"
// depuis storage. Si une détection était en cours, on re-crée l'alarme.
chrome.runtime.onStartup.addListener(restoreFromStorage);
chrome.runtime.onInstalled.addListener(restoreFromStorage);

async function restoreFromStorage() {
  const obj = await chrome.storage.local.get(['idem.running', 'idem.lastDetected']);
  if (obj['idem.lastDetected']) lastDetected = obj['idem.lastDetected'];
  if (obj['idem.running'] === true) {
    const existing = await chrome.alarms.get(ALARM_NAME);
    if (!existing) chrome.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_PERIOD_MIN });
  }
}

async function isRunning() {
  const a = await chrome.alarms.get(ALARM_NAME);
  return !!a;
}

async function getCalibration() {
  const obj = await chrome.storage.local.get('idem.calibration');
  return obj['idem.calibration'] || null;
}

async function getMatchId() {
  const obj = await chrome.storage.local.get('idem.matchId');
  return obj['idem.matchId'] || null;
}

async function startDetection() {
  await stopDetection('restart');
  const cal = await getCalibration();
  if (!cal) throw new Error('not_calibrated');
  const matchId = await getMatchId();
  if (!matchId) throw new Error('no_match_selected');
  const { okRed, okBlue } = await templatesReady();
  if (!okRed || !okBlue) throw new Error('templates_incomplete');
  await chrome.storage.local.set({ 'idem.running': true });
  lastDetected = { red: -1, blue: -1 };
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_PERIOD_MIN });
  // Premier tick immédiat — l'alarme commence à 1s, sinon on attend pour rien.
  tick().catch(() => {});
}

async function stopDetection(reason = 'unknown') {
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.storage.local.set({ 'idem.running': false, 'idem.stopReason': reason });
}

async function tick() {
  if (inflight) return; // évite l'empilement si l'API est lente
  inflight = true;
  try {
    const cal = await getCalibration();
    if (!cal) { await stopDetection('no_calibration'); return; }
    const matchId = await getMatchId();
    if (!matchId) { await stopDetection('no_match'); return; }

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
      if (e?.status === 401) { await stopDetection('unauthorized'); return; }
      if (e?.status === 409) { await stopDetection('match_closed'); return; }
      console.warn('[idem-stats] patchScore failed:', e);
    }

    // Fin auto si un camp atteint 5. L'API auto-finalise déjà côté serveur pour basket_random,
    // mais on appelle finish() en filet de sécurité et on stoppe.
    if (red.digit >= TARGET_SCORE || blue.digit >= TARGET_SCORE) {
      try { await api.finish(matchId); } catch { /* déjà fini côté serveur — ok */ }
      await stopDetection('match_finished');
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
