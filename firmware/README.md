# CtrlWright firmware 2.9.0

For the ESP32-S3 Super Mini on the rev 1.1 PCB (or a breadboard wired the same way, see [../docs/BREADBOARD.md](../docs/BREADBOARD.md)).

Status: 2.5.0 runs on the assembled pad, and updating it from the desktop app works. 2.6.0 changes the USB and Bluetooth name, and 2.7.0 adds the lock and the volume display; neither has been tried on the pad yet. The first start of 2.6.0 or later resets the menu settings (language, brightness, knob mode and the like) to their defaults once. Keys, pictures, profiles and Bluetooth pairings are kept.

## Updating (2.5.0 and later): from the desktop app

No buttons needed. When a GitHub release has newer firmware (an app release, or a firmware-only release with a
`fw-v*` tag), CtrlWright Studio offers it on connecting: open
**Pad & app → Firmware update** and press **Download and install**. For your own build, run `pio run`, choose
`.pio/build/ctrlwright/firmware.bin` there and press **Install on the pad**. It takes about 10 seconds.

- The pad has two program slots. The new firmware goes into the one that is not running and is checked (size, MD5,
  image header) before the pad switches to it, so an interrupted update leaves the old firmware running.
- A new firmware starts "on trial" and confirms itself after running for 15 seconds. If it crashes or loses power
  before that, the pad goes back to the previous firmware by itself.
- Keys, pictures, profiles and settings are kept.
- Serial commands: `FW_BEGIN:<bytes>:<md5>`, `FW_DATA:<base64>`, `FW_END`, `FW_ABORT` (see `src/fwupdate.cpp`).

**If an update goes back to the old firmware, or the pad stays blank for minutes after an update or a restart:**
the pad's bootloader still reads the flash at 80 MHz. On this board that gives read errors with some firmware
images (2.9.0 is one), so the bootloader rejects the new firmware and retries. Pads flashed over the cable before
2.9.1 have that bootloader. CtrlWright Studio 1.9.1 and later fix it: **Pad & app → Firmware update → Repair
bootloader** (and every firmware install checks it first) restarts the pad into its download mode, rewrites only the
bootloader's header to 40 MHz, checks it and restarts the pad. Keys and settings stay. Firmware 2.9.1 and later report
the bootloader's speed to the app (`BOOTMHZ` in `GET_INFO`). Flashing over the cable (below) also writes a 40 MHz
bootloader now (`tools/bootloader_40m.py`). The firmware image keeps its 80 MHz header: with 40 MHz there the firmware
hangs on its first flash write.

## Build and flash with the cable (first install of 2.5.0, or to rescue the pad)

```bash
pio run
```

```bash
pio run -t upload
```

- If `pio` crashes with `UnicodeEncodeError`, run `export PYTHONIOENCODING=utf-8` first.
- If the upload cannot find the board: hold BOOT, tap RESET, release BOOT, upload again, then tap RESET.
- **2.5.0 changes the flash layout** ([partitions.csv](partitions.csv): two 1.25 MB program slots, 1.375 MB storage).
  It must be installed once with `pio run -t upload` and the BOOT button, and the first boot formats the storage, so
  save every profile to a backup file in the app first and restore them afterwards. Later updates go through the app.

## Controls

| Control | Action |
|---|---|
| Key 1..9 | Runs the macro shown in the same position on the screen (or its double press / hold action) |
| Turn the knob | Changes page (up to 3 pages of 9 keys) |
| Press the knob | Jumps to the home page |
| Hold the knob 0.6 s | Opens the settings menu (hold again, or choose Back, to leave) |
| Press and turn | Does the job set under "Press + turn" (volume by default); the press then does nothing else |

"Knob turns" in the menu can change this to volume (press = mute) or key selection (press = run the highlighted key).

## Settings menu

Turn to move, press to open an item. Each item opens its own list; the current choice has a tick.

The keys work in the menu too (numbered like a phone keypad, 1 at the top left). Left and right change the
highlighted item's value in place, without opening it (in a list they pick the neighbouring choice).

| Key | In the menu |
|---|---|
| 1 | Back (from the main list: close the menu; while editing the clock: stop editing) |
| 2 / 8 | Up / down (while editing the clock: number up / down) |
| 4 / 6 | Value - / value + |
| 5 | OK (same as pressing the knob) |
| 3 | Close the menu |
| 7 / 9 | Jump to the first / last row |

