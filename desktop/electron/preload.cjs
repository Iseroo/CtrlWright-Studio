// Narrow, explicit bridge between the page and the main process.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("native", {
  setPreferredPort: (portId, silent) => ipcRenderer.invoke("set-preferred-port", portId, silent),
  onPortList: (cb) => ipcRenderer.on("port-list", (_e, ports) => cb(ports)),
  onPortChosen: (cb) => ipcRenderer.on("port-chosen", (_e, port) => cb(port)),
  onMedia: (cb) => {
    ipcRenderer.on("media", (_e, text) => cb(text));
    ipcRenderer.invoke("get-media").then((text) => cb(text || ""));
  },
  onVolume: (cb) => {
    ipcRenderer.on("volume", (_e, v) => cb(v));
    ipcRenderer.invoke("get-volume").then((v) => v && cb(v));
  },
  onPcLock: (cb) => {
    ipcRenderer.on("pc-lock", (_e, locked) => cb(locked));
    ipcRenderer.invoke("get-pc-lock").then(cb);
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
  typeText: (text) => ipcRenderer.invoke("type-text", text),
  audioOutputs: () => ipcRenderer.invoke("audio-outputs"),
  programIcon: (file) => ipcRenderer.invoke("program-icon", file),
  onPcSleep: (cb) => ipcRenderer.on("pc-sleep", (_e, asleep) => cb(asleep)),
  onForeground: (cb) => ipcRenderer.on("foreground", (_e, fg) => cb(fg)),
});
