const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__pmBridge', {
  forwardJson: (capture) => ipcRenderer.send('pm-portal:json-capture', capture),
  forwardPick: (picked) => ipcRenderer.send('pm-portal:picked', picked),
  recordStep: (step) => ipcRenderer.send('pm-portal:rec-step', step),
  getRecState: () => ipcRenderer.invoke('pm-portal:rec-get-state'),
});

window.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return;
  if (event.data.__pmType === 'JSON_CAPTURE' && event.source === window) {
    ipcRenderer.send('pm-portal:json-capture', event.data.capture);
  }
  if (event.data.__pmType === 'PM_REC_STEP') {
    ipcRenderer.send('pm-portal:rec-step', event.data.step);
  }
  if (event.data.__pmType === 'PM_REC_START' && event.source === window) {
    ipcRenderer.invoke('pm-portal:rec-start', event.data.opts || {}).then((state) => {
      window.postMessage({ __pmType: 'PM_REC_STATE', state }, '*');
    }).catch(() => {});
  }
  if (event.data.__pmType === 'PM_REC_STOP' && event.source === window) {
    ipcRenderer.invoke('pm-portal:rec-stop').then((state) => {
      window.postMessage({ __pmType: 'PM_REC_STATE', state }, '*');
    }).catch(() => {});
  }
  if (event.data.__pmType === 'PM_REC_CANCEL' && event.source === window) {
    ipcRenderer.invoke('pm-portal:rec-cancel').then((state) => {
      window.postMessage({ __pmType: 'PM_REC_STATE', state }, '*');
    }).catch(() => {});
  }
});

ipcRenderer.on('pm-portal:rec-state', (_e, state) => {
  window.postMessage({ __pmType: 'PM_REC_STATE', state }, '*');
});
