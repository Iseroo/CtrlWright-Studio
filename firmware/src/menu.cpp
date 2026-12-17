// Settings menu on the pad. Hold the knob to open it. Turn to move, press to open a sub-menu or pick a choice,
// hold again to leave. Every item of the main list opens its own list of choices.
//
// The keys work in the menu too (numbered 1..9 from the top left, like a phone keypad):
//   1 back        2 up          3 close the menu
//   4 value -     5 OK          6 value +
//   7 first row   8 down        9 last row
// Left and right change the highlighted item's value in place, without opening it.
#include <LittleFS.h>
#include <esp_mac.h>
#include "app.h"
#include "config.h"
#include "hid.h"
#include "settings.h"
#include "store.h"
#include "ui.h"

namespace
{
    enum Screen : int
    {
        SC_MAIN, SC_PROFILE, SC_TOPBAR, SC_HOME, SC_OUTPUT, SC_KNOB, SC_BRIGHT, SC_DIM, SC_CLOCK, SC_LANGUAGE, SC_BLUETOOTH,
        SC_LOCK, SC_AUTOLOCK, SC_KEYS, SC_ABOUT, SC_HOLD, SC_DOUBLE, SC_KNOB2, SC_SLEEP, SC_SLEEP_STYLE, SC_UNICODE,
        SC_WIFI
    };
    // main list, in this order; the last row is "Back"
    const Screen MAIN_ITEMS[] = {SC_LOCK, SC_PROFILE, SC_TOPBAR, SC_HOME, SC_OUTPUT, SC_KNOB, SC_KNOB2, SC_HOLD, SC_DOUBLE,
                                 SC_BRIGHT, SC_DIM, SC_SLEEP, SC_SLEEP_STYLE, SC_AUTOLOCK, SC_CLOCK, SC_LANGUAGE,
                                 SC_BLUETOOTH, SC_WIFI, SC_UNICODE, SC_KEYS, SC_ABOUT};
    const int MAIN_COUNT = sizeof(MAIN_ITEMS) / sizeof(MAIN_ITEMS[0]);

    const int MAX_ROWS = 24;
    ui::MenuRow rows[MAX_ROWS];
    char text[MAX_ROWS][28];
    char valueText[MAX_ROWS][28];
    int rowCount = 0;

    bool isOpen = false;
    Screen screen = SC_MAIN;
    int selMain = 0;
    int sel = 0;
    bool editing = false;           // clock: the knob changes the highlighted number
    bool forgotten = false;         // "Done" next to Bluetooth after forgetting
    uint32_t aboutDrawnMs = 0;      // the info screen refreshes its live values (signal, temperature, ...)

    const StrId INFO_NAMES[] = {S_INFO_CLOCK, S_INFO_DATE, S_INFO_MEDIA, S_INFO_PROFILE, S_INFO_OFF};
    const StrId KNOB_NAMES[] = {S_KNOB_PAGES, S_KNOB_VOLUME, S_KNOB_SELECT};
    const StrId KNOB2_NAMES[] = {S_OFF, S_KNOB_PAGES, S_KNOB_VOLUME, S_KNOB_SELECT, S_KNOB_TRACKS, S_BRIGHT};
    const StrId SLEEP_STYLE_NAMES[] = {S_INFO_CLOCK, S_SLEEP_BLANK};

    const char *unicodeName(int mode)
    {
        static const char *const OS[] = {nullptr, "Windows (Alt +)", "Linux (Ctrl+Shift+U)", "macOS (hex)"};
        return mode == settings::UNI_APP ? tr(S_UNI_APP) : OS[constrain(mode, 1, 3)];
    }

    void minutesName(uint16_t minutes, char *out, size_t n)
    {
        if (minutes == 0)
            snprintf(out, n, "%s", tr(S_NEVER));
        else
            snprintf(out, n, tr(S_MINUTES_FMT), minutes);
    }

    const char *outputName(int mode)
    {
        return mode == 1 ? tr(S_USB) : (mode == 2 ? tr(S_BLUETOOTH) : tr(S_AUTO));
    }