| Item | Choices |
|---|---|
| Lock now | Locks the pad (only once a PIN is set in the app) |
| Auto-lock | Never, 1, 5, 15, 30 min without use (needs a PIN) |
| Profile | One of 4 profiles stored on the pad (each has its own pages, keys and pictures) |
| Top bar | Clock, Date, Now playing, Profile name, Nothing |
| Home page | Page 1, 2 or 3 |
| Send keys via | Auto, USB, Bluetooth |
| Knob turns | Pages, Volume, Select key |
| Press + turn | Off, Pages, Volume, Select key, Tracks, Brightness |
| Hold time | 300, 500, 800 ms (how long a key is held for its hold action) |
| Double press | 200, 300, 450 ms (how long the pad waits for a second press) |
| Brightness | 25, 50, 75, 100 % |
| Dim screen | Never, 1 min, 3 min, 10 min |
| Sleep after | Never, 5, 15, 30, 60 min without use |
| Sleep shows | Clock (dimmed, moving), Black screen |
| Clock | Hours and minutes (press to edit, turn, press again) |
| Language | English, Magyar, Deutsch, Español, Français |
| Bluetooth | On, Off, Forget pairings |
| Wi-Fi | On, Off (the network is set in the app) |
| Other characters | How texts with characters a keyboard does not have are typed: via the app only, Windows (Alt + numpad +), Linux (Ctrl+Shift+U), macOS (Unicode Hex Input) |
| Menu keys | What each key does in the menu |
| About | Firmware version, oldest app it needs, USB and Bluetooth state, Bluetooth signal (dBm), Wi-Fi network and address, chip temperature, time since power-up, free memory, storage used, Bluetooth address (live) |

## Screen

- **Top bar**: `USB` and `BT` chips (the filled one is in use), the info text chosen under "Top bar", and page dots.
  The firmware version shows for three seconds after power-up.
- **Now playing**: the desktop app sends the title of what is playing on the PC. Text that is too long scrolls.
  When nothing is playing, or the app has been silent for 30 seconds, the clock shows instead.
  The pad cannot get this on its own: a Bluetooth keyboard is not told what the computer is playing.
- **Clock and date**: the pad has no battery-backed clock. The desktop app sets it on connect and every 10 minutes,
  or you set the time in the menu. It shows `--:--` until then and is lost at power-off.
- **Keys**: nine rounded tiles. A tile shows the key's picture with its name underneath, or a coloured dot and the name
  (blue shortcut, green media, pink sequence, white text, red web request, amber PC action, violet page). A tile lights up
  while its macro runs. Two pink dots mark a double-press action, an amber line a hold action, and a pill at the top left
  a two-state key (green when on). A name the font cannot draw (emoji) is drawn into the picture by the app.
- **Sleep**: after "Sleep after" without use, the screen turns off or shows a dimmed clock that moves a little every
  minute. Any key, turn or press wakes it (that first touch only wakes it). The app also puts it to sleep with the PC.
- **Text**: Noto Sans Bold with accented letters (Latin-1 and Latin Extended-A). Other scripts show as small boxes.

## Lock

- **PIN lock**: set a PIN of 4 to 8 digits (1 to 9) in CtrlWright Studio under **Pad & app → Lock**. Lock the pad
  from the menu (**Lock now**), with a key set to **Lock pad**, from the app, or let **Auto-lock** do it.
- **Unlocking on the pad**: the nine keys type the digits 1 to 9, turning the knob deletes the last digit and pressing it
  confirms. The app can always unlock the pad.
- After 5 wrong PINs the pad makes you wait 30 seconds, doubling with every further wrong PIN (up to 16 minutes).
- A PIN lock stays on through a restart. The PIN is stored as a salted SHA-256 hash.
- **Locking with the PC**: when the PC is locked (Windows + L), the app tells the pad, which locks too, and unlocks when
  the PC is unlocked. This works over USB, and over Bluetooth while the app runs. The PIN also unlocks it.
- While locked, keys and the knob only work the keypad, and the pad refuses new Bluetooth pairings.

## Volume

When a key or the knob changes the volume, the pad shows the PC's volume for a moment ("Volume 46%" or "Muted").
The desktop app reports the Windows volume on every change, over USB or over Bluetooth. Without the app the pad
can only show "Volume +" or "Volume -".

## Keys: double press, hold, two states

- A key can have a **double press** and a **hold** action besides its press. A key without them fires at once; a key with
  a double press waits for the "Double press" time first, a key with a hold fires on release (or the hold action after
  the "Hold time").
- A **two-state** key alternates: the first press runs the press action and switches to the second state, the next press
  runs the second state's action and switches back. The state survives a restart. The app can also set it.

## Texts and other characters

A USB or Bluetooth keyboard sends key codes, not characters, so a pad on its own can only type what a US keyboard has.
For everything else:

- **With CtrlWright Studio running and the pad on USB**, the pad hands the text to the app (`TYPE:<base64>`), which types
  it with Windows' Unicode input: any character, emoji included, whatever the keyboard layout.
- **Otherwise** the pad uses the method chosen under "Other characters":
  - *Windows*: Alt + numpad + and the hex code. Needs the registry value `EnableHexNumpad` = `1` (REG_SZ) under
    `HKEY_CURRENT_USER\Control Panel\Input Method` and a new sign-in; most, not all, programs accept it.
  - *Linux*: Ctrl+Shift+U, the hex code, space (GTK and IBus programs).
  - *macOS*: hold Option and type the hex code; needs the "Unicode Hex Input" keyboard layout to be selected.
  - *Via the app only*: such characters are skipped.

## Wi-Fi

