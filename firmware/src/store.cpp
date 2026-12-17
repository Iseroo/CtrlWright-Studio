#include "store.h"
#include <LittleFS.h>
#include <Preferences.h>

MacroSlot store::slots[MAX_SLOTS];
int store::pageSlotCount[MAX_PAGES] = {9, 0, 0};
int store::activeProfile = 0;

namespace
{
    const uint32_t MAGIC = 0x4D414352;     // "MACR"
    const uint32_t VERSION = 6;             // 6: actions per variant (double, hold, toggle), text and web actions

    // layout of version 5 (firmware 2.0 .. 2.8), read once and converted
    struct SlotV5
    {
        MacroType type;
        char label[MAX_LABEL_LEN];
        uint8_t hidKeys[MAX_HID_KEYS];
        uint8_t hidMods;
        char cdcEvent[MAX_EVENT_LEN];
        bool hasImage;
        uint8_t seqStepCount;
    };
    struct StepV5
    {
        uint8_t keycode;
        uint8_t mods;
        uint16_t delayMs;
        bool keyDown;
    };
    const uint8_t SEQ_V2 = 0xFF;            // first byte of a sequence file in the current format

    uint32_t toggles = 0;                   // bit per slot of the active profile
    const char *NAMES_FILE = "/profiles.bin";

    char names[PROFILE_COUNT][PROFILE_NAME_LEN];

    // every file of a profile carries its number: /p0_slots.bin, /p0_img_3.raw, /p0_seq_3.bin
    String slotsPath(int profile) { return "/p" + String(profile) + "_slots.bin"; }
    // the press (variant 0) keeps the old file names, so files of earlier firmware still match
    String variantSuffix(int variant) { return variant > 0 ? "_v" + String(variant) : String(); }
    String seqPath(int slot, int variant)
    {
        return "/p" + String(store::activeProfile) + "_seq_" + String(slot) + variantSuffix(variant) + ".bin";
    }
    String blobPath(store::Blob kind, int slot, int variant)
    {
        return "/p" + String(store::activeProfile) + (kind == store::BLOB_WEB ? "_web_" : "_txt_") + String(slot) +
               variantSuffix(variant) + ".bin";
    }
    String imgPath(int slot, bool second)
    {
        return "/p" + String(store::activeProfile) + "_img_" + String(slot) + (second ? "_b" : "") + ".raw";
    }
    String togglesKey(int profile) { return "tg" + String(profile); }

    void loadToggles()
    {
        Preferences prefs;
        prefs.begin("ctrlwright", true);
        toggles = prefs.getULong(togglesKey(store::activeProfile).c_str(), 0);
        prefs.end();
    }

    void defaults()
    {
        using namespace store;
        memset(slots, 0, sizeof(slots));
        struct Def
        {
            const char *label;
            uint8_t key;
            uint8_t mods;
        };
        static const Def defs[SLOTS_PER_PAGE] = {
            {"Copy", 'c', 0x01}, {"Paste", 'v', 0x01}, {"Undo", 'z', 0x01},
            {"Vol -", 0xF2, 0x00}, {"Play", 0xF0, 0x00}, {"Vol +", 0xF1, 0x00},
            {"Save", 's', 0x01}, {"SelAll", 'a', 0x01}, {"Mute", 0xF3, 0x00},
        };
        for (int i = 0; i < SLOTS_PER_PAGE; i++)
        {
            slots[i].act[V_TAP].type = MACRO_HID;
            strncpy(slots[i].label, defs[i].label, MAX_LABEL_LEN - 1);
            slots[i].act[V_TAP].hidKeys[0] = defs[i].key;
            slots[i].act[V_TAP].hidMods = defs[i].mods;
        }
        pageSlotCount[0] = SLOTS_PER_PAGE;
        pageSlotCount[1] = 0;
        pageSlotCount[2] = 0;
    }

    void fixSlots()
    {
        using namespace store;
        for (int p = 0; p < MAX_PAGES; p++)
            pageSlotCount[p] = constrain(pageSlotCount[p], 0, SLOTS_PER_PAGE);
        for (MacroSlot &s : slots)
        {
            s.label[MAX_LABEL_LEN - 1] = '\0';
            s.label2[MAX_LABEL_LEN - 1] = '\0';
            s.altMask |= 1;
            for (KeyAction &a : s.act)
            {
                a.cdcEvent[MAX_EVENT_LEN - 1] = '\0';
                if (a.type > MACRO_WEB)
                    a.type = MACRO_HID;
            }
        }
    }

