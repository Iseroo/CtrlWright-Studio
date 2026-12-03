---
name: firmware-esp32
description: Build, flash and debug the ESP32-S3 Super Mini macro keyboard firmware with PlatformIO (Arduino), including USB HID/CDC and BLE HID. Use for any firmware, pin mapping, display, encoder, key matrix or Bluetooth work.
---

# Firmware (ESP32-S3 Super Mini, PlatformIO)

Full background: `docs/TOOLING.md`.

## Commands (run in the firmware project dir)
- `pio run` builds. `pio run -t upload` flashes. `pio device monitor -b 115200` opens the serial monitor.
- Set `PYTHONIOENCODING=utf-8` if pio fails with `UnicodeEncodeError`.
- Core dir is `D:\.platformio`. The platform is `espressif32@6.12.0` (Arduino-ESP32 2.0.x).
- If upload fails because the board is in a bad USB state, hold BOOT, tap RST, then upload.

## Hardware rules
- ESP32-S3 has **BLE only** (no Classic BT). Wireless means BLE HID using NimBLE-Arduino. USB HID (`USBHIDKeyboard`, `ARDUINO_USB_MODE=0`) can run alongside it.
- Avoid GPIO 26–32 (flash/PSRAM) and keep GPIO 0, 3, 45, 46 (strapping) away from keys. GPIO 19/20 are USB D-/D+.
- The PCB pin map (`hardware/scripts/design.py`, mirrored in `firmware/include/config.h`) is authoritative.
- 9 keys: use direct GPIO if enough pins are free, otherwise a 3×3 matrix with diodes.
- Poll inputs from the main loop or a timer task. Do not draw the TFT from ISRs.

## This project's firmware (2.0, in `firmware/`)
- Pin map: `firmware/include/config.h` (matrix, encoder, backlight) and `firmware/include/tft_setup.h` (display). It mirrors `hardware/scripts/design.py`; change both together.
- Modules: `input` (matrix, interrupt encoder, button), `hid` + `usb_hid` + `ble_hid` (USB and NimBLE 1.4 output; USB and NimBLE headers are kept in separate files on purpose), `macro`, `store` (LittleFS), `ui` (TFT_eSPI), `protocol` (serial, used by the desktop app in `desktop/`), `fwupdate` (self-update from the app).
- `Serial` is the USB CDC port (CDC on boot). USB starts before `setup()`, so query `tud_mounted()` rather than relying on USB events.
- Build: `cd firmware && PYTHONIOENCODING=utf-8 pio run`. Ask before `-t upload`: the board may still be wired as the old prototype.
- Breadboard wiring that matches the PCB: `docs/BREADBOARD.md`.
