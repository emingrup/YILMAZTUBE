const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('yilmazTubeDesktop', {
  getChromeExtensionStatus: () => ipcRenderer.invoke('chrome-extensions:get-status'),
  installYoutubeTvExtension: () => ipcRenderer.invoke('chrome-extensions:install-youtube-tv'),
  chooseChromeExtension: () => ipcRenderer.invoke('chrome-extensions:choose'),
  setChromeExtensionEnabled: (enabled) =>
    ipcRenderer.invoke('chrome-extensions:set-enabled', enabled),
  removeChromeExtension: () => ipcRenderer.invoke('chrome-extensions:remove'),
  getChromeStoreExtensionsStatus: () =>
    ipcRenderer.invoke('chrome-store-extensions:get-status'),
  installChromeStoreExtension: (extensionId) =>
    ipcRenderer.invoke('chrome-store-extensions:install', extensionId),
  setChromeStoreExtensionEnabled: (extensionId, enabled) =>
    ipcRenderer.invoke('chrome-store-extensions:set-enabled', extensionId, enabled),
  removeChromeStoreExtension: (extensionId) =>
    ipcRenderer.invoke('chrome-store-extensions:remove', extensionId),
});
