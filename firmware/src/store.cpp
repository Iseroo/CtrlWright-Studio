#include "store.h"
#include <LittleFS.h>
#include <Preferences.h>

MacroSlot store::slots[MAX_SLOTS];
int store::pageSlotCount[MAX_PAGES] = {9, 0, 0};
int store::activeProfile = 0;

namespace
{
    const uint32_t MAGIC = 0x4D414352;     // "MACR"
    const uint32_t VERSION = 5;
    const char *NAMES_FILE = "/profiles.bin";

    char names[PROFILE_COUNT][PROFILE_NAME_LEN];

    // every file of a profile carries its number: /p0_slots.bin, /p0_img_3.raw, /p0_seq_3.bin
    String slotsPath(int profile) { return "/p" + String(profile) + "_slots.bin"; }
    String seqPath(int slot) { return "/p" + String(store::activeProfile) + "_seq_" + String(slot) + ".bin"; }
    String imgPath(int slot) { return "/p" + String(store::activeProfile) + "_img_" + String(slot) + ".raw"; }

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
            slots[i].type = MACRO_HID;
            strncpy(slots[i].label, defs[i].label, MAX_LABEL_LEN - 1);
            slots[i].hidKeys[0] = defs[i].key;
            slots[i].hidMods = defs[i].mods;
        }
        pageSlotCount[0] = SLOTS_PER_PAGE;
        pageSlotCount[1] = 0;
        pageSlotCount[2] = 0;
    }

    bool load(int profile)
    {
        using namespace store;
        fs::File f = LittleFS.open(slotsPath(profile), "r");
        if (!f)
            return false;
        uint32_t magic = 0, version = 0;
        bool ok = f.size() == 8 + sizeof(pageSlotCount) + sizeof(slots) &&
                  f.read((uint8_t *)&magic, 4) == 4 && f.read((uint8_t *)&version, 4) == 4 &&
                  magic == MAGIC && version == VERSION &&
                  f.read((uint8_t *)pageSlotCount, sizeof(pageSlotCount)) == sizeof(pageSlotCount) &&
                  f.read((uint8_t *)slots, sizeof(slots)) == sizeof(slots);
        f.close();
        if (!ok)
            return false;
        for (int p = 0; p < MAX_PAGES; p++)
            pageSlotCount[p] = constrain(pageSlotCount[p], 0, SLOTS_PER_PAGE);
        for (MacroSlot &s : slots)
        {
            s.label[MAX_LABEL_LEN - 1] = '\0';
            s.cdcEvent[MAX_EVENT_LEN - 1] = '\0';
        }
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
    Preferences prefs;
    prefs.begin("ctrlwright", false);
    prefs.putUChar("profile", (uint8_t)profile);
    prefs.end();
}

void store::saveSeq(int slot, const SeqStep *steps, uint8_t count)
{
    if (count == 0)
    {
        removeSeq(slot);
        return;
    }
    fs::File f = LittleFS.open(seqPath(slot), "w");
    if (!f)
        return;
    f.write(&count, 1);
    f.write((const uint8_t *)steps, count * sizeof(SeqStep));
    f.close();
}

bool store::loadSeq(int slot, SeqStep *steps, uint8_t &count)
{
    count = 0;
    fs::File f = LittleFS.open(seqPath(slot), "r");
    if (!f)
        return false;
    uint8_t n = 0;
    f.read(&n, 1);
    if (n > MAX_SEQ_STEPS)
        n = MAX_SEQ_STEPS;
    size_t got = f.read((uint8_t *)steps, n * sizeof(SeqStep));
    f.close();
    count = (uint8_t)(got / sizeof(SeqStep));
    return count > 0;
}

void store::removeSeq(int slot)
{
    String p = seqPath(slot);
    if (LittleFS.exists(p))
        LittleFS.remove(p);
}

bool store::readImage(int slot, uint8_t *buf, size_t len)
{
    fs::File f = LittleFS.open(imgPath(slot), "r");
    if (!f)
        return false;
    size_t got = f.read(buf, len);
    f.close();
    return got == len;
}

bool store::writeImage(int slot, const uint8_t *buf, size_t len)
{
    fs::File f = LittleFS.open(imgPath(slot), "w");
    if (!f)
        return false;
    size_t put = f.write(buf, len);
    f.close();
    return put == len;
}

void store::removeImage(int slot)
{
    String p = imgPath(slot);
    if (LittleFS.exists(p))
        LittleFS.remove(p);
}
