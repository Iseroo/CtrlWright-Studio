// Electron main process: window, tray, serial-port selection, and running PC actions.
const { app, BrowserWindow, Menu, Tray, ipcMain, dialog, shell, nativeImage, nativeTheme } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ESPRESSIF_VID = 0x303a;
const DEV_URL = process.env.CTRLWRIGHT_DEV_URL || "";
const settingsFile = () => path.join(app.getPath("userData"), "app-settings.json");

let win = null;
let tray = null;
let quitting = false;
let preferredPortId = null;
let settings = { closeToTray: false, startWithWindows: false };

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
    if (pick) {
      win.webContents.send("port-chosen", pick);
      callback(pick.portId);
    } else {
      win.webContents.send("port-list", ports);     // let the user choose, then the page asks again
      callback("");
    }
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === "serial");
  ses.setDevicePermissionHandler((details) => details.deviceType === "serial");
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

// ------------------------------------------------------------------ PC actions
function runAction(action) {
  if (!action || typeof action.target !== "string" || !action.target.trim()) {
    return { ok: false, error: "No target set for this action." };
  }
  const target = action.target.trim();
  try {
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

// ------------------------------------------------------------------ IPC
ipcMain.handle("get-media", () => lastMedia);
ipcMain.handle("set-preferred-port", (_e, portId) => {
  preferredPortId = typeof portId === "string" ? portId : null;
});
ipcMain.handle("run-action", (_e, action) => runAction(action));
ipcMain.handle("pick-file", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Choose a program or file", properties: ["openFile"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("get-settings", () => settings);
ipcMain.handle("set-settings", (_e, patch) => {
  settings = { ...settings, closeToTray: !!patch.closeToTray, startWithWindows: !!patch.startWithWindows };
  saveSettings();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, args: ["--hidden"] });
  if (settings.closeToTray) ensureTray();
  return settings;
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
    if (settings.closeToTray) ensureTray();
    if (process.argv.includes("--hidden") && settings.closeToTray) win.once("ready-to-show", () => win.hide());
    // the page may connect on its own once it has loaded (counts as a user gesture)
    win.webContents.once("did-finish-load", () => {
      win.webContents.executeJavaScript("window.__padAutoConnect && window.__padAutoConnect()", true).catch(() => {});
    });
  });
  app.on("before-quit", () => { quitting = true; stopMediaWatch(); });
  app.on("window-all-closed", () => app.quit());
}
