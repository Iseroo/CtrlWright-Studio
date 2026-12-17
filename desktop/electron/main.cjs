// Electron main process: window, tray, serial-port selection, running PC actions, typing text for the pad, the PC's
// lock, sleep and volume state for the pad, the program in front (automatic profiles), and updates from GitHub releases.
const { app, BrowserWindow, Menu, Tray, ipcMain, dialog, shell, nativeImage, nativeTheme, powerMonitor } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ESPRESSIF_VID = 0x303a;
let silentPick = false;
function autoConnect(fresh) {
  if (win && !win.isDestroyed())
    win.webContents.executeJavaScript(`window.__padAutoConnect && window.__padAutoConnect(${fresh ? "true" : "false"})`, true).catch(() => {});
}
const DEV_URL = process.env.CTRLWRIGHT_DEV_URL || "";
const settingsFile = () => path.join(app.getPath("userData"), "app-settings.json");

let win = null;
let tray = null;
let quitting = false;
let preferredPortId = null;
let settings = {
  closeToTray: false, startWithWindows: false, checkUpdates: true, lockWithPc: true, sleepWithPc: true,
  autoProfile: false, autoRules: [], autoFallback: -1,
};

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) };
  } catch { /* first run */ }
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch { /* read-only location: keep running */ }
}

function iconPath() {
  return path.join(__dirname, "icon.png");
}

function titleBarColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? "#14161a" : "#f3f4f6", symbolColor: dark ? "#e5e7eb" : "#1f2933", height: 44 };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 980,
    minHeight: 660,
    show: false,
    icon: iconPath(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#14161a" : "#f3f4f6",
    titleBarStyle: "hidden",
    titleBarOverlay: titleBarColors(),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();

  const ses = win.webContents.session;
  // Web Serial: the page asks for a port, we decide which one it gets.
  // a pad was plugged in: the page connects on its own (unless the user disconnected on purpose and it is still the same plug)
  ses.on("serial-port-added", (_e, port) => {
    if (Number(port.vendorId) !== ESPRESSIF_VID) return;
    setTimeout(() => autoConnect(true), 1200);        // give the OS a moment to finish setting the port up
  });
  ses.on("select-serial-port", (event, portList, _webContents, callback) => {
    event.preventDefault();
    const ports = portList.map((p) => ({
      portId: p.portId,
      name: p.portName || p.displayName || p.portId,
      label: p.displayName || p.portName || "Serial port",
      isPad: Number(p.vendorId) === ESPRESSIF_VID,
    }));
    const wanted = preferredPortId && ports.find((p) => p.portId === preferredPortId);
    const pads = ports.filter((p) => p.isPad);
    const pick = wanted || (pads.length === 1 ? pads[0] : null);
    preferredPortId = null;
    if (!pick && silentPick) { callback(""); return; }   // automatic attempt: never open the chooser
    if (pick) {
      win.webContents.send("port-chosen", pick);
      callback(pick.portId);
    } else {
      win.webContents.send("port-list", ports);     // let the user choose, then the page asks again
      callback("");
    }
  });
  // WebHID: only the pad, for its Bluetooth data channel (a vendor-defined report; keyboard reports stay with Windows)
  ses.on("select-hid-device", (event, details, callback) => {
    event.preventDefault();
    const pad = details.deviceList.find((d) => Number(d.vendorId) === ESPRESSIF_VID);
    callback(pad ? pad.deviceId : "");
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === "serial" || permission === "hid");
  ses.setDevicePermissionHandler((details) =>
    details.deviceType === "serial" || (details.deviceType === "hid" && Number(details.device && details.device.vendorId) === ESPRESSIF_VID));
  ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  win.once("ready-to-show", () => win.show());
  win.on("close", (e) => {
    if (!quitting && settings.closeToTray) {
      e.preventDefault();
      win.hide();
      ensureTray();
    }
  });
  win.on("closed", () => (win = null));
  nativeTheme.on("updated", () => win && win.setTitleBarOverlay(titleBarColors()));

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function ensureTray() {
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }));
  tray.setToolTip("CtrlWright Studio");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open CtrlWright Studio", click: showWindow },
    { type: "separator" },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", showWindow);
}

// ------------------------------------------------------------------ PC helper (typing, audio devices, volumes)
// pc-helper.ps1 runs once and takes one command per line; each answer carries the command's number.
let helper = null;
let helperSeq = 0;
const helperWaiting = new Map();          // id -> { resolve, reject, timer }

