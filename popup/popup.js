// Popup : routing 3 vues (login → match → running), persistance via chrome.storage.
// F1 livre les vues login + skeleton. Les features suivantes brancheront la calibration,
// la capture et l'envoi.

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
  // API par défaut
  const apiBase = await get(KEYS.apiBase, 'http://localhost:3000');
  $('api-base').value = apiBase;

  const token = await get(KEYS.token);
  if (!token) { show('login'); return; }

  // session ?
  try {
    const me = await api.me();
    await set(KEYS.pseudo, me.pseudo);
  } catch {
    await remove(KEYS.token, KEYS.pseudo);
    show('login'); return;
  }
  refreshHeader();

  // route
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
  list.innerHTML = '<li class="muted small" style="border:none;background:none;">Chargement…</li>';
  try {
    const matches = await api.listMyMatches();
    list.innerHTML = '';
    const usable = matches.filter((m) => m.status === 'active' || m.status === 'pending');
    if (usable.length === 0) {
      list.innerHTML = '<li class="muted small" style="border:none;background:none;">Aucun match actif. Crée-en un dans la web app ou rejoins-en un avec un code.</li>';
      return;
    }
    for (const m of usable) {
      const li = document.createElement('li');
      li.innerHTML = `
        <span class="dot" style="background: ${m.status === 'active' ? 'var(--accent)' : 'var(--muted)'}"></span>
        <span class="game">${escapeHtml(m.game)}</span>
        <span class="meta">${m.status === 'pending' ? 'pending · ' + (m.code ?? '—') : `${m.scoreP1}–${m.scoreP2}`}</span>`;
      li.addEventListener('click', async () => {
        await set(KEYS.matchId, m.id);
        await renderRunning();
        show('running');
      });
      list.appendChild(li);
    }
  } catch (e) {
    list.innerHTML = '';
    $('match-error').textContent = humanize(e);
  }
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

// ── running (les actions des branches suivantes vont s'y greffer) ──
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

// Démarrer la détection : disponible en F3 (capture + template matching).
$('btn-start').addEventListener('click', async () => {
  const cal = await get(KEYS.calibration);
  if (!cal) { $('run-info').textContent = 'Calibre d\'abord les zones.'; return; }
  $('run-info').textContent = 'Détection : disponible en F3 (capture + template matching).';
});

// remonte au popup quand la calibration vient d'être sauvegardée (utile si la page reste ouverte)
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'calibration:saved') {
    $('run-info').textContent = 'Zones calibrées. Tu peux démarrer la détection.';
  }
});

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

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
