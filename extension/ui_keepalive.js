// Bridge between http://127.0.0.1:8780 UI and the extension.
// Marks the page so the UI knows the extension is installed, wakes the service worker on demand,
// and keeps it alive while the UI is open.
(function () {
  document.documentElement.setAttribute('data-pm-ext', '1');

  let port = null;
  function connect() {
    try {
      port = chrome.runtime.connect({ name: 'pm-ui' });
      port.onDisconnect.addListener(() => { port = null; setTimeout(connect, 1000); });
    } catch (_) { setTimeout(connect, 2000); }
  }
  connect();

  setInterval(() => {
    try { if (port) port.postMessage({ ping: Date.now() }); } catch (_) {}
  }, 10000);

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__pmWake !== true) return;
    try { chrome.runtime.sendMessage({ type: 'PM_WAKE' }, () => void chrome.runtime.lastError); } catch (_) {}
  });
})();