function startHelper() {
  if (process.platform !== "win32") throw new Error("This works on Windows only.");
  if (helper) return helper;
  const script = fs.readFileSync(path.join(__dirname, "pc-helper.ps1"), "utf8");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  let pending = "";
  child.stdout.on("data", (chunk) => {
    pending += chunk.toString("utf8");
    let nl;
    while ((nl = pending.indexOf("\n")) >= 0) {
      const m = pending.slice(0, nl).trim().match(/^(\d+) (OK|ERR) ?(\S*)$/);
      pending = pending.slice(nl + 1);
      if (!m) continue;
      const w = helperWaiting.get(m[1]);
      if (!w) continue;
      helperWaiting.delete(m[1]);
      clearTimeout(w.timer);
      const text = Buffer.from(m[3] || "", "base64").toString("utf8");
      if (m[2] === "OK") w.resolve(text);
      else w.reject(new Error(text || "That did not work."));
    }
  });
  const gone = () => {
    if (helper === child) helper = null;
    for (const [id, w] of helperWaiting) { clearTimeout(w.timer); w.reject(new Error("The PC helper stopped.")); helperWaiting.delete(id); }
  };
  child.on("error", gone);
  child.on("exit", gone);
  helper = child;
  return child;
}

function askHelper(command, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = startHelper(); } catch (err) { reject(err); return; }
    const id = String(++helperSeq);
    const timer = setTimeout(() => { helperWaiting.delete(id); reject(new Error("The PC helper did not answer.")); }, timeoutMs);
    helperWaiting.set(id, { resolve, reject, timer });
    child.stdin.write(`${id} ${command}\n`);
  });
}

function stopHelper() {
  if (helper) {
    try { helper.kill(); } catch { /* already gone */ }
    helper = null;
  }
}

const b64 = (text) => Buffer.from(String(text ?? ""), "utf8").toString("base64");

async function audioOutputs() {
  const text = await askHelper("OUTPUTS");
  return text.split("\n").filter(Boolean).map((line) => {
    const [id, isDefault, name] = line.split("\t");
    return { id, name: name || id, isDefault: isDefault === "1" };
  });
}

