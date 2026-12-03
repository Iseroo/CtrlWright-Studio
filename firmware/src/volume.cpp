// Volume shown on the pad when the pad changes it (see app.h).
// The PC app reports the system volume on every change and every 10 s. When that report is fresh, the pad shows the
// level it expects straight away (Windows steps by 2 %), then the real one as soon as the PC confirms it.
// Without the app (Bluetooth only, app not running) it can only say "Volume +", "Volume -".
#include "app.h"
#include "settings.h"
#include "ui.h"

namespace
{
    const uint16_t USAGE_UP = 0x00E9, USAGE_DOWN = 0x00EA, USAGE_MUTE = 0x00E2;
    const uint32_t FRESH_MS = 15000;        // a report this recent means the app is listening
    const uint32_t FOLLOW_MS = 2000;        // reports this soon after the pad's own change are shown
    const uint32_t SHOW_MS = 1500;

    int level = -1;
    bool muted = false;
    uint32_t pcAt = 0;
    uint32_t padAt = 0;
    bool padChanged = false;

    void show()
    {
        char buf[32];
        if (muted)
            snprintf(buf, sizeof(buf), "%s", tr(S_MUTED));
        else
            snprintf(buf, sizeof(buf), tr(S_VOLUME_FMT), level);
        ui::message(buf, ui::Tone::Accent, SHOW_MS);
    }
}

void volume::fromPc(int percent, bool isMuted)
{
    level = constrain(percent, 0, 100);
    muted = isMuted;
    pcAt = millis();
    if (padChanged && millis() - padAt < FOLLOW_MS)
        show();
}

void volume::changedByPad(uint16_t usage)
{
    if (usage != USAGE_UP && usage != USAGE_DOWN && usage != USAGE_MUTE)
        return;
    padAt = millis();
    padChanged = true;
    bool fresh = level >= 0 && pcAt && millis() - pcAt < FRESH_MS;
    if (fresh)
    {
        // what Windows will do: up / down unmute and step by 2 %, mute toggles
        if (usage == USAGE_MUTE)
            muted = !muted;
        else
        {
            muted = false;
            level = constrain(level + (usage == USAGE_UP ? 2 : -2), 0, 100);
        }
        show();
        return;
    }
    if (usage == USAGE_MUTE)
        return;                             // without the app the pad cannot tell muted from unmuted
    ui::message(tr(usage == USAGE_UP ? S_VOL_UP : S_VOL_DOWN), ui::Tone::Accent, SHOW_MS);
}
