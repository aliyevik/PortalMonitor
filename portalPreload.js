const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__pmBridge', {
  forwardJson: (capture) => ipcRenderer.send('pm-portal:json-capture', capture),
  forwardPick: (picked) => ipcRenderer.send('pm-portal:picked', picked),
  analyzeInvoices: () => ipcRenderer.invoke('pm-portal:analyze-invoices'),
  fetchFullInvoices: () => ipcRenderer.invoke('pm-portal:fetch-full-invoices'),
});

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data.__pmType === 'JSON_CAPTURE') {
    ipcRenderer.send('pm-portal:json-capture', event.data.capture);
  }
  if (event.data.__pmType === 'PICKED') {
    ipcRenderer.send('pm-portal:picked', event.data.picked);
  }
  if (event.data.__pmType === 'QUICK_ANALYZE') {
    ipcRenderer.invoke('pm-portal:analyze-invoices').then((res) => {
      window.postMessage({ __pmType: 'QUICK_ANALYZE_RES', res }, '*');
    }).catch((err) => {
      window.postMessage({ __pmType: 'QUICK_ANALYZE_RES', res: { ok: false, error: err.message } }, '*');
    });
  }
  if (event.data.__pmType === 'QUICK_FETCH') {
    ipcRenderer.invoke('pm-portal:fetch-full-invoices').then((res) => {
      window.postMessage({ __pmType: 'QUICK_FETCH_RES', res }, '*');
    }).catch((err) => {
      window.postMessage({ __pmType: 'QUICK_FETCH_RES', res: { ok: false, error: err.message } }, '*');
    });
  }
});
