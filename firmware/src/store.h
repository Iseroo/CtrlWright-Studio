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
#define MAX_SEQ_STEPS  64
#define MAX_TEXT_LEN   240        // bytes of UTF-8 in a "Type text" action
#define MAX_WEB_LEN    700        // bytes of a web request (method, URL, header, body)
#define PROFILE_COUNT  4
#define PROFILE_NAME_LEN 20

// Button picture as uploaded by the PC app: 76 x 46 pixels, RGB565, high byte first.
#define IMG_W          76
#define IMG_H          46
#define IMG_BYTES      (IMG_W * IMG_H * 2)
#define IMG_MAX_UPLOAD 8000

// HID: shortcut or media keys. CDC: an event (PC action, page, lock). SEQ: key sequence. TEXT: type a text.
// WEB: an HTTP request sent by the pad itself over Wi-Fi.
enum MacroType : uint8_t { MACRO_HID = 0, MACRO_CDC = 1, MACRO_SEQ = 2, MACRO_TEXT = 3, MACRO_WEB = 4 };

// What a sequence step does (SeqStep::action)
enum StepAction : uint8_t { STEP_UP = 0, STEP_DOWN = 1, STEP_CHAR = 2 };

struct SeqStep
{
    uint32_t code;        // Arduino key code (0xF0.. media key), or a Unicode code point for STEP_CHAR
    uint16_t delayMs;     // wait before this step
    uint8_t mods;         // bit0 Ctrl, bit1 Shift, bit2 Alt, bit3 GUI
    uint8_t action;       // StepAction
};

// One thing a key can do. A key has up to four: a press, a double press, a hold, and (for a toggle key)
// the press in its second state. Sequences and texts live in their own files.
enum Variant : uint8_t { V_TAP = 0, V_DOUBLE = 1, V_HOLD = 2, V_SECOND = 3, VARIANTS = 4 };

struct KeyAction
{
    MacroType type;
    uint8_t hidKeys[MAX_HID_KEYS];
    uint8_t hidMods;
    char cdcEvent[MAX_EVENT_LEN];
    uint8_t seqStepCount;
};

#define SLOT_TOGGLE 0x01          // MacroSlot::flags: a two-state key

struct MacroSlot
{
    char label[MAX_LABEL_LEN];
    bool hasImage;
    uint8_t flags;
    uint8_t altMask;                  // bit v set: act[v] is in use (bit 0 is always the press)
    KeyAction act[VARIANTS];
    char label2[MAX_LABEL_LEN];       // name in the second state of a toggle key
    bool hasImage2;                   // picture for the second state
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

    // sequences and texts belong to one action (variant) of a slot
    void saveSeq(int slot, int variant, const SeqStep *steps, uint8_t count);
    bool loadSeq(int slot, int variant, SeqStep *steps, uint8_t &count);
    void removeSeq(int slot, int variant);
    // the text of a TEXT action, or the request of a WEB action ("METHOD\nURL\nHEADER\nBODY")
    enum Blob : uint8_t { BLOB_TEXT = 0, BLOB_WEB = 1 };
    void saveBlob(Blob kind, int slot, int variant, const char *data, size_t len);
    size_t loadBlob(Blob kind, int slot, int variant, char *out, size_t size);    // bytes read, 0-terminated
    void removeBlob(Blob kind, int slot, int variant);
    void removeAction(int slot, int variant);   // its sequence and blobs

    // second = the picture of a toggle key's second state
    bool readImage(int slot, uint8_t *buf, size_t len, bool second = false);       // exactly len bytes or false
    bool writeImage(int slot, const uint8_t *buf, size_t len, bool second = false);
    void removeImage(int slot, bool second = false);

    // toggle keys: which state each key of the active profile is in (kept in flash)
    bool toggleOn(int slot);
    void setToggle(int slot, bool on);

    // the action variant a press runs: for a toggle key in its second state, V_SECOND instead of V_TAP
    inline bool hasVariant(const MacroSlot &s, int v) { return v == V_TAP || (s.altMask & (1 << v)); }
}
