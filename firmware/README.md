# CtrlWright firmware 2.6.0

For the ESP32-S3 Super Mini on the rev 1.1 PCB (or a breadboard wired the same way, see [../docs/BREADBOARD.md](../docs/BREADBOARD.md)).

Status: 2.5.0 runs on the assembled pad, and updating it from the desktop app works. 2.6.0 changes the USB and Bluetooth name and is not yet tried on the pad. Its menu settings (language, brightness, knob mode and the like) start from the defaults once; keys, pictures, profiles and Bluetooth pairings are kept.

## Updating (2.5.0 and later): from the desktop app

No buttons needed. When a GitHub release has newer firmware, CtrlWright Studio offers it on connecting: open
**Pad & app → Firmware update** and press **Download and install**. For your own build, run `pio run`, choose
`.pio/build/ctrlwright/firmware.bin` there and press **Install on the pad**. It takes about 10 seconds.

- The pad has two program slots. The new firmware goes into the one that is not running and is checked (size, MD5,
  image header) before the pad switches to it, so an interrupted update leaves the old firmware running.
- A new firmware starts "on trial" and confirms itself after running for 15 seconds. If it crashes or loses power
  before that, the pad goes back to the previous firmware by itself.
- Keys, pictures, profiles and settings are kept.
- Serial commands: `FW_BEGIN:<bytes>:<md5>`, `FW_DATA:<base64>`, `FW_END`, `FW_ABORT` (see `src/fwupdate.cpp`).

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
| Key 1..9 | Runs the macro shown in the same position on the screen |
| Turn the knob | Changes page (up to 3 pages of 9 keys) |
| Press the knob | Jumps to the home page |
| Hold the knob 0.6 s | Opens the settings menu (hold again, or choose Back, to leave) |

"Knob turns" in the menu can change this to volume (press = mute) or key selection (press = run the highlighted key).

## Settings menu

Turn to move, press to open an item. Each item opens its own list; the current choice has a tick.

| Item | Choices |
|---|---|
| Profile | One of 4 profiles stored on the pad (each has its own pages, keys and pictures) |
| Top bar | Clock, Date, Now playing, Profile name, Nothing |
| Home page | Page 1, 2 or 3 |
| Send keys via | Auto, USB, Bluetooth |
| Knob turns | Pages, Volume, Select key |
| Brightness | 25, 50, 75, 100 % |
| Dim screen | Never, 1 min, 3 min, 10 min |
| Clock | Hours and minutes (press to edit, turn, press again) |
| Language | English, Magyar, Deutsch, Español, Français |
| Bluetooth | On, Off, Forget pairings |

## Screen

- **Top bar**: `USB` and `BT` chips (the filled one is in use), the info text chosen under "Top bar", and page dots.
  The firmware version shows for three seconds after power-up.
- **Now playing**: the desktop app sends the title of what is playing on the PC. Text that is too long scrolls.
  When nothing is playing, or the app has been silent for 30 seconds, the clock shows instead.
  The pad cannot get this on its own: a Bluetooth keyboard is not told what the computer is playing.
- **Clock and date**: the pad has no battery-backed clock. The desktop app sets it on connect and every 10 minutes,
  or you set the time in the menu. It shows `--:--` until then and is lost at power-off.
- **Keys**: nine rounded tiles. A tile shows the key's picture with its name underneath, or a coloured dot and the name
  (blue shortcut, green media, pink sequence, amber PC action, violet page). A tile lights up while its macro runs.
- **Text**: Noto Sans Bold with accented letters (Latin-1 and Latin Extended-A). Other scripts show as small boxes.

## Bluetooth

- Look for "CtrlWright" in the computer's or phone's Bluetooth settings.
- **Pairing must be accepted on the pad**: it shows a six-digit number (the same one the computer shows).
  Press the knob to accept, hold it to refuse. No answer within 30 seconds refuses.
- Bluetooth can be switched off in the menu; the setting is remembered.
- Output: plugged into a computer, keys go over USB. On a charger or power bank they go over Bluetooth ("Send keys via" overrides this).

## Configuring keys

Use the desktop app in [../desktop](../desktop/README.md). It reads everything from the pad when it connects and saves every change straight back.

Serial protocol (USB CDC, text lines): `PING`, `GET_INFO`, `GET_CONFIG`, `SET_SLOT`, `SET_SLOT_COUNT`, `SET_SEQ` / `SEQ_STEP` / `SEQ_END`,
`IMG_BEGIN` / `IMG_DATA` / `IMG_END`, `GET_IMG`, `CLR_IMG`, `IMG_TEST`, `SET_PAGE`, `GET_PROFILES`, `SET_PROFILE`, `SET_PROFILE_NAME`,
`SET_OUTPUT`, `BLE_FORGET`, `SET_TIME`, `SET_MEDIA`. See `src/protocol.cpp`.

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
- A recorded sequence blocks the pad until it has finished playing.

## Code map

| File | Job |
|---|---|
| `src/main.cpp` | setup, main loop, knob and key actions, pairing prompt |
| `src/input.*` | key matrix, encoder (interrupt), knob button |
| `src/hid.*`, `usb_hid.cpp`, `ble_hid.cpp` | keyboard + media keys over USB and Bluetooth LE |
| `src/macro.cpp` | runs a slot |
| `src/store.*` | profiles: slots, sequences, pictures in LittleFS |
| `src/settings.*` | on-pad settings, clock, now-playing text, translations |
| `src/menu.cpp` | settings menu |
| `src/ui.*` | display (main screen mirrored in `desktop/src/components/PadPreview.tsx`) |
| `src/protocol.cpp` | serial protocol for the PC app |
| `src/fwupdate.cpp` | firmware update from the PC app into the spare program slot, rollback |
| `tools/make_font.py` | regenerates `include/fonts/UiFont15.h` from Noto Sans Bold |
