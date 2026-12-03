// Shared application state and the actions every module can trigger.
#pragma once
#include <Arduino.h>

namespace app
{
    extern int currentPage;     // 0..MAX_PAGES-1
    extern int selected;        // highlighted cell, 0..8, or -1 when the knob is not in "select" mode

    int slotCount();            // active slots on the current page
    void switchPage(int page);  // ignored if the page has no slots
    void stepPage(int dir);     // next (+1) or previous (-1) page that has keys, wrapping round
    void goHome();              // the page chosen as "Home page" (or the first page that has keys)
    void profileSwitched();     // another profile was loaded: go to its first page and redraw
    void select(int localIdx);
    void fire(int localIdx);    // run the macro in that cell of the current page
}

namespace macro
{
    // Run slot `globalIdx` (0..26). Returns false if nothing was sent because no host is connected.
    bool run(int globalIdx);
}

namespace protocol
{
    void poll();                // handle pending serial commands from the PC app
}

namespace fwupdate
{
    bool active();              // an update is being received: the main loop leaves the screen alone
    void begin(size_t size, const char *md5);
    void data(const char *base64);
    void end();                 // on success the pad restarts into the new firmware
    void abort();
    void tick();                // call every loop: time-outs and confirming a freshly installed firmware
    const char *runningSlot();  // "app0" or "app1"
}

namespace menu
{
    bool open();                // the settings menu is on screen
    void show();
    void redraw();              // after something else covered the screen
    void close();
    void turn(int detents);
    void click();
}