    // firmware 2.8 and earlier: one action per key, sequence steps of 6 bytes
    bool loadV5(fs::File &f)
    {
        using namespace store;
        if (f.size() != 8 + sizeof(pageSlotCount) + sizeof(SlotV5) * MAX_SLOTS ||
            f.read((uint8_t *)pageSlotCount, sizeof(pageSlotCount)) != sizeof(pageSlotCount))
            return false;
        memset(slots, 0, sizeof(slots));
        for (int i = 0; i < MAX_SLOTS; i++)
        {
            SlotV5 old;
            if (f.read((uint8_t *)&old, sizeof(old)) != sizeof(old))
                return false;
            MacroSlot &s = slots[i];
            memcpy(s.label, old.label, MAX_LABEL_LEN);
            s.hasImage = old.hasImage;
            s.altMask = 1;
            KeyAction &a = s.act[V_TAP];
            a.type = old.type;
            memcpy(a.hidKeys, old.hidKeys, MAX_HID_KEYS);
            a.hidMods = old.hidMods;
            memcpy(a.cdcEvent, old.cdcEvent, MAX_EVENT_LEN);
            a.seqStepCount = old.seqStepCount;
        }
        return true;
    }

    bool load(int profile)
    {
        using namespace store;
        fs::File f = LittleFS.open(slotsPath(profile), "r");
        if (!f)
            return false;
        uint32_t magic = 0, version = 0;
        bool ok = f.read((uint8_t *)&magic, 4) == 4 && f.read((uint8_t *)&version, 4) == 4 && magic == MAGIC;
        bool migrated = false;
        if (ok && version == VERSION)
        {
            ok = f.size() == 8 + sizeof(pageSlotCount) + sizeof(slots) &&
                 f.read((uint8_t *)pageSlotCount, sizeof(pageSlotCount)) == sizeof(pageSlotCount) &&
                 f.read((uint8_t *)slots, sizeof(slots)) == sizeof(slots);
        }
        else if (ok && version == 5)
        {
            ok = loadV5(f);
            migrated = ok;
        }
        else
        {
            ok = false;
        }
        f.close();
        if (!ok)
            return false;
        fixSlots();
        if (migrated)
            store::save();                  // write it once in the new format (sequence files convert on use)
        return pageSlotCount[0] + pageSlotCount[1] + pageSlotCount[2] > 0;
    }

    void loadNames()
    {
        bool ok = false;
        fs::File f = LittleFS.open(NAMES_FILE, "r");
        if (f)
        {
            ok = f.size() == sizeof(names) && f.read((uint8_t *)names, sizeof(names)) == sizeof(names);
            f.close();
        }
        for (int i = 0; i < PROFILE_COUNT; i++)
        {
            names[i][PROFILE_NAME_LEN - 1] = '\0';
            if (!ok || names[i][0] == '\0')
                snprintf(names[i], PROFILE_NAME_LEN, "Profile %d", i + 1);
        }
    }

    void saveNames()
    {
        fs::File f = LittleFS.open(NAMES_FILE, "w");
        if (!f)
            return;
        f.write((const uint8_t *)names, sizeof(names));
        f.close();
    }
}

void store::begin()
{
    LittleFS.begin(true);                  // formats the partition on first boot
    loadNames();
    Preferences prefs;
    prefs.begin("ctrlwright", true);
    activeProfile = constrain((int)prefs.getUChar("profile", 0), 0, PROFILE_COUNT - 1);
    prefs.end();
    if (!load(activeProfile))
        defaults();
    loadToggles();
}

void store::save()
{
    fs::File f = LittleFS.open(slotsPath(activeProfile), "w");
    if (!f)
        return;
    f.write((const uint8_t *)&MAGIC, 4);
    f.write((const uint8_t *)&VERSION, 4);
    f.write((const uint8_t *)pageSlotCount, sizeof(pageSlotCount));
    f.write((const uint8_t *)slots, sizeof(slots));
    f.close();
}

const char *store::profileName(int profile)
{
    return names[constrain(profile, 0, PROFILE_COUNT - 1)];
}

void store::setProfileName(int profile, const char *name)
{
    if (profile < 0 || profile >= PROFILE_COUNT || !name || !name[0])
        return;
    strncpy(names[profile], name, PROFILE_NAME_LEN - 1);
    names[profile][PROFILE_NAME_LEN - 1] = '\0';
    saveNames();
}

