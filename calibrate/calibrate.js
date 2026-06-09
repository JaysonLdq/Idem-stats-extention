// Page de calibration : affiche une capture de l'onglet Basket Random et laisse le user
// tracer 2 rectangles (rouge gauche, bleu droite). Les coordonnées sont stockées en
// pixels de la capture (que le service worker recapturera plus tard à la même DPI).

import { set, KEYS } from '../popup/storage.js';

const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tabId'));

const img = document.getElementById('snap');
const stage = document.getElementById('stage');
const boxRed = document.getElementById('box-red');
const boxBlue = document.getElementById('box-blue');
const drag = document.getElementById('drag');
const stepLabel = document.getElementById('step-label');
const btnSave = document.getElementById('btn-save');
const btnRedo = document.getElementById('btn-redo');

let step = 0; // 0 = rouge, 1 = bleu, 2 = prêt
const rects = [null, null]; // {x, y, w, h} en pixels CAPTURE

let dragStart = null;
let imgScale = 1;
let imgNaturalW = 0;
let imgNaturalH = 0;

// 1. capture l'onglet
(async () => {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format: 'png' });
    img.src = dataUrl;
    img.addEventListener('load', () => {
      imgNaturalW = img.naturalWidth;
      imgNaturalH = img.naturalHeight;
      imgScale = img.clientWidth / imgNaturalW;
      window.addEventListener('resize', () => { imgScale = img.clientWidth / imgNaturalW; redraw(); });
      bindDrag();
    });
  } catch (e) {
    alert('Capture impossible : ' + e.message);
  }
})();

function bindDrag() {
  stage.addEventListener('mousedown', (e) => {
    if (step >= 2) return;
    const rect = img.getBoundingClientRect();
    dragStart = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    drag.classList.remove('hidden');
    setBox(drag, dragStart.x, dragStart.y, 1, 1);
  });
  stage.addEventListener('mousemove', (e) => {
    if (!dragStart) return;
    const rect = img.getBoundingClientRect();
    const cur = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const x = Math.min(dragStart.x, cur.x);
    const y = Math.min(dragStart.y, cur.y);
    const w = Math.abs(cur.x - dragStart.x);
    const h = Math.abs(cur.y - dragStart.y);
    setBox(drag, x, y, w, h);
  });
  stage.addEventListener('mouseup', (e) => {
    if (!dragStart) return;
    const rect = img.getBoundingClientRect();
    const cur = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const xCSS = Math.min(dragStart.x, cur.x);
    const yCSS = Math.min(dragStart.y, cur.y);
    const wCSS = Math.abs(cur.x - dragStart.x);
    const hCSS = Math.abs(cur.y - dragStart.y);
    dragStart = null;
    drag.classList.add('hidden');
    if (wCSS < 8 || hCSS < 8) return; // mini-clic ignoré
    // conversion CSS → coords de la CAPTURE (qui peut être plus grosse)
    const r = { x: Math.round(xCSS / imgScale), y: Math.round(yCSS / imgScale), w: Math.round(wCSS / imgScale), h: Math.round(hCSS / imgScale) };
    rects[step] = r;
    step += 1;
    redraw();
  });
}

function setBox(el, x, y, w, h) {
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.width = w + 'px';
  el.style.height = h + 'px';
}

function redraw() {
  const apply = (el, r) => {
    if (!r) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    setBox(el, r.x * imgScale, r.y * imgScale, r.w * imgScale, r.h * imgScale);
  };
  apply(boxRed, rects[0]);
  apply(boxBlue, rects[1]);
  if (step === 0) stepLabel.innerHTML = '1/2 — zone <strong style="color:#FF6B57">ROUGE</strong>';
  else if (step === 1) stepLabel.innerHTML = '2/2 — zone <strong style="color:#5B8CFF">BLEUE</strong>';
  else stepLabel.textContent = 'Prêt à sauvegarder';
  btnSave.disabled = !(rects[0] && rects[1]);
}

btnRedo.addEventListener('click', () => {
  rects[0] = null; rects[1] = null; step = 0;
  redraw();
});

btnSave.addEventListener('click', async () => {
  await set(KEYS.calibration, {
    tabId,
    captureW: imgNaturalW,
    captureH: imgNaturalH,
    red: rects[0],
    blue: rects[1],
    savedAt: Date.now(),
  });
  // notifie le popup (s'il est ouvert) et ferme la page
  chrome.runtime.sendMessage({ type: 'calibration:saved' });
  setTimeout(() => window.close(), 200);
});
