# CtrlWright

A DIY macro keyboard with nine mechanical keys, a 1.3" colour screen and a push-button knob, plus the **CtrlWright Studio** desktop app for setting it up. Each key can send a shortcut, a media key, a recorded key sequence or a command for the PC to run. The screen shows what every key does.

![CtrlWright Studio: a two-state Wi-Fi key that turns a lamp on and off](docs/images/app.png)

| Board (top) | Board (bottom) |
|---|---|
| ![PCB top render](hardware/out/render_top.png) | ![PCB bottom render](hardware/out/render_bottom.png) |

| Case assembled | Case exploded |
|---|---|
| ![Case with all parts](docs/images/case.png) | ![Exploded case](docs/images/case_exploded.png) |

## What it does

- **9 keys on 3 pages**, up to 27 macros per profile, and **4 profiles** stored on the pad.
- **A key can be:**
  - a shortcut such as Ctrl+C (up to 6 keys);
  - a media key (volume, play/pause, mute, next track);
  - a **text** to type, in any language and with emoji;
  - a sequence of key presses and characters with delays (recorded or built step by step, up to 64 steps);
  - a jump to another page;
  - a **web request** the pad sends itself over Wi-Fi, with no PC (smart lights, Home Assistant, webhooks);
  - a **PC action**: the desktop app starts a program, opens a file or website, runs a command, switches the speakers,
    mutes the microphone, changes one program's volume, or sends a web request.
- **Double press, hold and two-state keys:** a key can do something else when pressed twice or held, and a two-state
  key (on / off) switches between two names, pictures and actions with each press.
- **Screen (240 × 240):** the nine keys as tiles with a name or a picture. The top bar shows the clock, the date, what the PC is playing, or the profile name.
- **Knob:** turning changes the page (or the volume, or the selected key), pressing goes to the home page, and holding opens the settings menu. Turning while pressing does a second job (volume, pages, tracks, brightness or key selection). In the menu the keys work as arrows (2 4 6 8), OK (5) and back (1).
- **Screen sleep:** after a set idle time the screen turns off or shows a dimmed clock, and it sleeps with the PC.
- **USB and Bluetooth LE:** plugged in, keys go over USB; on a charger or power bank, over Bluetooth. Bluetooth pairing is confirmed on the pad.
- **Lock:** a 4 to 8 digit PIN, typed on the keys. Lock it from the menu, with a key, from the app, or after a set idle time. The app can always unlock it.
- **Locks with the PC:** when Windows locks, the pad locks; when Windows unlocks, so does the pad (USB, or Bluetooth with the app running).
- **Volume on screen:** when a key or the knob changes the volume, the pad shows the PC's level.
- **Automatic profiles:** the app switches the pad's profile to match the program in front.
- **Icon library and sharing:** pictures from about 2,200 icons, text or emoji, or a program's own icon. Profiles can be saved
  to a file, all at once, and restored into any of the pad's profiles.
- **Updates from GitHub releases:** the installed app updates itself, and offers new firmware to the pad when it connects (no buttons to press on the pad). If a firmware update fails, the pad goes back to the previous firmware by itself.
- **Menu languages:** English, Magyar, Deutsch, Español, Français.

## Parts

| Qty | Part |
|---|---|
| 1 | ESP32-S3 Super Mini |
| 1 | GMT130 1.3" ST7789 display (240 × 240, 7-pin header) |
| 1 | Round rotary encoder module, 5 pins (GND, S1, S2, KEY, 5V) |
| 9 | MX-style switches (built with Akko Creamy Blue Pro V3) and keycaps |
| 9 | Kailh MX hot-swap sockets (CPG151101S11) |
| 9 | 1N4148W diodes, SOD-123 |
| 1 | The CtrlWright PCB (60 × 100 mm, 2 layers), from the Gerbers in [hardware/fab](hardware/fab) |
| 4 | M2 × 12 screws (not needed with the snap-fit case) |

## Repository

| Folder | Contents | Details |
|---|---|---|
| [hardware/](hardware) | KiCad 10 schematic and PCB, all generated from one Python file; Gerbers, BOM, placement file and renders | [hardware/README.md](hardware/README.md) |
| [firmware/](firmware) | PlatformIO (Arduino) firmware for the ESP32-S3: keys, knob, screen, USB and Bluetooth keyboard, settings menu, self-update | [firmware/README.md](firmware/README.md) |
| [desktop/](desktop) | CtrlWright Studio: an Electron + React app for Windows | [desktop/README.md](desktop/README.md) |
| [case/](case) | 3D-printable case and knob made with build123d (Python CAD); STL and STEP files in `case/out` | [case/README.md](case/README.md) |
| [docs/](docs) | Breadboard wiring for trying it without the PCB, toolchain notes | [docs/BREADBOARD.md](docs/BREADBOARD.md), [docs/TOOLING.md](docs/TOOLING.md) |
| [reports/](reports) | How the name was chosen | |

## Download