void store::switchProfile(int profile)
{
    if (profile < 0 || profile >= PROFILE_COUNT || profile == activeProfile)
        return;
    activeProfile = profile;
    if (!load(profile))
        defaults();
    loadToggles();
    Preferences prefs;
    prefs.begin("ctrlwright", false);
    prefs.putUChar("profile", (uint8_t)profile);
    prefs.end();
}

void store::saveSeq(int slot, int variant, const SeqStep *steps, uint8_t count)
{
    if (count == 0)
    {
        removeSeq(slot, variant);
        return;
    }
    fs::File f = LittleFS.open(seqPath(slot, variant), "w");
    if (!f)
        return;
    f.write(&SEQ_V2, 1);
    f.write(&count, 1);
    f.write((const uint8_t *)steps, count * sizeof(SeqStep));
    f.close();
}

bool store::loadSeq(int slot, int variant, SeqStep *steps, uint8_t &count)
{
    count = 0;
    fs::File f = LittleFS.open(seqPath(slot, variant), "r");
    if (!f)
        return false;
    uint8_t first = 0, n = 0;
    f.read(&first, 1);
    if (first == SEQ_V2)
    {
        f.read(&n, 1);
        n = min<uint8_t>(n, MAX_SEQ_STEPS);
        size_t got = f.read((uint8_t *)steps, n * sizeof(SeqStep));
        count = (uint8_t)(got / sizeof(SeqStep));
    }
    else                                    // written by firmware 2.8 or earlier: at most 20 steps of 6 bytes
    {
        n = min<uint8_t>(first, 20);
        StepV5 old;
        while (count < n && f.read((uint8_t *)&old, sizeof(old)) == sizeof(old))
        {
            steps[count].code = old.keycode;
            steps[count].mods = old.mods;
            steps[count].delayMs = old.delayMs;
            steps[count].action = old.keyDown ? STEP_DOWN : STEP_UP;
            count++;
        }
    }
    f.close();
    return count > 0;
}

void store::removeSeq(int slot, int variant)
{
    String p = seqPath(slot, variant);
    if (LittleFS.exists(p))
        LittleFS.remove(p);
}

void store::saveBlob(Blob kind, int slot, int variant, const char *data, size_t len)
{
    if (!data || len == 0)
    {
        removeBlob(kind, slot, variant);
        return;
    }
    fs::File f = LittleFS.open(blobPath(kind, slot, variant), "w");
    if (!f)
        return;
    f.write((const uint8_t *)data, len);
    f.close();
}

size_t store::loadBlob(Blob kind, int slot, int variant, char *out, size_t size)
{
    if (size == 0)
        return 0;
    out[0] = '\0';
    fs::File f = LittleFS.open(blobPath(kind, slot, variant), "r");
    if (!f)
        return 0;
    size_t got = f.read((uint8_t *)out, size - 1);
    f.close();
    out[got] = '\0';
    return got;
}

void store::removeBlob(Blob kind, int slot, int variant)
{
    String p = blobPath(kind, slot, variant);
    if (LittleFS.exists(p))
        LittleFS.remove(p);
}

void store::removeAction(int slot, int variant)
{
    removeSeq(slot, variant);
    removeBlob(BLOB_TEXT, slot, variant);
    removeBlob(BLOB_WEB, slot, variant);
}

bool store::readImage(int slot, uint8_t *buf, size_t len, bool second)
{
    fs::File f = LittleFS.open(imgPath(slot, second), "r");
    if (!f)
        return false;
    size_t got = f.read(buf, len);
    f.close();
    return got == len;
}

bool store::writeImage(int slot, const uint8_t *buf, size_t len, bool second)
{
    fs::File f = LittleFS.open(imgPath(slot, second), "w");
    if (!f)
        return false;
    size_t put = f.write(buf, len);
    f.close();
    return put == len;
}

void store::removeImage(int slot, bool second)
{
    String p = imgPath(slot, second);
    if (LittleFS.exists(p))
        LittleFS.remove(p);
}

bool store::toggleOn(int slot)
{
    return slot >= 0 && slot < MAX_SLOTS && (toggles >> slot) & 1;
}

void store::setToggle(int slot, bool on)
{
    if (slot < 0 || slot >= MAX_SLOTS || toggleOn(slot) == on)
        return;
    toggles = on ? (toggles | (1UL << slot)) : (toggles & ~(1UL << slot));
    Preferences prefs;                      // NVS spreads its writes, so a toggle per press is fine
    prefs.begin("ctrlwright", false);
    prefs.putULong(togglesKey(activeProfile).c_str(), toggles);
    prefs.end();
}