    void autoLockName(int index, char *out, size_t n)
    {
        int minutes = settings::autoLockMinutes(index);
        if (minutes == 0)
            snprintf(out, n, "%s", tr(S_NEVER));
        else
            snprintf(out, n, tr(S_MINUTES_FMT), minutes);
    }

    void dimName(int index, char *out, size_t n)
    {
        int minutes = settings::dimMinutes(index);
        if (minutes == 0)
            snprintf(out, n, "%s", tr(S_NEVER));
        else
            snprintf(out, n, tr(S_MINUTES_FMT), minutes);
    }

    StrId title(Screen s)
    {
        switch (s)
        {
        case SC_PROFILE: return S_PROFILE;
        case SC_TOPBAR: return S_TOPBAR;
        case SC_HOME: return S_HOME;
        case SC_OUTPUT: return S_OUTPUT;
        case SC_KNOB: return S_KNOB;
        case SC_BRIGHT: return S_BRIGHT;
        case SC_DIM: return S_DIM;
        case SC_CLOCK: return S_CLOCK;
        case SC_LANGUAGE: return S_LANGUAGE;
        case SC_BLUETOOTH: return S_BLUETOOTH;
        case SC_LOCK: return S_LOCK_NOW;
        case SC_AUTOLOCK: return S_AUTOLOCK;
        case SC_KEYS: return S_MENU_KEYS;
        case SC_ABOUT: return S_ABOUT;
        case SC_HOLD: return S_HOLD_TIME;
        case SC_DOUBLE: return S_DOUBLE_TIME;
        case SC_KNOB2: return S_KNOB2;
        case SC_SLEEP: return S_SLEEP;
        case SC_SLEEP_STYLE: return S_SLEEP_SHOWS;
        case SC_UNICODE: return S_UNICODE;
        case SC_WIFI: return S_WIFI;
        default: return S_SETTINGS;
        }
    }

    void add(const char *label, const char *value = nullptr, bool checked = false)
    {
        if (rowCount >= MAX_ROWS)
            return;
        snprintf(text[rowCount], sizeof(text[0]), "%s", label);
        snprintf(valueText[rowCount], sizeof(valueText[0]), "%s", value ? value : "");
        rows[rowCount] = {text[rowCount], valueText[rowCount], checked};
        rowCount++;
    }

    // What the main list shows on the right of each item.
    void currentValue(Screen s, char *out, size_t n)
    {
        out[0] = '\0';
        int h = 0, m = 0;
        switch (s)
        {
        case SC_PROFILE: snprintf(out, n, "%s", store::profileName(store::activeProfile)); break;
        case SC_TOPBAR: snprintf(out, n, "%s", tr(INFO_NAMES[settings::infoMode])); break;
        case SC_HOME: snprintf(out, n, tr(S_PAGE_FMT), settings::homePage + 1); break;
        case SC_OUTPUT: snprintf(out, n, "%s", outputName((int)hid::mode())); break;
        case SC_KNOB: snprintf(out, n, "%s", tr(KNOB_NAMES[settings::knobMode])); break;
        case SC_BRIGHT: snprintf(out, n, "%d%%", settings::brightness); break;
        case SC_DIM: dimName(settings::dimIndex, out, n); break;
        case SC_CLOCK:
            if (wallclock::valid())
            {
                wallclock::get(h, m);
                snprintf(out, n, "%02d:%02d", h, m);
            }
            else
            {
                snprintf(out, n, "%s", tr(S_NOT_SET));
            }
            break;
        case SC_LANGUAGE: snprintf(out, n, "%s", languageName(settings::language)); break;
        case SC_LOCK: snprintf(out, n, "%s", lock::hasPin() ? "" : tr(S_NO_PIN)); break;
        case SC_AUTOLOCK:
            if (lock::hasPin())
                autoLockName(settings::autoLockIndex, out, n);
            else
                snprintf(out, n, "%s", tr(S_NOT_SET));
            break;
        case SC_ABOUT: snprintf(out, n, "v%s", FW_VERSION); break;
        case SC_HOLD: snprintf(out, n, tr(S_MS_FMT), settings::holdMs(settings::holdIndex)); break;
        case SC_DOUBLE: snprintf(out, n, tr(S_MS_FMT), settings::doubleMs(settings::doubleIndex)); break;
        case SC_KNOB2: snprintf(out, n, "%s", tr(KNOB2_NAMES[settings::knob2Mode])); break;
        case SC_SLEEP: minutesName(settings::sleepMinutes(settings::sleepIndex), out, n); break;
        case SC_SLEEP_STYLE: snprintf(out, n, "%s", tr(SLEEP_STYLE_NAMES[settings::sleepStyle])); break;
        case SC_UNICODE: snprintf(out, n, "%s", unicodeName(settings::unicodeMode)); break;
        case SC_WIFI:
            if (!wifi::configured())
                snprintf(out, n, "%s", tr(S_WIFI_NOT_SET));
            else if (!settings::wifiEnabled)
                snprintf(out, n, "%s", tr(S_OFF));
            else
                snprintf(out, n, "%s", wifi::connected() ? wifi::ssid() : tr(S_WIFI_CONNECTING));
            break;
        case SC_BLUETOOTH:
            snprintf(out, n, "%s", forgotten ? tr(S_DONE) : tr(settings::bleEnabled ? S_ON : S_OFF));
            break;
        default: break;
        }
    }