Get the latest **CtrlWright Studio** from [Releases](https://github.com/Iseroo/CtrlWright-Studio/releases/latest):

- `CtrlWrightStudio-Setup-<version>.exe` installs the app, and the installed app updates itself.
- `CtrlWrightStudio-Portable-<version>.exe` runs without installing. It only tells you when a new version is out.

Each release also carries `firmware.bin`, which the app offers to the pad.

## Getting started

### 1. Build the board

Order the PCB with `hardware/fab/ctrlwright-gerbers.zip` (2 layers, 1.6 mm, HASL). Then:

1. Solder the diodes and hot-swap sockets on the bottom.
2. Solder the ESP32-S3 Super Mini under the top-right corner, with its USB-C port pointing out of the top edge.
3. Solder the display and the encoder module on the top.

[hardware/README.md](hardware/README.md) has the pin map and a paper fit check you can do before ordering.

### 2. Print the case

The case parts are in `case/out`:

| Part | File | Notes |
|---|---|---|
| Top | `top_snap_v2.stl` | Snap-fit version |
| Bottom | `bottom_snap.stl` | Snap-fit version |
| Knob | `knob.stl` | Print it upside down, with no supports |

The screw-fastened top and bottom are in the same folder. Close the case first, then push the switches in through the top.

![Case cross-section](case/out/assembly_section.png)

### 3. Flash the firmware

The first install needs the USB cable and [PlatformIO](https://platformio.org/):

```bash
cd firmware
pio run -t upload
```

If the upload can't find the board: hold BOOT, tap RESET, release BOOT and try again. Later updates go through the desktop app.

### 4. Set up the keys

Build the app (see below), plug the pad in, open CtrlWright Studio and press **Connect**. Every change is saved to the pad straight away.

- **Pad & app → Firmware update** installs a new `firmware.bin`.
- **Pad & app → Backup** saves a profile, its pictures and its PC actions to a file.

| PC actions | Key pictures |
|---|---|
| ![PC actions: open a website, mute the microphone, switch the speakers](docs/images/app-pc-actions.png) | ![Picture picker with the icon library](docs/images/app-icons.png) |

![Firmware update, bootloader repair, backup and Wi-Fi under Pad & app](docs/images/app-firmware.png)

## Building from source

| Part | Needs | Command |
|---|---|---|
| Firmware | PlatformIO | `cd firmware && pio run`, which writes `.pio/build/ctrlwright/firmware.bin` |
| Desktop app | Node.js | `cd desktop && npm install && npm run dist`, which writes the installer and the portable `.exe` to `desktop/release/` |
| App in a browser, with a simulated pad | Node.js | `cd desktop && npm run dev`, then open `http://localhost:5183/?sim` |
| Case | Python with build123d | `cd case && python case.py` (more scripts in [case/README.md](case/README.md)) |
| PCB | KiCad 10 | `cd hardware && ./build.sh && ./export_fab.sh` |

## Trying it on a breadboard

All the parts can be wired up on a breadboard before the PCB exists. [docs/BREADBOARD.md](docs/BREADBOARD.md) has the wiring and a test list.

![Breadboard wiring](docs/breadboard-wiring.png)

## Known limits

- PC actions only work over the USB cable, not over Bluetooth.
- Shortcut key codes assume a US keyboard layout on the computer. Texts with emoji or other characters a keyboard does
  not have are typed by the app over USB; without it the pad uses an input method chosen in its menu (see the firmware README).
- Wi-Fi is 2.4 GHz only, and the pad does not check HTTPS certificates.
- The pad has no battery-backed clock: the app sets the time when it connects.
- The desktop app is for Windows only.

## Making a release

There are two kinds of release. Each workflow stops before it builds anything if the tag and the version in the code disagree.

**App (with firmware):** raise the version in `desktop/package.json` (and `FW_VERSION` in `firmware/include/config.h` if the firmware changed), commit, then push a matching tag:

```bash
git tag v1.7.1
git push origin v1.7.1
```

The [Release workflow](.github/workflows/release.yml) builds the installer, the portable exe and the firmware, and publishes them with `latest.yml` and `firmware.json` as one release. Installed apps update themselves from it.

**Firmware only:** raise `FW_VERSION` in `firmware/include/config.h`, commit, then push a tag that starts with `fw-v`:

```bash
git tag fw-v2.7.2
git push origin fw-v2.7.2
```

The [Firmware release workflow](.github/workflows/firmware-release.yml) builds only `firmware.bin` and `firmware.json`, and publishes them as a release that is not marked "latest", so app updates are not affected. CtrlWright Studio 1.7.1 and later offer the newest firmware from any recent release.

## Status

- **PCB:** rev 1.1 is ordered.
- **Firmware:** version 2.5.0 runs on the assembled pad, including updates from the app. Version 2.6.0 renames the pad to CtrlWright, and 2.7.0 adds the lock and the volume display. Neither has been tested on the pad yet.
- **Desktop app:** the current version is 1.8.0. It updates itself and the pad from GitHub releases.
- **Case:** the snap-fit case and the knob have been printed and fit.
