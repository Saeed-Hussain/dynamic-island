const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('panel', {
  onState: (fn) => ipcRenderer.on('state', (_e, state) => fn(state)),
  onSection: (fn) => ipcRenderer.on('section', (_e, name) => fn(name)),
  change: (change) => ipcRenderer.send('change', change),
  startup: (on) => ipcRenderer.send('startup', on),
  update: (action) => ipcRenderer.send('update', action),
  privacySettings: () => ipcRenderer.send('privacy-settings'),
});
