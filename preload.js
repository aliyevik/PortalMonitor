const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pmDesktop', {
  isDesktop: true,
  openPortal: (url, opts) => ipcRenderer.invoke('pm-desktop:open-portal', url, opts),
  setPortalVisible: (visible) => ipcRenderer.invoke('pm-desktop:set-portal-visible', visible),
  clearPortalSession: () => ipcRenderer.invoke('pm-desktop:clear-portal-session'),
  getPortalStatus: () => ipcRenderer.invoke('pm-desktop:get-portal-status'),
  triggerCommand: (cmd) => ipcRenderer.invoke('pm-portal:trigger-command', cmd),
  getUpdateState: () => ipcRenderer.invoke('pm:get-update-state'),
  checkUpdates: () => ipcRenderer.invoke('pm:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('pm:download-update'),
  installUpdate: () => ipcRenderer.invoke('pm:install-update'),
  installLocalSetup: () => ipcRenderer.invoke('pm:install-local-setup'),
  onUpdateState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('pm:update-state', listener);
    return () => ipcRenderer.removeListener('pm:update-state', listener);
  },
});
