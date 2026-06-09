// Client API minimal pour le popup et le service worker. ES module.

import { get, KEYS } from './storage.js';

async function call(path, init = {}) {
  const base = (await get(KEYS.apiBase, 'http://localhost:3000')).replace(/\/$/, '');
  const token = await get(KEYS.token);
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(base + path, { ...init, headers });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.error) || `http_${res.status}`);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

export const api = {
  login: (pseudo, password) => call('/auth/login', { method: 'POST', body: JSON.stringify({ pseudo, password }) }),
  me: () => call('/me'),
  listMyMatches: () => call('/matches?scope=me'),
  getMatch: (id) => call(`/matches/${id}`),
  joinMatch: (code) => call('/matches/join', { method: 'POST', body: JSON.stringify({ code }) }),
  patchScore: (id, scoreP1, scoreP2) =>
    call(`/matches/${id}/score`, { method: 'PATCH', body: JSON.stringify({ scoreP1, scoreP2, source: 'extension' }) }),
  finish: (id) => call(`/matches/${id}/finish`, { method: 'POST' }),
};
