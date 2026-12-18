# CtrlWright Studio (desktop app)

Configures the pad and runs "PC actions". Nothing else needs to be installed to run it.

## Ready-made files

| File | Use |
|---|---|
| `release/CtrlWrightStudio-Portable-1.8.0.exe` | Portable: copy anywhere and double-click. |
| `release/CtrlWrightStudio-Setup-1.8.0.exe` | Installer: Start-menu entry, uninstaller, optional "start with Windows", **updates itself**. |

Both are about 110 MB because they carry their own browser engine (Electron). Neither is code-signed, so Windows SmartScreen may ask "More info → Run anyway" the first time.

Status: both files build and the app starts. 1.4.0 updated a real pad's firmware (2.5.0) over USB. 1.6.0 added updates from GitHub releases. 1.7.0 adds the pad's lock and sends the PC's volume and lock state to it; this is tested against a simulated pad, not yet on the real pad, and the Bluetooth part needs the pad to test at all. It needs firmware 2.3 or later for pictures, profiles and now-playing, 2.5.0 or later to update the pad's firmware from the app, and 2.7.0 or later for the lock and the volume display.

## Updates

Releases are published on [GitHub](https://github.com/Iseroo/CtrlWright-Studio/releases): app releases (tags `v*`, with firmware) by `.github/workflows/release.yml`, and firmware-only releases (tags `fw-v*`) by `.github/workflows/firmware-release.yml`.

- **The app**: the installed version looks for a new release 8 seconds after it starts and every 6 hours, downloads it in the background, and shows **Restart to update** in the title bar. If you just quit, it installs on the way out. The portable exe cannot replace itself: it shows a link to the release page instead.
- **The pad's firmware**: when the pad connects, the app compares its firmware with the newest firmware in the recent releases (app or firmware-only). If that one is newer, the title bar shows it and **Pad & app → Firmware update** offers **Download and install**. The app only downloads from this repository's releases, and checks the file (ESP32-S3 image, size, MD5 from `firmware.json`) before sending it.
- Both checks can be switched off under **Pad & app → This app**.

## Using it

1. Plug the pad in and press **Connect**. The Keys view stays locked until then. On connecting, the app reads everything from the pad: keys, sequences, pictures and the list of profiles.
2. Click a key and change it. **Every change is saved to the pad straight away**; the bar at the top shows "Saving…" and then "All changes saved".
3. **Undo / Redo** (the arrows, or Ctrl+Z / Ctrl+Y) step back and forth through the changes made since connecting. Undoing also updates the pad.
4. **Profiles** live on the pad (four of them). Pick one in the bar at the top; the pencil renames it. Switching on the pad's own menu switches the app too.
5. **More ways to press** (firmware 2.9): a key's editor has tabs for its double press, hold and, for a two-state key, its second state, each with its own action. New kinds: **Text** (any characters, emoji too) and **Web request** (sent by the pad over its own Wi-Fi). Sequences can be built step by step, with characters, and edited.
6. **Pictures**: a file, an icon from the built-in library (Lucide, about 2,200 icons, searchable), a text or emoji, or a program's icon. A name with emoji is drawn into the key's picture by itself.
7. **PC actions** are kept on this computer: a key sends a name, the app starts a program, opens a file or website, runs a command, switches the speakers, mutes the microphone, changes one program's volume, or sends a web request.
8. **Pad & app**: where key presses go, forget Bluetooth pairings, **firmware update** (the newest release with one click, or choose a `firmware.bin`; the pad installs it and restarts, the app reconnects and says if the pad went back to its old firmware), **Repair bootloader** for pads whose bootloader still reads the flash at 80 MHz (the app does this by itself before an install), **backup and sharing** (one profile or all of them in a file, restored into any of the pad's profiles), **Wi-Fi** for the pad, **automatic profiles** (rules on the program in front and its window title), a picture self-test, tray and autostart options.
9. **Typing for the pad**: texts with characters a keyboard does not have are typed by the app (USB, app running).
10. **Sleep with the PC** (on by default): the pad's screen turns off when Windows sleeps.
11. While connected, the app keeps the pad's clock right and tells it what Windows is playing (shown when the pad's top bar is set to "Now playing").
12. **Lock** (under Pad & app): set, change or remove the pad's PIN (4 to 8 digits, 1 to 9), lock the pad, or unlock it. The app is never locked out: it can always unlock the pad. A key can also be set to **Lock pad**.
13. **Lock with the PC** (on by default): when Windows locks (Windows + L, or after it has been idle), the pad locks; when Windows unlocks, the pad does too.
14. **Volume**: the app reports the Windows volume to the pad, which shows it when you change the volume there.

Over Bluetooth there is no serial port, so only the PC's lock, sleep and volume, and automatic profiles, work without the cable: the app sends them through a vendor-defined report in the pad's Bluetooth HID descriptor (WebHID). The app has to be running and the pad paired with this PC. The title bar then says "Bluetooth only".


## Building it yourself

Needs Node.js only.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm run dist
```

- `npm run dev` serves the interface at http://localhost:5183. Add `?sim` to the address to use a simulated pad (development only; the packaged app has no demo mode).
- `npm run dist` type-checks, builds, and writes both `.exe` files to `release/`.
- To run the Electron shell against the dev server, set `CTRLWRIGHT_DEV_URL=http://localhost:5183` and run `npm start`.

## Code map

| Path | Job |
|---|---|
| `electron/main.cjs` | window, tray, serial-port choice, running PC actions, now-playing feed, PC volume and lock state, updates |
| `electron/media-watch.ps1` | asks Windows what is playing |
| `electron/volume-watch.ps1` | reads the Windows master volume |
| `electron/pc-helper.ps1` | types text for the pad, lists and switches speakers, mutes the microphone, changes a program's volume |
| `electron/focus-watch.ps1` | reports the program in front (only while automatic profiles are on) |
| `electron/preload.cjs` | the few functions the page may call in the main process |
| `src/lib/protocol.ts` | the pad's serial protocol (same as `firmware/src/protocol.cpp`) |
| `src/lib/transport.ts` | Web Serial port, and the simulated pad used in development |
| `src/lib/blelink.ts` | the pad's Bluetooth data channel (WebHID) for volume and lock state |
| `src/lib/firmware.ts` | checks a firmware file and computes its MD5 for the update |
| `src/lib/bootloader.ts` | checks the pad's bootloader and rewrites its header to 40 MHz in the ROM download mode (esptool-js) |
| `src/lib/model.ts`, `keys.ts` | profile data, key codes, image conversion, backup files |
| `src/lib/pictures.ts` | key pictures from text, emoji, Lucide icons and program icons |
| `src/App.tsx`, `src/components/` | the interface: connection, auto-save, undo/redo, profiles |
| `build/make_icon.py` | regenerates the icon |
