// Narrow, explicit bridge between the page and the main process.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("native", {
  setPreferredPort: (portId) => ipcRenderer.invoke("set-preferred-port", portId),
  onPortList: (cb) => ipcRenderer.on("port-list", (_e, ports) => cb(ports)),
  onPortChosen: (cb) => ipcRenderer.on("port-chosen", (_e, port) => cb(port)),
  onMedia: (cb) => {
    ipcRenderer.on("media", (_e, text) => cb(text));
    ipcRenderer.invoke("get-media").then((text) => cb(text || ""));
  },
  runAction: (action) => ipcRenderer.invoke("run-action", action),
  pickFile: () => ipcRenderer.invoke("pick-file"),
  getSettings: () => ipcRenderer.invoke("get-settings"),
  setSettings: (patch) => ipcRenderer.invoke("set-settings", patch),
  version: () => ipcRenderer.invoke("app-version"),
  reconnectSoon: (delayMs) => ipcRenderer.invoke("reconnect-soon", delayMs),
  onAppUpdate: (cb) => {
    ipcRenderer.on("app-update", (_e, u) => cb(u));
    ipcRenderer.invoke("get-app-update").then(cb);
  },
  installAppUpdate: () => ipcRenderer.invoke("install-app-update"),
  latestFirmware: () => ipcRenderer.invoke("latest-firmware"),
  downloadFirmware: (url) => ipcRenderer.invoke("download-firmware", url),
});
