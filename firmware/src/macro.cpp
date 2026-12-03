#include "app.h"
#include "config.h"
#include "hid.h"
#include "settings.h"
#include "store.h"
#include "ui.h"

namespace
{
    // Key codes 0xF0..0xF5 are media keys (same convention as the PC app).
    bool isConsumer(uint8_t code) { return code >= 0xF0; }

    uint16_t consumerUsage(uint8_t code)
    {
        switch (code)
        {
        case 0xF0: return 0x00CD;   // play / pause
        case 0xF1: return 0x00E9;   // volume up
        case 0xF2: return 0x00EA;   // volume down
        case 0xF3: return 0x00E2;   // mute
        case 0xF4: return 0x00B5;   // next track
        case 0xF5: return 0x00B6;   // previous track
        default: return 0;
        }
    }

    void runHid(const MacroSlot &s)
    {
        bool any = false, allConsumer = true;
        for (uint8_t k : s.hidKeys)
        {
            if (!k)
                continue;
            any = true;
            if (!isConsumer(k))
                allConsumer = false;
        }
        if (any && allConsumer)
        {
            for (uint8_t k : s.hidKeys)
            {
                uint16_t usage = k ? consumerUsage(k) : 0;
                if (!usage)
                    continue;
                hid::consumerPress(usage);
                delay(TAP_HOLD_MS);
                hid::consumerRelease();
                delay(10);
                volume::changedByPad(usage);
            }
            return;
        }
        hid::pressMods(s.hidMods);
        delay(10);
        for (uint8_t k : s.hidKeys)
            if (k && !isConsumer(k))
                hid::press(k);
        delay(TAP_HOLD_MS);
        hid::releaseAll();
    }

    void runSeq(int globalIdx)
    {
        SeqStep steps[MAX_SEQ_STEPS];
        uint8_t count = 0;
        if (!store::loadSeq(globalIdx, steps, count))
            return;
        hid::releaseAll();
        hid::consumerRelease();
        for (uint8_t i = 0; i < count; i++)
        {
            const SeqStep &st = steps[i];
            delay(st.delayMs < 8 ? 8 : st.delayMs);      // Bluetooth needs a few ms between reports
            bool consumer = isConsumer(st.keycode);
            if (st.keyDown)
            {
                if (consumer)
                {
                    hid::consumerPress(consumerUsage(st.keycode));
                }
                else
                {
                    if (st.mods)
                        hid::pressMods(st.mods);
                    if (st.keycode)
                        hid::press(st.keycode);
                }
            }
            else if (consumer)
            {
                hid::consumerRelease();
            }
            else
            {
                if (st.keycode)
                    hid::release(st.keycode);
                if (st.mods)
                    hid::releaseMods(st.mods);
            }
        }
        delay(8);
        hid::releaseAll();
        hid::consumerRelease();
    }
}

bool macro::run(int globalIdx)
{
    if (globalIdx < 0 || globalIdx >= MAX_SLOTS)
        return false;
    const MacroSlot &s = store::slots[globalIdx];

    if (s.type == MACRO_CDC)
    {
        // "PAGE:n" is handled by the pad itself; everything else goes to the PC app.
        if (strncmp(s.cdcEvent, "PAGE:", 5) == 0)
        {
            int page = atoi(s.cdcEvent + 5);
            app::switchPage(page);
            Serial.printf("EVENT:PAGE_SWITCH:%d\n", page);
            return true;
        }
        if (strcmp(s.cdcEvent, "LOCK") == 0)                  // "Lock pad" key
        {
            if (!lock::lockNow())
                ui::message(tr(S_NO_PIN), ui::Tone::Bad, 2500);
            return true;
        }
        Serial.printf("EVENT:%s\n", s.cdcEvent);
        return true;
    }

    if (!hid::anyOutput())
        return false;
    if (s.type == MACRO_SEQ)
        runSeq(globalIdx);
    else
        runHid(s);
    return true;
}
