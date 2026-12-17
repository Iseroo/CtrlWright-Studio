// Board pin map (rev 1.0 PCB) and tunables. Display pins live in tft_setup.h.
#pragma once
#include <Arduino.h>

#define FW_VERSION   "2.8.0"
// oldest CtrlWright Studio that knows everything this firmware does (shown under "About")
#define MIN_APP_VERSION "1.7.0"
#define DEVICE_NAME  "CtrlWright"

namespace pins
{
    // Key matrix: rows are driven low one at a time, columns are read with pull-ups.
    // Each key is COL -> switch -> diode -> ROW.
    constexpr uint8_t COL[3] = {44, 1, 2};      // RX, 1, 2
    constexpr uint8_t ROW[3] = {5, 4, 3};

    constexpr uint8_t ENC_A = 6;
    constexpr uint8_t ENC_B = 7;
    constexpr uint8_t ENC_SW = 8;               // to GND when pressed

    constexpr uint8_t BACKLIGHT = 13;           // display BLK, high = on
}

// Set to 1 if turning the knob clockwise moves the selection backwards.
#define ENC_REVERSE        0
// 0..3, quarter turns. 0 = display's pin header at the far edge of the pad.
#define DISPLAY_ROTATION   0

#define KEY_DEBOUNCE_MS      8
#define BTN_DEBOUNCE_MS      25
#define BTN_LONG_MS          600      // long press: open / close the settings menu
#define BTN_VERY_LONG_MS     5000     // (reported by the input code, currently unused)
#define TAP_HOLD_MS          50       // how long a macro's keys stay down

#define BACKLIGHT_DIM_PCT    12       // brightness while dimmed (full brightness and the delay are settings)
