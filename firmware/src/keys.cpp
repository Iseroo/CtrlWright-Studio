// Press, double press and hold on the same key.
//
// A key that only has a press action fires the moment it goes down, as before. A key with a hold action waits:
// held long enough, it runs "hold"; let go sooner, it is a press. A key with a double-press action waits after
// being let go: a second press within the double-press time runs "double", otherwise the press runs. Pressing
// another key settles a waiting key first, so the order of actions follows the order of the keys.
#include "app.h"
#include "input.h"
#include "settings.h"
#include "store.h"

namespace
{
    enum Phase : uint8_t { IDLE, DOWN, WAIT_SECOND, SWALLOW };
    Phase phase[SLOTS_PER_PAGE] = {};
    uint32_t since[SLOTS_PER_PAGE] = {};

    const MacroSlot &slotOf(int local)
    {
        return store::slots[app::currentPage * SLOTS_PER_PAGE + local];
    }

    void settleOthers(int except)
    {
        for (int k = 0; k < SLOTS_PER_PAGE; k++)
        {
            if (k != except && phase[k] == WAIT_SECOND)
            {
                phase[k] = IDLE;
                app::fire(k, V_TAP);
            }
        }
    }
}

void keys::press(int local)
{
    settleOthers(local);
    if (local < 0 || local >= app::slotCount())
        return;
    if (settings::knobMode == settings::KNOB_SELECT)
        app::select(local);
    const MacroSlot &s = slotOf(local);
    if (phase[local] == WAIT_SECOND)
    {
        phase[local] = SWALLOW;
        app::fire(local, V_DOUBLE);
        return;
    }
    if (!store::hasVariant(s, V_DOUBLE) && !store::hasVariant(s, V_HOLD))
    {
        phase[local] = IDLE;
        app::fire(local, V_TAP);
        return;
    }
    phase[local] = DOWN;
    since[local] = millis();
}

void keys::tick()
{
    uint32_t now = millis();
    for (int k = 0; k < SLOTS_PER_PAGE; k++)
    {
        switch (phase[k])
        {
        case DOWN:
        {
            const MacroSlot &s = slotOf(k);
            if (store::hasVariant(s, V_HOLD) && now - since[k] >= settings::holdMs(settings::holdIndex))
            {
                phase[k] = SWALLOW;                 // the release that follows does nothing
                app::fire(k, V_HOLD);
            }
            else if (!input::keyHeld((uint8_t)k))
            {
                if (store::hasVariant(s, V_DOUBLE))
                {
                    phase[k] = WAIT_SECOND;
                    since[k] = now;
                }
                else
                {
                    phase[k] = IDLE;
                    app::fire(k, V_TAP);
                }
            }
            break;
        }
        case WAIT_SECOND:
            if (now - since[k] >= settings::doubleMs(settings::doubleIndex))
            {
                phase[k] = IDLE;
                app::fire(k, V_TAP);
            }
            break;
        case SWALLOW:
            if (!input::keyHeld((uint8_t)k))
                phase[k] = IDLE;
            break;
        default:
            break;
        }
    }
}

void keys::cancel()
{
    for (Phase &p : phase)
        p = IDLE;
}