The ESP32-S3's radio also does 2.4 GHz Wi-Fi. With a network set in the app (stored on the pad, never sent elsewhere),
"Web request" keys are sent by the pad itself: method, address, headers and body, HTTP or HTTPS (encrypted, but the
server's certificate is not checked). The pad shows the answer's status code. Wi-Fi and Bluetooth share the radio,
so Bluetooth latency can rise a little while Wi-Fi is on; switch Wi-Fi off in the menu if you don't use it.

## Bluetooth

- Look for "CtrlWright" in the computer's or phone's Bluetooth settings.
- **Pairing must be accepted on the pad**: it shows a six-digit number (the same one the computer shows).
  Press the knob to accept, hold it to refuse. No answer within 30 seconds refuses.
- Bluetooth can be switched off in the menu; the setting is remembered.
- Output: plugged into a computer, keys go over USB. On a charger or power bank they go over Bluetooth ("Send keys via" overrides this).
- **Data channel**: besides the keyboard and media reports, the Bluetooth HID descriptor has a vendor-defined output
  report (usage page `0xFF60`, report 3, 32 bytes). CtrlWright Studio writes `SET_VOLUME:<percent>:<muted>`,
  `PC_LOCK:<0|1>`, `PC_SLEEP:<0|1>`, `SET_PROFILE:<n>` and `SET_PAGE:<n>` to it when there is no cable. Nothing else is
  accepted there.

## Configuring keys

Use the desktop app in [../desktop](../desktop/README.md). It reads everything from the pad when it connects and saves every change straight back.

Serial protocol (USB CDC, text lines): `PING`, `GET_INFO`, `GET_CONFIG`, `SET_SLOT`, `SET_SLOT_COUNT`, `SET_SEQ` / `SEQ_STEP` / `SEQ_END`,
`IMG_BEGIN` / `IMG_DATA` / `IMG_END`, `GET_IMG`, `CLR_IMG`, `IMG_TEST`, `SET_PAGE`, `GET_PROFILES`, `SET_PROFILE`, `SET_PROFILE_NAME`,
`SET_OUTPUT`, `BLE_FORGET`, `SET_TIME`, `SET_MEDIA`, `LOCK`, `UNLOCK`, `PC_LOCK`, `SET_PIN`, `SET_VOLUME`. The pad sends
`LOCKED:<1 PC | 2 PIN>` and `UNLOCKED` when its lock changes, and `GET_INFO` reports `LOCK` and `PIN`.
2.9.0 adds `SET_ACT` and `SET_KEY` (double press, hold, two states), a variant field on the sequence commands, `SET_TEXT`,
`SET_WEB`, `SET_LABEL2`, `SET_TOGGLE`, `:B` on the picture commands (second-state picture), `PC_SLEEP`, `WIFI_SET`,
`WIFI_ENABLE` and `GET_WIFI`; `GET_CONFIG` adds `KEY`, `ACT`, `TEXT` and `WEB` lines, and the pad sends `TYPE`, `TOGGLE`
and `WEB` lines. See `src/protocol.cpp`.

## Things to adjust after the first power-up

All in [include/config.h](include/config.h) unless noted:

| Symptom | Change |
|---|---|
| Knob changes page (or menu row) the wrong way | `ENC_REVERSE 1` |
| Picture is rotated | `DISPLAY_ROTATION` 0..3 |
| Picture has glitches | `SPI_FREQUENCY 20000000` in [include/tft_setup.h](include/tft_setup.h) |
| Colours inverted | remove `TFT_INVERSION_ON` in `tft_setup.h` |

## Known limits

- PC-action keys only reach the PC over the USB cable, not over Bluetooth.
- Key codes assume a US keyboard layout on the host.
- A recorded sequence, a text typed by the pad itself, or a web request blocks the pad until it has finished.
- The firmware fills about 98.5 % of its 1.25 MB program slot (Wi-Fi with HTTPS is large).

## Code map

| File | Job |
|---|---|
| `src/main.cpp` | setup, main loop, knob and key actions, pairing prompt |
| `src/input.*` | key matrix, encoder (interrupt), knob button |
| `src/hid.*`, `usb_hid.cpp`, `ble_hid.cpp` | keyboard + media keys over USB and Bluetooth LE |
| `src/keys.cpp` | press, double press and hold detection per key |
| `src/macro.cpp` | runs a key's action: keys, sequences, texts (and other characters), web requests |
| `src/wifi.cpp` | Wi-Fi connection and web requests |
| `src/store.*` | profiles: slots, sequences, pictures in LittleFS |
| `src/settings.*` | on-pad settings, clock, now-playing text, translations |
| `src/menu.cpp` | settings menu |
| `src/lock.cpp` | PIN lock, lock with the PC, auto-lock |
| `src/volume.cpp` | shows the PC's volume when the pad changes it |
| `src/ui.*` | display (main screen mirrored in `desktop/src/components/PadPreview.tsx`) |
| `src/protocol.cpp` | serial protocol for the PC app |
| `src/fwupdate.cpp` | firmware update from the PC app into the spare program slot, rollback |
| `tools/make_font.py` | regenerates `include/fonts/UiFont15.h` from Noto Sans Bold |
