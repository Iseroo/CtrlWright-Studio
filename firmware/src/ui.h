// 240x240 display: a status bar (connection chips, info text, page dots) over a 3x3 grid of rounded tiles,
// and a full-screen list used by the settings menu.
// The desktop app draws the same main screen in its preview (desktop/src/components/PadPreview.tsx):
// keep the geometry and colours of the two in step.
#pragma once
#include <Arduino.h>

namespace ui
{
    enum class Tone : uint8_t { Normal, Accent, Bad };

    struct MenuRow
    {
        const char *label;
        const char *value;      // shown on the right; may be nullptr
        bool checked;           // tick on the right (the current choice in a sub-menu)
    };

    void begin();
    void drawAll();                                  // the main screen, for the current page (also leaves the menu)
    void drawGrid();
    void drawCell(int localIdx, bool pressed = false);
    void selectionChanged(int oldIdx, int newIdx);

    // Show text in the middle of the top bar for `ms` milliseconds, then the chosen info (clock, ...) returns.
    void message(const char *text, Tone tone, uint32_t ms);
    // The same with a level bar (0..100) under the text: volume, brightness.
    void meter(const char *text, int percent, Tone tone, uint32_t ms);

    // Any user input: wakes the backlight. Returns true if the screen was asleep: that input only woke it.
    bool activity();
    void sleep();                                    // clock or black screen until the next input (or ui::wake)
    void wake();                                     // redraws whatever belongs on screen (app::redrawScreen)
    bool sleeping();
    void applySettings();                            // brightness changed
    void tick();                                     // call every loop

    // Full-screen question (Bluetooth pairing): a title, one large line and a hint. Covers everything until
    // the caller redraws the menu or the main screen.
    void modal(const char *title, const char *big, const char *hint);

    // Lock screen: lock icon, title, PIN dots (`entered` of 8 filled), a status line, and the 1..9 key grid when a
    // PIN can be typed. Covers everything until ui::drawAll().
    void lockScreen(const char *title, int entered, const char *status, bool statusBad, bool showKeys);
    uint32_t idleMs();                               // time since the last ui::activity()

    // Full-screen list. Scrolls so that `selected` stays visible. While it is shown the main screen is not touched.
    void menuList(const char *title, const MenuRow *rows, int count, int selected, bool editing);
}
