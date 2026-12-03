// Settings menu on the pad. Hold the knob to open it. Turn to move, press to open a sub-menu or pick a choice,
// hold again to leave. Every item of the main list opens its own list of choices.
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
        SC_LOCK, SC_AUTOLOCK
    };
    // main list, in this order; the last row is "Back"
    const Screen MAIN_ITEMS[] = {SC_LOCK, SC_PROFILE, SC_TOPBAR, SC_HOME, SC_OUTPUT, SC_KNOB, SC_BRIGHT, SC_DIM, SC_AUTOLOCK, SC_CLOCK,
                                 SC_LANGUAGE, SC_BLUETOOTH};
    const int MAIN_COUNT = sizeof(MAIN_ITEMS) / sizeof(MAIN_ITEMS[0]);

    const int MAX_ROWS = 14;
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

    const StrId INFO_NAMES[] = {S_INFO_CLOCK, S_INFO_DATE, S_INFO_MEDIA, S_INFO_PROFILE, S_INFO_OFF};
    const StrId KNOB_NAMES[] = {S_KNOB_PAGES, S_KNOB_VOLUME, S_KNOB_SELECT};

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
        case SC_BLUETOOTH:
            snprintf(out, n, "%s", forgotten ? tr(S_DONE) : tr(settings::bleEnabled ? S_ON : S_OFF));
            break;
        default: break;
        }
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
        case SC_BLUETOOTH:
            add(tr(S_ON), nullptr, settings::bleEnabled);
            add(tr(S_OFF), nullptr, !settings::bleEnabled);
            add(tr(S_FORGET));
            break;
        }
        add(tr(S_BACK));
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

    void choose(int index)
    {
        switch (screen)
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
        settings::save();
        toMain();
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
        int h = 12, m = 0;
        if (wallclock::valid())
            wallclock::get(h, m);
        if (sel == 0)
            h = ((h + detents) % 24 + 24) % 24;
        else
            m = ((m + detents) % 60 + 60) % 60;
        wallclock::setTime(h, m);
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
