// Popup : routing 3 vues (login → match → running), persistance via chrome.storage.

import { get, set, remove, KEYS } from './storage.js';
import { api } from './api.js';

const $ = (id) => document.getElementById(id);

const views = {
  login: $('view-login'),
  match: $('view-match'),
  running: $('view-running'),
};

function show(name) {
  for (const k of Object.keys(views)) views[k].classList.toggle('hidden', k !== name);
}

async function refreshHeader() {
  const pseudo = await get(KEYS.pseudo);
  $('who').textContent = pseudo ? `@${pseudo}` : '';
}

async function bootstrap() {
  const apiBase = await get(KEYS.apiBase, 'http://localhost:3000');
  $('api-base').value = apiBase;

  const token = await get(KEYS.token);
  if (!token) { show('login'); return; }

  try {
    const me = await api.me();
    await set(KEYS.pseudo, me.pseudo);
  } catch {
    await remove(KEYS.token, KEYS.pseudo);
    show('login'); return;
  }
  refreshHeader();

  const matchId = await get(KEYS.matchId);
  if (matchId) {
    await renderRunning();
    show('running');
  } else {
    await renderMatchList();
    show('match');
  }
}

// ── login ──
$('btn-login').addEventListener('click', async () => {
  $('login-error').textContent = '';
  const pseudo = $('pseudo').value.trim();
  const password = $('password').value;
  const apiBase = $('api-base').value.trim() || 'http://localhost:3000';
  if (pseudo.length < 3 || password.length < 6) {
    $('login-error').textContent = 'Pseudo 3+ chars et mot de passe 6+ chars.';
    return;
  }
  await set(KEYS.apiBase, apiBase);
  try {
    const { token, user } = await api.login(pseudo, password);
    await set(KEYS.token, token);
    await set(KEYS.pseudo, user.pseudo);
    refreshHeader();
    await renderMatchList();
    show('match');
  } catch (e) {
    $('login-error').textContent = humanize(e);
  }
});

// ── match list ──
async function renderMatchList() {
  $('match-error').textContent = '';
  const list = $('match-list');
  // On nettoie sans innerHTML pour passer la validation Firefox (no dynamic innerHTML).
  clear(list);
  list.appendChild(makeStub('Chargement…'));
  try {
    const matches = await api.listMyMatches();
    clear(list);
    const usable = matches.filter((m) => m.status === 'active' || m.status === 'pending');
    if (usable.length === 0) {
      list.appendChild(makeStub('Aucun match actif. Crée-en un dans la web app ou rejoins-en un avec un code.'));
      return;
    }
    for (const m of usable) {
      list.appendChild(makeMatchRow(m));
    }
  } catch (e) {
    clear(list);
    $('match-error').textContent = humanize(e);
  }
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function makeStub(text) {
  const li = document.createElement('li');
  li.className = 'muted small';
  li.style.border = 'none';
  li.style.background = 'none';
  li.textContent = text;
  return li;
}

// Construit une ligne <li> via DOM API (pas d'innerHTML — exigence Firefox AMO).
function makeMatchRow(m) {
  const li = document.createElement('li');
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = m.status === 'active' ? 'var(--accent)' : 'var(--muted)';
  const game = document.createElement('span');
  game.className = 'game';
  game.textContent = m.game; // textContent → pas d'injection
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = m.status === 'pending'
    ? 'pending · ' + (m.code ?? '—')
    : `${m.scoreP1}–${m.scoreP2}`;
  li.appendChild(dot);
  li.appendChild(game);
  li.appendChild(meta);
  li.addEventListener('click', async () => {
    await set(KEYS.matchId, m.id);
    await renderRunning();
    show('running');
  });
  return li;
}

$('btn-refresh-matches').addEventListener('click', renderMatchList);

$('btn-join').addEventListener('click', async () => {
  $('match-error').textContent = '';
  const code = $('code-input').value.trim().toUpperCase();
  if (code.length < 4) { $('match-error').textContent = 'Code trop court.'; return; }
  try {
    const m = await api.joinMatch(code);
    await set(KEYS.matchId, m.id);
    await renderRunning();
    show('running');
  } catch (e) {
    $('match-error').textContent = humanize(e);
  }
});

$('btn-logout').addEventListener('click', async () => {
  await remove(KEYS.token, KEYS.pseudo, KEYS.matchId);
  refreshHeader();
  show('login');
});

// ── running ──
async function renderRunning() {
  const matchId = await get(KEYS.matchId);
  if (!matchId) return;
  try {
    const m = await api.getMatch(matchId);
    $('score-p1').textContent = m.scoreP1;
    $('score-p2').textContent = m.scoreP2;
    $('run-info').textContent = m.status === 'pending'
      ? `En attente · code ${m.code ?? '—'}`
      : `Status : ${m.status}`;
  } catch (e) {
    $('run-info').textContent = humanize(e);
  }
}

$('btn-change-match').addEventListener('click', async () => {
  await remove(KEYS.matchId);
  await renderMatchList();
  show('match');
});

// Calibration : ouvre une page interne avec la capture de l'onglet actif et 2 rectangles à tracer.
$('btn-calibrate').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) { $('run-info').textContent = 'Aucun onglet actif.'; return; }
  if (!tab.url?.includes('crazygames.com')) {
    $('run-info').textContent = 'Ouvre Basket Random sur CrazyGames d\'abord.';
    return;
  }
  const url = chrome.runtime.getURL('calibrate/calibrate.html') + '?tabId=' + tab.id;
  await chrome.tabs.create({ url });
  window.close();
});

