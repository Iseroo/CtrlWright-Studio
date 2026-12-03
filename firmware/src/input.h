// Key matrix, rotary encoder and encoder push button.
#pragma once
#include <Arduino.h>

namespace input
{
    enum class Button : uint8_t { None, Click, Long, VeryLong };

    void begin();

    // Call often (every loop). Scans the matrix about once per millisecond.
    void poll();

    // Next debounced key press, as an index 0..8 (row * 3 + column). Returns false when none is queued.
    bool nextKeyPress(uint8_t &index);

    // Detents turned since the last call (+ clockwise, - counter-clockwise).
    int encoderDelta();

    // Button event since the last call.
    Button buttonEvent();

    // True if any key or the button is currently held.
    bool anythingHeld();
}
