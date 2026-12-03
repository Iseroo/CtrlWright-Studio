// Macro slots, pages, sequences and button pictures, kept in LittleFS.
// There are PROFILE_COUNT independent profiles; one is active and loaded into `slots`.
#pragma once
#include <Arduino.h>

#define SLOTS_PER_PAGE 9
#define MAX_PAGES      3
#define MAX_SLOTS      (SLOTS_PER_PAGE * MAX_PAGES)
#define MAX_HID_KEYS   6
#define MAX_LABEL_LEN  32
#define MAX_EVENT_LEN  32
#define MAX_SEQ_STEPS  20
#define PROFILE_COUNT  4
#define PROFILE_NAME_LEN 20

// Button picture as uploaded by the PC app: 76 x 46 pixels, RGB565, high byte first.
#define IMG_W          76
#define IMG_H          46
#define IMG_BYTES      (IMG_W * IMG_H * 2)
#define IMG_MAX_UPLOAD 8000

enum MacroType : uint8_t { MACRO_HID = 0, MACRO_CDC = 1, MACRO_SEQ = 2 };

struct SeqStep
{
    uint8_t keycode;      // Arduino key code, or 0xF0.. for a media key
    uint8_t mods;         // bit0 Ctrl, bit1 Shift, bit2 Alt, bit3 GUI
    uint16_t delayMs;     // wait before this step
    bool keyDown;         // true = press, false = release
};

struct MacroSlot
{
    MacroType type;
    char label[MAX_LABEL_LEN];
    uint8_t hidKeys[MAX_HID_KEYS];
    uint8_t hidMods;
    char cdcEvent[MAX_EVENT_LEN];
    bool hasImage;
    uint8_t seqStepCount;
};

namespace store
{
    extern MacroSlot slots[MAX_SLOTS];          // the active profile
    extern int pageSlotCount[MAX_PAGES];
    extern int activeProfile;                   // 0..PROFILE_COUNT-1

    void begin();                 // mount the filesystem, load the active profile (or defaults)
    void save();                  // write the active profile's slots

    const char *profileName(int profile);
    void setProfileName(int profile, const char *name);
    void switchProfile(int profile);            // loads it into `slots`

    void saveSeq(int slot, const SeqStep *steps, uint8_t count);
    bool loadSeq(int slot, SeqStep *steps, uint8_t &count);
    void removeSeq(int slot);

    bool readImage(int slot, uint8_t *buf, size_t len);       // exactly len bytes or false
    bool writeImage(int slot, const uint8_t *buf, size_t len);
    void removeImage(int slot);
}
