const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('yilmazTubeDesktop', {
  getChromeExtensionStatus: () => ipcRenderer.invoke('chrome-extensions:get-status'),
  chooseChromeExtension: () => ipcRenderer.invoke('chrome-extensions:choose'),
  setChromeExtensionEnabled: (enabled) =>
    ipcRenderer.invoke('chrome-extensions:set-enabled', enabled),
  removeChromeExtension: () => ipcRenderer.invoke('chrome-extensions:remove'),
});
