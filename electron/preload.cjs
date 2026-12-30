const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('yilmazTubeDesktop', {
  getChromeExtensionStatus: () => ipcRenderer.invoke('chrome-extensions:get-status'),
  searchChromeWebStore: (query) =>
    ipcRenderer.invoke('chrome-extensions:search-store', query),
  chooseChromeExtension: () => ipcRenderer.invoke('chrome-extensions:choose'),
  setChromeExtensionEnabled: (enabled) =>
    ipcRenderer.invoke('chrome-extensions:set-enabled', enabled),
  removeChromeExtension: () => ipcRenderer.invoke('chrome-extensions:remove'),
});
