# Breadboard test before ordering the PCB

Goal: run the new firmware on the real parts with the **same pins as the PCB**. If this works, the PCB's pin map, display pin order and encoder wiring are proven.

The pins are different from your first prototype, so the old wiring will not work with the new firmware.

## You need

- Breadboard, about 20 jumper wires
- ESP32-S3 Super Mini (with its pins), GMT130 display, encoder module (5 pins: GND, S1, S2, KEY, 5V)
- 1 to 9 key switches, or just a loose jumper wire to act as a key
- Optional: 1N4148 diodes (only needed to test several keys held at once)

## Wiring diagram

![Breadboard wiring diagram](breadboard-wiring.svg)

The diagram shows which pin goes where, not the exact breadboard holes. The tables below list the same connections.
(Regenerate it with `python docs/tools/breadboard_wiring.py`.)

## Placing the parts

- **ESP32**: its two pin rows are 15.24 mm apart, so it straddles the centre gap in columns **d** and **h**. That leaves holes a–c free on one side and i–j on the other for wires.
- **Display**: push its 7 pins into 7 separate rows.
- **Encoder module**: push its 5 pins into 5 separate rows, like the display.
- **Power rails**: the diagram uses the breadboard's two long strips, one for 3V3 (+) and one for GND (–). If your board's strips are split in the middle or you use both sides, bridge them with a jumper.

## Wiring

Pin names are the labels printed on the ESP32 board.

### Display (7 wires)

| Display pin | ESP32 pin |
|---|---|
| GND | GND |
| VCC | 3V3 |
| SCK | 9 |
| SDA | 10 |
| RES | 11 |
| DC | 12 |
| BLK | 13 |

### Encoder (5 wires)

Your encoder is the round module with five pins in a row.

| Module pin | ESP32 pin |
|---|---|
| GND | GND |
| S1 | 6 |
| S2 | 7 |
| KEY | 8 |
| 5V | **3V3** |

**Connect the module's "5V" pin to 3V3, not to 5V.** That pin only feeds the module's pull-up resistors. On 5 V they would put 5 V on the ESP32's inputs, which are 3.3 V only.

If the knob moves the highlight backwards, swap the wires on 6 and 7 (or set `ENC_REVERSE 1` in the firmware).

### Keys

Each key connects one **column** pin to one **row** pin.

| | Column 0 = `RX` | Column 1 = `1` | Column 2 = `2` |
|---|---|---|---|
| **Row 0 = `5`** | key 1 | key 2 | key 3 |
| **Row 1 = `4`** | key 4 | key 5 | key 6 |
| **Row 2 = `3`** | key 7 | key 8 | key 9 |

- **Quickest test, no switches:** touch a jumper wire between a column pin and a row pin. `RX` to `5` is key 1, `2` to `3` is key 9.
- **With a switch:** one switch leg to the column pin, the other leg to the row pin.
- **With a diode (as on the PCB):** column pin → switch → diode → row pin, with the diode's stripe on the row side.

```
   ESP32 "RX" ───────┬──────────── (column 0)
                     │
                  [switch]
                     │
                   ──┴──  diode (optional)
                   ─▼───  stripe towards the row
                     │
   ESP32 "5"  ───────┴──────────── (row 0)        = key 1
```

Leave `TX` and `5V` unconnected.

## Flash and test

```bash
cd firmware
```

```bash
pio run -t upload
```

| Check | Expected |
|---|---|
| Power-up | a 3×3 grid of rounded tiles: Copy, Paste, Undo / Vol-, Play, Vol+ / Save, SelAll, Mute |
| Top-left of the screen | the `USB` chip is filled green when plugged into the computer |
| Top bar | version for 3 seconds, then `--:--` (or the time once the desktop app has connected) |
| Turn the knob | changes page (nothing visible while only one page has keys) |
| Hold the knob ~1 s | the settings menu opens; turn to move, press to change, hold again to leave |
| Key 1 (`RX` to `5`) | Copy (Ctrl+C) is sent; the first tile lights up briefly |
| Key 5 (`1` to `4`) | Play/Pause |
| Bluetooth | "CtrlWright" appears in Bluetooth settings; after pairing, the `BT` chip turns blue |
| On a phone charger | the `BT` chip is filled and keys arrive over Bluetooth |
| PC app | CtrlWright Studio (`desktop/release/`) connects and can read and write the keys |

## What to tell me afterwards

1. Did the display come up on the first try, and is the picture the right way up for how it will sit in the case (pin header at the far edge)?
2. Does the knob go the right way (clockwise = next page, and down in the menu) with S1 on 6 and S2 on 7?
3. Anything that did not match the table above.