// ------------------------------------------------------------------ PC actions
async function runAction(action) {
  if (!action || typeof action.target !== "string") return { ok: false, error: "No target set for this action." };
  const target = action.target.trim();
  try {
    if (action.kind === "audio-output") {
      const name = await askHelper(`SETOUT ${b64(target)}`);
      return { ok: true, message: `Now playing through ${name}.` };
    }
    if (action.kind === "mic-mute") {
      const mode = ["on", "off"].includes(target) ? target : "toggle";
      const muted = (await askHelper(`MIC ${mode}`)) === "1";
      return { ok: true, message: muted ? "Microphone muted." : "Microphone on." };
    }
    if (!target) return { ok: false, error: "No target set for this action." };
    if (action.kind === "app-volume") {
      const change = /^(mute|[+-]?\d{1,3})$/.test(String(action.args || "").trim()) ? String(action.args).trim() : "+10";
      const [found, percent, muted] = (await askHelper(`APPVOL ${b64(target)} ${change}`)).split(" ");
      if (found === "0") return { ok: false, error: `${target} is not playing any sound right now.` };
      return { ok: true, message: muted === "1" ? `${target} muted.` : `${target} at ${percent} %.` };
    }
    if (action.kind === "web") {
      if (!/^https?:\/\//i.test(target)) return { ok: false, error: "The address must start with http:// or https://." };
      const method = String(action.args || "GET").toUpperCase();
      const headers = {};
      for (const line of String(action.headers || "").split(/\r?\n/)) {
        const c = line.indexOf(":");
        if (c > 0) headers[line.slice(0, c).trim()] = line.slice(c + 1).trim();
      }
      const r = await fetch(target, {
        method, headers, body: method === "GET" || method === "HEAD" ? undefined : String(action.body || ""),
        signal: AbortSignal.timeout(10000),
      });
      return r.ok ? { ok: true, message: `Answered ${r.status}.` } : { ok: false, error: `Answered ${r.status} ${r.statusText}.` };
    }
    if (action.kind === "url") {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(target)) return { ok: false, error: "The address must start with https:// (or another scheme)." };
      shell.openExternal(target);
      return { ok: true };
    }
    if (action.kind === "command") {
      const child = spawn(target, { shell: true, detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", () => {});
      child.unref();
      return { ok: true };
    }
    // "open": a program (with optional arguments), or any file/folder with its default app
    const args = (action.args || "").match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, "")) ?? [];
    if (args.length === 0 && !/\.(exe|bat|cmd|com)$/i.test(target)) {
      shell.openPath(target);
      return { ok: true };
    }
    const child = spawn(target, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

// ------------------------------------------------------------------ the program in front (automatic profiles)
// focus-watch.ps1 prints "FG <program> <title>" on every change; it runs only while automatic profiles are on.
let focusChild = null;

function startFocusWatch() {
  if (process.platform !== "win32" || focusChild) return;
  try {
    const script = fs.readFileSync(path.join(__dirname, "focus-watch.ps1"), "utf8");
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let pending = "";
    child.stdout.on("data", (chunk) => {
      pending += chunk.toString("utf8");
      let nl;
      while ((nl = pending.indexOf("\n")) >= 0) {
        const m = pending.slice(0, nl).trim().match(/^FG (\S*) ?(\S*)$/);
        pending = pending.slice(nl + 1);
        if (!m || !win || win.isDestroyed() || win.isFocused()) continue;      // not while this app is in front
        const program = Buffer.from(m[1], "base64").toString("utf8");
        if (program.toLowerCase() === path.basename(process.execPath).toLowerCase()) continue;
        win.webContents.send("foreground", { program, title: Buffer.from(m[2] || "", "base64").toString("utf8") });
      }
    });
    const gone = () => { if (focusChild === child) focusChild = null; };
    child.on("error", gone);
    child.on("exit", gone);
    focusChild = child;
  } catch { /* no automatic profiles */ }
}

function stopFocusWatch() {
  if (focusChild) {
    try { focusChild.kill(); } catch { /* already gone */ }
    focusChild = null;
  }
}

function applyFocusWatch() {
  if (settings.autoProfile) startFocusWatch();
  else stopFocusWatch();
}

// ------------------------------------------------------------------ "now playing" from Windows
// A small PowerShell script (ships with Windows) asks the system which media is playing and prints a line per change.
let mediaChild = null;
let lastMedia = "";

function startMediaWatch() {
  if (process.platform !== "win32" || mediaChild) return;
  try {
    const script = fs.readFileSync(path.join(__dirname, "media-watch.ps1"), "utf8");
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    mediaChild = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let pending = "";
    mediaChild.stdout.on("data", (chunk) => {
      pending += chunk.toString("utf8");
      let nl;
      while ((nl = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, nl).trim();
        pending = pending.slice(nl + 1);
        if (!line.startsWith("MEDIA")) continue;
        lastMedia = Buffer.from(line.slice(5).trim(), "base64").toString("utf8");
        if (win && !win.isDestroyed()) win.webContents.send("media", lastMedia);
      }
    });
    mediaChild.on("error", () => { mediaChild = null; });
    mediaChild.on("exit", () => { mediaChild = null; });
  } catch { /* no now-playing text: everything else still works */ }
}

function stopMediaWatch() {
  if (mediaChild) {
    try { mediaChild.kill(); } catch { /* already gone */ }
    mediaChild = null;
  }
}

// ------------------------------------------------------------------ the PC's master volume
// volume-watch.ps1 prints "VOL <percent> <muted>" on every change; the pad shows it when you turn the volume there.
let volumeChild = null;
let lastVolume = null;                // { percent, muted }

function startVolumeWatch() {
  if (process.platform !== "win32" || volumeChild) return;
  try {
    const script = fs.readFileSync(path.join(__dirname, "volume-watch.ps1"), "utf8");
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    volumeChild = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let pending = "";
    volumeChild.stdout.on("data", (chunk) => {
      pending += chunk.toString("utf8");
      let nl;
      while ((nl = pending.indexOf("\n")) >= 0) {
        const m = pending.slice(0, nl).trim().match(/^VOL (\d+) ([01])$/);
        pending = pending.slice(nl + 1);
        if (!m) continue;
        lastVolume = { percent: Number(m[1]), muted: m[2] === "1" };
        if (win && !win.isDestroyed()) win.webContents.send("volume", lastVolume);
      }
    });
    volumeChild.on("error", () => { volumeChild = null; });
    volumeChild.on("exit", () => { volumeChild = null; });
  } catch { /* the pad just says "Volume +" / "Volume -" */ }
}

function stopVolumeWatch() {
  if (volumeChild) {
    try { volumeChild.kill(); } catch { /* already gone */ }
    volumeChild = null;
  }
}

// ------------------------------------------------------------------ the PC's lock state
let pcLocked = false;

function setPcLocked(locked) {
  pcLocked = locked;
  if (win && !win.isDestroyed()) win.webContents.send("pc-lock", pcLocked);
}

// ------------------------------------------------------------------ updates from GitHub releases
// .github/workflows/release.yml publishes the installer, latest.yml (for electron-updater), firmware.bin and
// firmware.json ({version, md5, size}) in one release per app version (tag v*, marked "latest").
// .github/workflows/firmware-release.yml publishes firmware alone (tag fw-v*, not marked "latest").
const REPO = "Iseroo/CtrlWright-Studio";
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASE_LIST_API = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const isPortable = () => !!process.env.PORTABLE_EXECUTABLE_DIR;

/** { state: "none" | "downloading" | "ready" | "available", version?, percent?, url? } — "available" = portable copy, download by hand */
let appUpdate = { state: "none" };
let updater = null;

function setAppUpdate(next) {
  appUpdate = next;
  if (win && !win.isDestroyed()) win.webContents.send("app-update", appUpdate);
}

function newer(a, b) {
  const parse = (v) => String(v).replace(/^v/, "").split(/[-+]/)[0].split(".").map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

async function latestRelease() {
  const r = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json", "User-Agent": "CtrlWright-Studio" } });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return r.json();
}

async function checkAppUpdate() {
  if (!app.isPackaged || !settings.checkUpdates || appUpdate.state === "ready") return;
  try {
    if (isPortable()) {                       // electron-updater cannot replace a portable exe: just tell the user
      const rel = await latestRelease();
      if (newer(rel.tag_name, app.getVersion())) setAppUpdate({ state: "available", version: rel.tag_name.replace(/^v/, ""), url: rel.html_url });
      return;
    }
    if (!updater) {
      updater = require("electron-updater").autoUpdater;
      updater.autoDownload = true;
      updater.autoInstallOnAppQuit = true;
      updater.on("update-available", (i) => setAppUpdate({ state: "downloading", version: i.version, percent: 0 }));
      updater.on("download-progress", (p) => setAppUpdate({ ...appUpdate, state: "downloading", percent: Math.round(p.percent) }));
      updater.on("update-downloaded", (i) => setAppUpdate({ state: "ready", version: i.version }));
      updater.on("error", () => { if (appUpdate.state === "downloading") setAppUpdate({ state: "none" }); });
    }
    await updater.checkForUpdates();
  } catch { /* offline, no release yet, or GitHub unreachable: try again later */ }
}

let firmwareCache = { at: 0, value: null };
/** The newest firmware in any recent release (app or firmware-only), or null: { version, md5, size, url, release } */
async function latestFirmware() {
  if (Date.now() - firmwareCache.at < 10 * 60 * 1000) return firmwareCache.value;
  let value = null;
  try {
    const r = await fetch(RELEASE_LIST_API, { headers: { Accept: "application/vnd.github+json", "User-Agent": "CtrlWright-Studio" } });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const list = (await r.json()).filter((rel) => !rel.draft && !rel.prerelease);
    // newest first: the first release that carries firmware has the newest firmware
    list.sort((a, b) => Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at));
    const rel = list.find((x) => (x.assets || []).some((a) => a.name === "firmware.bin") && (x.assets || []).some((a) => a.name === "firmware.json"));
    const asset = (name) => rel && (rel.assets || []).find((a) => a.name === name);
    const bin = asset("firmware.bin"), meta = asset("firmware.json");
    if (bin && meta) {
      const r = await fetch(meta.browser_download_url, { headers: { "User-Agent": "CtrlWright-Studio" } });
      const m = r.ok ? await r.json() : null;
      if (m && typeof m.version === "string" && /^[0-9a-f]{32}$/.test(m.md5))
        value = { version: m.version, md5: m.md5, size: Number(m.size) || bin.size, url: bin.browser_download_url, release: rel.tag_name };
    }
  } catch { /* offline or no release: no offer */ }
  firmwareCache = { at: Date.now(), value };
  return value;
}

// ------------------------------------------------------------------ IPC
ipcMain.handle("get-media", () => lastMedia);
ipcMain.handle("get-volume", () => lastVolume);
ipcMain.handle("get-pc-lock", () => pcLocked);
ipcMain.handle("set-preferred-port", (_e, portId, silent) => {
  preferredPortId = typeof portId === "string" ? portId : null;
  silentPick = !!silent;
});
ipcMain.handle("run-action", (_e, action) => runAction(action));
ipcMain.handle("type-text", async (_e, text) => {
  if (typeof text !== "string" || !text) return;
  await askHelper(`TYPE ${b64(text.slice(0, 2000))}`, 15000);
});
ipcMain.handle("audio-outputs", () => audioOutputs());
ipcMain.handle("program-icon", async (_e, file) => {
  if (typeof file !== "string" || !file) return null;
  try {
    const icon = await app.getFileIcon(file, { size: "large" });
    return icon.isEmpty() ? null : icon.toDataURL();
  } catch {
    return null;
  }
});
ipcMain.handle("pick-file", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Choose a program or file", properties: ["openFile"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("get-settings", () => settings);
ipcMain.handle("set-settings", (_e, patch) => {
  const wasChecking = settings.checkUpdates;
  const rules = Array.isArray(patch.autoRules) ? patch.autoRules.slice(0, 50).map((r) => ({
    program: String(r?.program ?? "").slice(0, 100), title: String(r?.title ?? "").slice(0, 200),
    profile: Math.max(0, Math.min(3, Number(r?.profile) || 0)),
  })) : settings.autoRules;
  settings = {
    ...settings, closeToTray: !!patch.closeToTray, startWithWindows: !!patch.startWithWindows,
    checkUpdates: patch.checkUpdates !== false, lockWithPc: patch.lockWithPc !== false, sleepWithPc: patch.sleepWithPc !== false,
    autoProfile: !!patch.autoProfile, autoRules: rules, autoFallback: Math.max(-1, Math.min(3, Number(patch.autoFallback ?? -1))),
  };
  saveSettings();
  applyFocusWatch();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, args: ["--hidden"] });
  if (settings.closeToTray) ensureTray();
  if (settings.checkUpdates && !wasChecking) void checkAppUpdate();
  return settings;
});
ipcMain.handle("get-app-update", () => appUpdate);
ipcMain.handle("install-app-update", () => {
  if (appUpdate.state !== "ready" || !updater) return;
  quitting = true;
  updater.quitAndInstall(false, true);       // run the installer with its progress window, then start the app again
});
ipcMain.handle("latest-firmware", () => (settings.checkUpdates ? latestFirmware() : null));
ipcMain.handle("download-firmware", async (_e, url) => {
  if (typeof url !== "string" || !url.startsWith(DOWNLOAD_PREFIX)) throw new Error("Firmware can only come from this app's GitHub releases.");
  const r = await fetch(url, { headers: { "User-Agent": "CtrlWright-Studio" } });
  if (!r.ok) throw new Error(`Download failed (GitHub answered ${r.status}).`);
  return new Uint8Array(await r.arrayBuffer());
});
ipcMain.handle("app-version", () => app.getVersion());
// after a firmware update the pad restarts: connect again once it is back (run as a user gesture, like at start-up)
ipcMain.handle("reconnect-soon", (_e, delayMs) => {
  setTimeout(() => {
    if (win && !win.isDestroyed())
      win.webContents.executeJavaScript("window.__padAutoConnect && window.__padAutoConnect()", true).catch(() => {});
  }, Math.max(500, Math.min(30000, Number(delayMs) || 4000)));
});

// ------------------------------------------------------------------ lifecycle
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.whenReady().then(() => {
    loadSettings();
    // keep "start with Windows" pointing at this program
    if (app.isPackaged && settings.startWithWindows) app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });
    createWindow();
    startMediaWatch();
    startVolumeWatch();
    powerMonitor.on("lock-screen", () => setPcLocked(true));
    powerMonitor.on("unlock-screen", () => setPcLocked(false));
    // the pad's screen sleeps with the PC (sent before Windows suspends USB, and again on waking)
    const pcSleep = (asleep) => { if (win && !win.isDestroyed()) win.webContents.send("pc-sleep", asleep); };
    powerMonitor.on("suspend", () => pcSleep(true));
    powerMonitor.on("resume", () => pcSleep(false));
    applyFocusWatch();
    setTimeout(() => void checkAppUpdate(), 8000);
    setInterval(() => void checkAppUpdate(), CHECK_EVERY_MS);
    if (settings.closeToTray) ensureTray();
    if (process.argv.includes("--hidden") && settings.closeToTray) win.once("ready-to-show", () => win.hide());
    // the page may connect on its own once it has loaded (counts as a user gesture)
    win.webContents.once("did-finish-load", () => {
      win.webContents.executeJavaScript("window.__padAutoConnect && window.__padAutoConnect()", true).catch(() => {});
    });
  });
  app.on("before-quit", () => { quitting = true; stopMediaWatch(); stopVolumeWatch(); stopFocusWatch(); stopHelper(); });
  app.on("window-all-closed", () => app.quit());
}