    void addKey(int number, StrId action)
    {
        char key[16];
        snprintf(key, sizeof(key), tr(S_KEY_FMT), number);
        add(key, tr(action));
    }

    // What every key does in the menu (the same table as at the top of this file).
    void buildKeys()
    {
        addKey(1, S_BACK);
        addKey(2, S_UP);
        addKey(3, S_CLOSE_MENU);
        addKey(4, S_VALUE_PREV);
        addKey(5, S_OK);
        addKey(6, S_VALUE_NEXT);
        addKey(7, S_FIRST_ITEM);
        addKey(8, S_DOWN);
        addKey(9, S_LAST_ITEM);
        add(tr(S_KNOB_TURN), tr(S_MOVE));
        add(tr(S_KNOB_PRESS), tr(S_OK));
        add(tr(S_KNOB_HOLD), tr(S_CLOSE_MENU));
    }

    // Device information. Signal, temperature, uptime and memory are live: menu::tick() redraws them.
    void buildAbout()
    {
        char buf[28];
        add(tr(S_FIRMWARE), FW_VERSION);
        snprintf(buf, sizeof(buf), "%s+", MIN_APP_VERSION);
        add(tr(S_APP_NEEDED), buf);

        add(tr(S_USB), tr(hid::usbReady() ? S_CONNECTED : S_NOT_CONNECTED));
        if (!settings::bleEnabled)
            snprintf(buf, sizeof(buf), "%s", tr(S_OFF));
        else
            snprintf(buf, sizeof(buf), "%s", tr(hid::bleConnected() ? S_CONNECTED : S_NOT_CONNECTED));
        add(tr(S_BLUETOOTH), buf);
        int rssi = hid::bleRssi();
        if (rssi != 0)
            snprintf(buf, sizeof(buf), "%d dBm", rssi);
        else
            snprintf(buf, sizeof(buf), "-");
        add(tr(S_SIGNAL), buf);
        if (!hid::anyOutput())
            snprintf(buf, sizeof(buf), "-");
        else
            snprintf(buf, sizeof(buf), "%s", hid::usingBle() ? tr(S_BLUETOOTH) : tr(S_USB));
        add(tr(S_OUTPUT), buf);

        if (!wifi::configured())
            snprintf(buf, sizeof(buf), "%s", tr(S_WIFI_NOT_SET));
        else if (!settings::wifiEnabled)
            snprintf(buf, sizeof(buf), "%s", tr(S_OFF));
        else if (wifi::connected())
            snprintf(buf, sizeof(buf), "%s %d dBm", wifi::ssid(), wifi::rssi());
        else
            snprintf(buf, sizeof(buf), "%s", tr(S_WIFI_CONNECTING));
        add(tr(S_WIFI), buf);
        if (wifi::connected())
            add(tr(S_IP), wifi::ip().c_str());

        snprintf(buf, sizeof(buf), "%.0f \xC2\xB0" "C", temperatureRead());
        add(tr(S_TEMP), buf);
        uint32_t minutes = millis() / 60000UL;
        snprintf(buf, sizeof(buf), "%luh %02lum", (unsigned long)(minutes / 60), (unsigned long)(minutes % 60));
        add(tr(S_UPTIME), buf);
        snprintf(buf, sizeof(buf), "%lu KB", (unsigned long)(ESP.getFreeHeap() / 1024));
        add(tr(S_FREE_RAM), buf);
        snprintf(buf, sizeof(buf), "%lu / %lu KB", (unsigned long)(LittleFS.usedBytes() / 1024),
                 (unsigned long)(LittleFS.totalBytes() / 1024));
        add(tr(S_STORAGE), buf);
        uint8_t mac[6] = {0};
        esp_read_mac(mac, ESP_MAC_BT);
        snprintf(buf, sizeof(buf), "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
        add(tr(S_BT_ADDRESS), buf);
    }

    void build()
    {
        rowCount = 0;
        char buf[28];
        int h = 12, m = 0;
        switch (screen)
        {
        case SC_MAIN:
            for (int i = 0; i < MAIN_COUNT; i++)
            {
                currentValue(MAIN_ITEMS[i], buf, sizeof(buf));
                add(tr(title(MAIN_ITEMS[i])), buf);
            }
            break;
        case SC_PROFILE:
            for (int i = 0; i < PROFILE_COUNT; i++)
                add(store::profileName(i), nullptr, i == store::activeProfile);
            break;
        case SC_TOPBAR:
            for (int i = 0; i < settings::INFO_MODE_COUNT; i++)
                add(tr(INFO_NAMES[i]), nullptr, i == settings::infoMode);
            break;
        case SC_HOME:
            for (int i = 0; i < MAX_PAGES; i++)
            {
                snprintf(buf, sizeof(buf), tr(S_PAGE_FMT), i + 1);
                add(buf, nullptr, i == settings::homePage);
            }
            break;
        case SC_OUTPUT:
            for (int i = 0; i < 3; i++)
                add(outputName(i), nullptr, i == (int)hid::mode());
            break;
        case SC_KNOB:
            for (int i = 0; i < settings::KNOB_MODE_COUNT; i++)
                add(tr(KNOB_NAMES[i]), nullptr, i == settings::knobMode);
            break;
        case SC_BRIGHT:
            for (int i = 0; i < settings::BRIGHT_CHOICES; i++)
            {
                snprintf(buf, sizeof(buf), "%d%%", settings::brightnessChoice(i));
                add(buf, nullptr, settings::brightnessChoice(i) == settings::brightness);
            }
            break;
        case SC_DIM:
            for (int i = 0; i < settings::DIM_CHOICES; i++)
            {
                dimName(i, buf, sizeof(buf));
                add(buf, nullptr, i == settings::dimIndex);
            }
            break;
        case SC_CLOCK:
            if (wallclock::valid())
                wallclock::get(h, m);
            snprintf(buf, sizeof(buf), "%02d", h);
            add(tr(S_HOURS), buf);
            snprintf(buf, sizeof(buf), "%02d", m);
            add(tr(S_MINUTES), buf);
            break;
        case SC_LANGUAGE:
            for (int i = 0; i < settings::LANG_COUNT; i++)
                add(languageName(i), nullptr, i == settings::language);
            break;
        case SC_AUTOLOCK:
            for (int i = 0; i < settings::AUTOLOCK_CHOICES; i++)
            {
                autoLockName(i, buf, sizeof(buf));
                add(buf, nullptr, i == settings::autoLockIndex);
            }
            break;
        case SC_LOCK:
            break;
        case SC_KEYS:
            buildKeys();
            break;
        case SC_ABOUT:
            buildAbout();
            aboutDrawnMs = millis();
            break;
        case SC_HOLD:
            for (int i = 0; i < settings::HOLD_CHOICES; i++)
            {
                snprintf(buf, sizeof(buf), tr(S_MS_FMT), settings::holdMs(i));
                add(buf, nullptr, i == settings::holdIndex);
            }
            break;
        case SC_DOUBLE:
            for (int i = 0; i < settings::DOUBLE_CHOICES; i++)
            {
                snprintf(buf, sizeof(buf), tr(S_MS_FMT), settings::doubleMs(i));
                add(buf, nullptr, i == settings::doubleIndex);
            }
            break;
        case SC_KNOB2:
            for (int i = 0; i < settings::K2_COUNT; i++)
                add(tr(KNOB2_NAMES[i]), nullptr, i == settings::knob2Mode);
            break;
        case SC_SLEEP:
            for (int i = 0; i < settings::SLEEP_CHOICES; i++)
            {
                minutesName(settings::sleepMinutes(i), buf, sizeof(buf));
                add(buf, nullptr, i == settings::sleepIndex);
            }
            break;
        case SC_SLEEP_STYLE:
            for (int i = 0; i < settings::SLEEP_STYLE_COUNT; i++)
                add(tr(SLEEP_STYLE_NAMES[i]), nullptr, i == settings::sleepStyle);
            break;
        case SC_UNICODE:
            for (int i = 0; i < settings::UNI_COUNT; i++)
                add(unicodeName(i), nullptr, i == settings::unicodeMode);
            break;
        case SC_WIFI:
            add(tr(S_ON), wifi::configured() ? wifi::ssid() : tr(S_WIFI_NOT_SET), settings::wifiEnabled);
            add(tr(S_OFF), nullptr, !settings::wifiEnabled);
            break;
        case SC_BLUETOOTH:
            add(tr(S_ON), nullptr, settings::bleEnabled);
            add(tr(S_OFF), nullptr, !settings::bleEnabled);
            add(tr(S_FORGET));
            break;
        }
        add(tr(S_BACK));
    }

    uint32_t valuesHash()
    {
        uint32_t h = 2166136261u;                    // FNV-1a over the right-hand texts
        for (int i = 0; i < rowCount; i++)
            for (const char *c = valueText[i]; *c; c++)
                h = (h ^ (uint8_t)*c) * 16777619u;
        return h;
    }

    void draw()
    {
        build();
        sel = constrain(sel, 0, rowCount - 1);
        ui::menuList(tr(title(screen)), rows, rowCount, sel, editing);
    }

    // Where the highlight starts when a sub-menu opens: on the current choice.
    int currentChoice(Screen s)
    {
        switch (s)
        {
        case SC_PROFILE: return store::activeProfile;
        case SC_TOPBAR: return settings::infoMode;
        case SC_HOME: return settings::homePage;
        case SC_BLUETOOTH: return settings::bleEnabled ? 0 : 1;
        case SC_OUTPUT: return (int)hid::mode();
        case SC_KNOB: return settings::knobMode;
        case SC_BRIGHT:
            for (int i = 0; i < settings::BRIGHT_CHOICES; i++)
                if (settings::brightnessChoice(i) == settings::brightness)
                    return i;
            return settings::BRIGHT_CHOICES - 1;
        case SC_DIM: return settings::dimIndex;
        case SC_LANGUAGE: return settings::language;
        case SC_AUTOLOCK: return settings::autoLockIndex;
        case SC_HOLD: return settings::holdIndex;
        case SC_DOUBLE: return settings::doubleIndex;
        case SC_KNOB2: return settings::knob2Mode;
        case SC_SLEEP: return settings::sleepIndex;
        case SC_SLEEP_STYLE: return settings::sleepStyle;
        case SC_UNICODE: return settings::unicodeMode;
        case SC_WIFI: return settings::wifiEnabled ? 0 : 1;
        default: return 0;
        }
    }

    void toMain()
    {
        screen = SC_MAIN;
        sel = selMain;
        editing = false;
        draw();
    }

    // Make choice `index` of list `s` the current one (does not save or redraw).
    void apply(Screen s, int index)
    {
        switch (s)
        {
        case SC_PROFILE:
            if (index != store::activeProfile)
            {
                store::switchProfile(index);
                app::profileSwitched();
                Serial.printf("PROFILE:%d\n", index);       // tells the PC app to fetch this profile
            }
            break;
        case SC_TOPBAR: settings::infoMode = (uint8_t)index; break;
        case SC_HOME: settings::homePage = (uint8_t)index; break;
        case SC_OUTPUT: hid::setMode((hid::Output)index); break;
        case SC_KNOB: settings::knobMode = (uint8_t)index; break;
        case SC_BRIGHT:
            settings::brightness = settings::brightnessChoice(index);
            ui::applySettings();
            break;
        case SC_DIM: settings::dimIndex = (uint8_t)index; break;
        case SC_LANGUAGE: settings::language = (uint8_t)index; break;
        case SC_AUTOLOCK: settings::autoLockIndex = (uint8_t)index; break;
        case SC_HOLD: settings::holdIndex = (uint8_t)index; break;
        case SC_DOUBLE: settings::doubleIndex = (uint8_t)index; break;
        case SC_KNOB2: settings::knob2Mode = (uint8_t)index; break;
        case SC_SLEEP: settings::sleepIndex = (uint8_t)index; break;
        case SC_SLEEP_STYLE: settings::sleepStyle = (uint8_t)index; break;
        case SC_UNICODE: settings::unicodeMode = (uint8_t)index; break;
        case SC_WIFI: wifi::setEnabled(index == 0); break;
        case SC_BLUETOOTH:
            if (index == 2)
            {
                hid::forgetBonds();
                forgotten = true;
            }
            else
            {
                settings::bleEnabled = index == 0 ? 1 : 0;
                hid::setBleEnabled(settings::bleEnabled);
            }
            break;
        default: break;
        }
    }

    void choose(int index)
    {
        apply(screen, index);
        settings::save();
        toMain();
    }

    // How many choices list `s` has, and whether stepping past the end wraps round (named options) or stops
    // (ordered ones such as brightness). 0 = the item has no value to step (actions, the clock, info screens).
    int choiceCount(Screen s, bool &wraps)
    {
        wraps = true;
        switch (s)
        {
        case SC_PROFILE: return PROFILE_COUNT;
        case SC_TOPBAR: return settings::INFO_MODE_COUNT;
        case SC_OUTPUT: return 3;
        case SC_KNOB: return settings::KNOB_MODE_COUNT;
        case SC_LANGUAGE: return settings::LANG_COUNT;
        case SC_BLUETOOTH: return 2;                 // on / off; "Forget pairings" only by pressing OK
        case SC_HOME: wraps = false; return MAX_PAGES;
        case SC_BRIGHT: wraps = false; return settings::BRIGHT_CHOICES;
        case SC_DIM: wraps = false; return settings::DIM_CHOICES;
        case SC_AUTOLOCK: wraps = false; return lock::hasPin() ? settings::AUTOLOCK_CHOICES : 0;
        case SC_HOLD: wraps = false; return settings::HOLD_CHOICES;
        case SC_DOUBLE: wraps = false; return settings::DOUBLE_CHOICES;
        case SC_SLEEP: wraps = false; return settings::SLEEP_CHOICES;
        case SC_KNOB2: return settings::K2_COUNT;
        case SC_SLEEP_STYLE: return settings::SLEEP_STYLE_COUNT;
        case SC_UNICODE: return settings::UNI_COUNT;
        case SC_WIFI: return 2;
        default: return 0;
        }
    }

    // Step the value of list `s` by `dir` without opening it. Returns the new choice, or -1 if nothing changed.
    int stepValue(Screen s, int dir)
    {
        bool wraps = true;
        int count = choiceCount(s, wraps);
        if (count == 0)
            return -1;
        int from = currentChoice(s);
        int to = wraps ? ((from + dir) % count + count) % count : constrain(from + dir, 0, count - 1);
        if (to == from)
            return -1;
        if (s == SC_BLUETOOTH)
            forgotten = false;
        apply(s, to);
        settings::save();
        return to;
    }

    void stepClock(int row, int delta)
    {
        int h = 12, m = 0;
        if (wallclock::valid())
            wallclock::get(h, m);
        if (row == 0)
            h = ((h + delta) % 24 + 24) % 24;
        else
            m = ((m + delta) % 60 + 60) % 60;
        wallclock::setTime(h, m);
    }

    // Left / right: change the highlighted item's value in place.
    void sideways(int dir)
    {
        bool last = sel == rowCount - 1;
        if (last)
            return;
        if (screen == SC_MAIN)
        {
            if (stepValue(MAIN_ITEMS[sel], dir) >= 0)
                draw();
            return;
        }
        if (screen == SC_CLOCK)
        {
            stepClock(sel, dir);
            draw();
            return;
        }
        int to = stepValue(screen, dir);             // inside a list: pick the neighbouring choice, stay here
        if (to >= 0)
        {
            sel = to;
            draw();
        }
    }

    void moveTo(int row)
    {
        row = constrain(row, 0, rowCount - 1);
        if (row != sel)
        {
            sel = row;
            draw();
        }
    }

    // Key 1: one level up (or stop editing the clock); from the main list it closes the menu.
    void back()
    {
        if (editing)
        {
            editing = false;
            draw();
        }
        else if (screen == SC_MAIN)
        {
            menu::close();
        }
        else
        {
            toMain();
        }
    }
}

bool menu::open()
{
    return isOpen;
}

void menu::show()
{
    isOpen = true;
    screen = SC_MAIN;
    selMain = sel = 0;
    editing = false;
    forgotten = false;
    draw();
}

void menu::redraw()
{
    if (isOpen)
        draw();
}

void menu::close()
{
    if (!isOpen)
        return;
    isOpen = false;
    editing = false;
    settings::save();
    // the selection ring only exists when the knob selects keys
    app::selected = settings::knobMode == settings::KNOB_SELECT ? max(0, app::selected) : -1;
    ui::drawAll();
}

void menu::turn(int detents)
{
    if (!isOpen || detents == 0)
        return;
    if (editing)
    {
        stepClock(sel, detents);
        draw();
        return;
    }
    int old = sel;
    sel = constrain(sel + (detents > 0 ? 1 : -1), 0, rowCount - 1);
    if (sel != old)
        draw();
}

void menu::click()
{
    if (!isOpen)
        return;
    bool last = sel == rowCount - 1;                 // "Back" / "Cancel"
    if (screen == SC_MAIN)
    {
        if (last)
        {
            close();
            return;
        }
        selMain = sel;
        if (MAIN_ITEMS[sel] == SC_LOCK)              // an action, not a list
        {
            if (lock::hasPin())
                lock::lockNow();                     // closes the menu and shows the lock screen
            return;
        }
        screen = MAIN_ITEMS[sel];
        sel = currentChoice(screen);
        draw();
        return;
    }
    if (last)
    {
        toMain();
        return;
    }
    if (screen == SC_KEYS || screen == SC_ABOUT)     // read-only lists: only "Back" does something
        return;
    if (screen == SC_CLOCK)
    {
        if (!editing && !wallclock::valid())
            wallclock::setTime(12, 0);
        editing = !editing;
        draw();
        return;
    }
    choose(sel);
}

void menu::key(int index)
{
    if (!isOpen)
        return;
    switch (index)
    {
    case 0: back(); break;                                  // 1
    case 1:                                                 // 2: up (while editing the clock: number up)
        if (editing)
        {
            stepClock(sel, 1);
            draw();
        }
        else
        {
            moveTo(sel - 1);
        }
        break;
    case 2: close(); break;                                 // 3
    case 3: sideways(-1); break;                            // 4
    case 4: click(); break;                                 // 5
    case 5: sideways(1); break;                             // 6
    case 6: if (!editing) moveTo(0); break;                 // 7
    case 7:                                                 // 8: down (while editing the clock: number down)
        if (editing)
        {
            stepClock(sel, -1);
            draw();
        }
        else
        {
            moveTo(sel + 1);
        }
        break;
    case 8: if (!editing) moveTo(rowCount - 1); break;      // 9
    default: break;
    }
}

void menu::tick()
{
    if (!isOpen || screen != SC_ABOUT || millis() - aboutDrawnMs < 1000)
        return;
    // rebuild the rows and redraw only if a value changed (a redraw restarts any scrolling text)
    uint32_t before = valuesHash();
    build();
    if (valuesHash() != before)
        draw();
}
