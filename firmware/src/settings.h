// Settings changed on the pad itself (kept in flash), the wall clock, the "now playing" text from the PC,
// and the translated texts of the pad's own screens.
#pragma once
#include <Arduino.h>

namespace settings
{
    enum KnobMode : uint8_t { KNOB_PAGES = 0, KNOB_VOLUME = 1, KNOB_SELECT = 2, KNOB_MODE_COUNT = 3 };
    // what the middle of the top bar shows
    enum InfoMode : uint8_t { INFO_CLOCK = 0, INFO_DATE = 1, INFO_MEDIA = 2, INFO_PROFILE = 3, INFO_OFF = 4, INFO_MODE_COUNT = 5 };
    enum Language : uint8_t { LANG_EN = 0, LANG_HU = 1, LANG_DE = 2, LANG_ES = 3, LANG_FR = 4, LANG_COUNT = 5 };

    extern uint8_t knobMode;
    extern uint8_t infoMode;
    extern uint8_t language;
    extern uint8_t brightness;      // backlight, percent
    extern uint8_t dimIndex;        // index into the dim-after choices
    extern uint8_t homePage;        // page a short press of the knob jumps to
    extern uint8_t bleEnabled;      // Bluetooth radio on (1) or off (0)
    extern uint8_t autoLockIndex;   // index into the auto-lock choices (0 = never)

    constexpr int DIM_CHOICES = 4;
    constexpr int BRIGHT_CHOICES = 4;
    constexpr int AUTOLOCK_CHOICES = 5;

    void begin();                   // load from flash
    void save();

    uint16_t dimMinutes(int index); // 0 = never
    uint32_t dimAfterMs();
    uint8_t brightnessChoice(int index);
    uint16_t autoLockMinutes(int index); // 0 = never
}

namespace wallclock
{
    void setEpoch(uint32_t localSeconds);            // seconds since 1970, already in local time
    void setTime(int hour, int minute);              // by hand: keeps the date
    bool valid();                                    // false until set since power-up
    void get(int &hour, int &minute);
    void getDate(int &year, int &month, int &day);
}

namespace nowplaying
{
    void set(const char *text);     // from the PC app; "" = nothing playing
    const char *get();              // "" when nothing is playing or the PC has gone quiet
}

// Texts of the pad's own screens.
enum StrId : uint8_t
{
    S_SETTINGS, S_BACK, S_PROFILE, S_TOPBAR, S_OUTPUT, S_KNOB, S_BRIGHT, S_DIM, S_CLOCK, S_LANGUAGE, S_BLUETOOTH,
    S_AUTO, S_USB,
    S_KNOB_PAGES, S_KNOB_VOLUME, S_KNOB_SELECT,
    S_NEVER, S_MINUTES_FMT,
    S_INFO_CLOCK, S_INFO_DATE, S_INFO_MEDIA, S_INFO_PROFILE, S_INFO_OFF,
    S_FORGET, S_CANCEL, S_DONE,
    S_HOURS, S_MINUTES, S_NOT_SET,
    S_NOT_CONNECTED, S_PAGE_FMT,
    S_HOME, S_ON, S_OFF, S_PAIR_TITLE, S_PAIR_HINT,
    S_UPDATING, S_UPDATE_HINT, S_UPDATE_FAILED,
    S_LOCK_NOW, S_AUTOLOCK, S_LOCKED, S_ENTER_PIN, S_WRONG_PIN, S_WAIT_FMT, S_PC_LOCKED, S_NO_PIN,
    S_VOLUME_FMT, S_MUTED, S_VOL_UP, S_VOL_DOWN,
    S_MENU_KEYS, S_ABOUT, S_KEY_FMT, S_UP, S_DOWN, S_VALUE_PREV, S_VALUE_NEXT, S_OK, S_CLOSE_MENU, S_FIRST_ITEM, S_LAST_ITEM, S_KNOB_TURN, S_KNOB_PRESS, S_KNOB_HOLD, S_MOVE,
    S_FIRMWARE, S_APP_NEEDED, S_CONNECTED, S_SIGNAL, S_TEMP, S_UPTIME, S_FREE_RAM, S_STORAGE, S_BT_ADDRESS,
    S_COUNT
};

const char *tr(StrId id);
const char *languageName(int language);