// Démarrer la détection : la boucle de capture/classification tourne dans le service worker.
$('btn-start').addEventListener('click', async () => {
  $('run-info').textContent = 'Démarrage…';
  const res = await chrome.runtime.sendMessage({ type: 'detection:start' });
  if (!res?.ok) {
    $('run-info').textContent = res?.error === 'not_calibrated'
      ? 'Calibre d\'abord les zones.'
      : res?.error === 'templates_incomplete'
        ? 'Apprends d\'abord les 12 chiffres (0..5 × 2 couleurs).'
        : 'Erreur : ' + (res?.error || 'inconnue');
    return;
  }
  $('run-info').textContent = 'Détection active. Le score se mettra à jour automatiquement.';
  $('btn-stop').classList.remove('hidden');
  $('btn-start').classList.add('hidden');
});

$('btn-stop').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'detection:stop' });
  $('run-info').textContent = 'Détection arrêtée.';
  $('btn-stop').classList.add('hidden');
  $('btn-start').classList.remove('hidden');
});

// Apprentissage d'un chiffre 0..5 pour rouge/bleu — capture la zone telle qu'affichée à l'instant t.
$('btn-learn').addEventListener('click', async () => {
  const color = $('learn-color').value;
  const digit = Number($('learn-digit').value);
  $('learn-status').textContent = 'Capture…';
  const res = await chrome.runtime.sendMessage({ type: 'templates:learn', color, digit });
  if (!res?.ok) {
    $('learn-status').textContent = 'Erreur : ' + (res?.error || 'inconnue');
    return;
  }
  const st = await chrome.runtime.sendMessage({ type: 'templates:status' });
  const remaining = (st.okRed ? 0 : 6) + (st.okBlue ? 0 : 6);
  $('learn-status').textContent = `Appris ${color}=${digit}. Templates manquants : ${remaining}`;
});

// remonte au popup quand la calibration vient d'être sauvegardée + score live
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'calibration:saved') {
    $('run-info').textContent = 'Zones calibrées. Apprends les chiffres puis démarre la détection.';
  }
  if (msg?.type === 'detection:score') {
    $('score-p1').textContent = msg.red;
    $('score-p2').textContent = msg.blue;
  }
  if (msg?.type === 'detection:done') {
    $('run-info').textContent = `Match terminé. Score final ${msg.red}–${msg.blue}. Le résultat est dans l'API.`;
    $('btn-stop').classList.add('hidden');
    $('btn-start').classList.remove('hidden');
  }
});

function humanize(e) {
  if (!e || !e.message) return 'Erreur inconnue';
  const m = e.message;
  if (m === 'invalid_credentials') return 'Identifiants incorrects.';
  if (m === 'validation_error') return 'Champs invalides.';
  if (m === 'unauthorized') return 'Session expirée. Reconnecte-toi.';
  if (m === 'match_not_found') return 'Code invalide.';
  if (m === 'match_not_pending') return 'Ce match n\'est plus en attente.';
  return m;
}

bootstrap();
