// Service worker MV3 — héberge le coeur de la boucle de détection.
// F1 : squelette + handler "ping" pour debug.
// F4/F5 : capture, template matching et envoi de score viennent se greffer ici via messages.

const POLL_MS = 1500;

let timer = null;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'ping') {
    sendResponse({ ok: true, ts: Date.now() });
    return; // synchronous response
  }
  if (msg?.type === 'detection:start') {
    startDetection().then(() => sendResponse({ ok: true })).catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true; // async
  }
  if (msg?.type === 'detection:stop') {
    stopDetection();
    sendResponse({ ok: true });
    return;
  }
});

async function startDetection() {
  // boucle effective branchée à la F4 (capture + classification + envoi)
  stopDetection();
  timer = setInterval(async () => {
    // no-op pour l'instant
  }, POLL_MS);
}

function stopDetection() {
  if (timer) { clearInterval(timer); timer = null; }
}
