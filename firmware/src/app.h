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
    // Run one action of the key in that cell of the current page: V_TAP (a press), V_DOUBLE or V_HOLD.
    // A toggle key's press runs the action of its current state and then flips the state.
    void fire(int localIdx, int variant = 0);
    void redrawScreen();        // whatever belongs on screen now: lock screen, menu or the keys
}

// Telling apart a press, a double press and a hold (see keys.cpp). Keys without a double-press or hold action
// fire as soon as they go down.
namespace keys
{
    void press(int localIdx);   // a key went down (not while the menu or the lock screen is shown)
    void tick();                // call every loop
    void cancel();              // forget anything pending (page or profile changed, menu opened)
}

namespace macro
{
    // Run action `variant` of slot `globalIdx` (0..26). Returns false if nothing was sent because no host is connected.
    bool run(int globalIdx, int variant = 0);
    // Type UTF-8 text: through the PC app when it is listening over USB (any character, any keyboard layout),
    // otherwise as key presses (US layout) plus the chosen Unicode method for anything else.
    void typeText(const char *utf8);
    void typeChar(uint32_t codepoint);
}

namespace protocol
{
    void poll();                // handle pending serial commands from the PC app
    bool appListening();        // CtrlWright Studio sent something over USB in the last 25 s
}

// Wi-Fi: the pad sends web requests itself (key kind "Web request"), no PC needed. Network and password come
// from the PC app and are kept in flash.
namespace wifi
{
    void begin();               // connects in the background if Wi-Fi is on and a network is set
    void tick();
    void setEnabled(bool on);
    bool configured();
    void setNetwork(const char *ssid, const char *password);   // "" ssid forgets the network
    const char *ssid();
    bool connected();
    String ip();
    int rssi();                 // dBm, 0 if not connected
    // Send the request stored for an action ("METHOD\nURL\nHEADER\nBODY"). Returns the HTTP status, or a negative
    // number if it could not be sent (no Wi-Fi, bad URL, timeout).
    int request(const char *spec);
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
    // Flash speed in the bootloader's header (MHz), 0 if unreadable. At 80 MHz this board's bootloader gets read errors
    // with some firmware images and rejects them; CtrlWright Studio rewrites it to 40 MHz over USB.
    int bootloaderMhz();
}

namespace menu
{
    bool open();                // the settings menu is on screen
    void show();
    void redraw();              // after something else covered the screen
    void close();
    void turn(int detents);
    void click();
    void key(int index);        // a key pressed while the menu is open (0..8, see menu.cpp)
    void tick();                // call every loop: keeps the live values of the info screen fresh
}

// Locking the pad: with a PIN (menu, a "Lock" key, the PC app, or after some idle time), or together with the
// computer (the PC app says when Windows is locked). While locked the keys and the knob do nothing but take the PIN.
namespace lock
{
    enum State : uint8_t { NONE = 0, PC = 1, PIN = 2 };
    void begin();               // load the PIN and whether the pad was locked when it lost power
    uint8_t state();
    inline bool locked() { return state() != NONE; }
    bool hasPin();
    bool lockNow();             // PIN lock; false (and nothing happens) if no PIN is set
    void setPc(bool pcLocked);  // the computer was locked / unlocked
    void unlock();              // from the PC app: clears any lock
    bool setPin(const char *digits);  // 4..8 digits 1..9; "" removes the PIN (and unlocks). false if malformed
    void key(int digit);        // lock screen: a key was pressed (1..9)
    void backspace();
    void submit();
    void tick();                // auto-lock after idle time, lock-out countdown
    void redraw();              // the lock screen again (after the screen slept)
}

// Volume shown on the pad when it changes it. The level comes from the PC app (USB, or Bluetooth through the
// raw HID report); without it the pad can only say which way it went.
namespace volume
{
    void fromPc(int percent, bool muted);   // the PC app reports the system volume (on every change)
    void changedByPad(uint16_t usage);      // the pad just sent volume up / down / mute (consumer usage)
}

