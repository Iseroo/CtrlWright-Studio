// CtrlWright firmware 2.x: 3x3 keys + rotary encoder + 240x240 display on an ESP32-S3 Super Mini.
// Keyboard output over USB and Bluetooth LE; configuration over USB serial (see protocol.cpp).
//
// Knob: turning does what "Knob turns" in the settings says (pages by default, or volume, or key selection),
// a short press is the matching action (first page / mute / run the selected key), holding it opens the settings.
// In the settings the keys navigate as well (1 back, 2 up, 8 down, 4 / 6 change a value, 5 OK; see menu.cpp).
// Turning while the knob is held does a second job ("Press + turn" in the settings, volume by default).
// Keys can have a double-press and a hold action (keys.cpp); toggle keys flip between two states.
#include <Arduino.h>
#include "app.h"
#include "config.h"
#include "hid.h"
#include "input.h"
#include "settings.h"
#include "store.h"
#include "ui.h"

int app::currentPage = 0;
int app::selected = -1;

namespace
{
    const uint16_t USAGE_VOL_UP = 0x00E9, USAGE_VOL_DOWN = 0x00EA, USAGE_MUTE = 0x00E2;
    const uint16_t USAGE_NEXT = 0x00B5, USAGE_PREV = 0x00B6;
    uint32_t settingsDirtyAt = 0;           // brightness changed with the knob: saved once it settles

    void tapConsumer(uint16_t usage)
    {
        if (!hid::anyOutput())
        {
            ui::message(tr(S_NOT_CONNECTED), ui::Tone::Bad, 1500);
            return;
        }
        hid::consumerPress(usage);
        delay(15);
        hid::consumerRelease();
        delay(8);
        volume::changedByPad(usage);
    }
}

int app::slotCount()
{
    return store::pageSlotCount[currentPage];
}

void app::switchPage(int page)
{
    if (page < 0 || page >= MAX_PAGES || store::pageSlotCount[page] == 0)
        return;
    bool changed = page != currentPage;
    if (changed)
        keys::cancel();
    currentPage = page;
    selected = settings::knobMode == settings::KNOB_SELECT ? 0 : -1;
    if (menu::open())
        return;                                  // the menu redraws the grid when it closes
    ui::drawAll();
    char text[24];
    snprintf(text, sizeof(text), tr(S_PAGE_FMT), page + 1);
    ui::message(text, ui::Tone::Accent, 1000);
    if (changed)
        Serial.printf("PAGE:%d\n", page);
}

void app::stepPage(int dir)
{
    for (int i = 1; i < MAX_PAGES; i++)
    {
        int page = ((currentPage + dir * i) % MAX_PAGES + MAX_PAGES) % MAX_PAGES;
        if (store::pageSlotCount[page] > 0)
        {
            switchPage(page);
            return;
        }
    }
}

void app::goHome()
{
    if (store::pageSlotCount[settings::homePage] > 0)
    {
        if (settings::homePage != currentPage)
            switchPage(settings::homePage);
        return;
    }
    for (int page = 0; page < MAX_PAGES; page++)
    {
        if (store::pageSlotCount[page] > 0)
        {
            if (page != currentPage)
                switchPage(page);
            return;
        }
    }
}

void app::profileSwitched()
{
    keys::cancel();
    currentPage = 0;
    for (int page = 0; page < MAX_PAGES; page++)
    {
        if (store::pageSlotCount[page] > 0)
        {
            currentPage = page;
            break;
        }
    }
    selected = settings::knobMode == settings::KNOB_SELECT ? 0 : -1;
    if (!menu::open())
    {
        ui::drawAll();
        ui::message(store::profileName(store::activeProfile), ui::Tone::Accent, 1500);
    }
}

void app::select(int localIdx)
{
    if (localIdx < 0 || localIdx >= slotCount() || localIdx == selected)
        return;
    int old = selected;
    selected = localIdx;
    ui::selectionChanged(old, selected);
}

void app::fire(int localIdx, int variant)
{
    if (localIdx < 0 || localIdx >= slotCount())
        return;
    int page = currentPage;
    int gi = page * SLOTS_PER_PAGE + localIdx;
    const MacroSlot &s = store::slots[gi];
    if (!store::hasVariant(s, variant))
        variant = V_TAP;
    bool toggle = (s.flags & SLOT_TOGGLE) && variant == V_TAP;
    bool wasOn = toggle && store::toggleOn(gi);
    ui::drawCell(localIdx, true);              // the tile lights up while the macro runs
    bool sent = macro::run(gi, wasOn ? V_SECOND : variant);
    if (toggle && sent)
    {
        store::setToggle(gi, !wasOn);
        Serial.printf("TOGGLE:%d:%d\n", gi, wasOn ? 0 : 1);
    }
    if (page == currentPage)
        ui::drawCell(localIdx);
    if (!sent)
        ui::message(tr(S_NOT_CONNECTED), ui::Tone::Bad, 2000);
    if (variant == V_TAP)
        Serial.printf("FIRED:%d\n", gi);
    else
        Serial.printf("FIRED:%d:%d\n", gi, variant);
}

void app::redrawScreen()
{
    if (lock::locked())
        lock::redraw();
    else if (menu::open())
        menu::redraw();
    else
        ui::drawAll();
}

void setup()
{
    Serial.setRxBufferSize(8192);      // default is 256 bytes: too small for 500-character image lines
    Serial.begin(115200);
    settings::begin();
    input::begin();
    store::begin();
    app::selected = settings::knobMode == settings::KNOB_SELECT ? 0 : -1;
    ui::begin();
    ui::drawAll();
    ui::message("v" FW_VERSION, ui::Tone::Normal, 3000);    // version first, then the clock takes over
    lock::begin();                                          // shows the lock screen if it was locked at power-off
    hid::begin();
    wifi::begin();
}

namespace
{
    // Turning with the knob held down: the second job chosen in the settings.
    void knobSecond(int turned)
    {
        int dir = turned > 0 ? 1 : -1;
        switch (settings::knob2Mode)
        {
        case settings::K2_PAGES:
            app::stepPage(dir);
            break;
        case settings::K2_VOLUME:
            for (int i = 0; i < abs(turned) && i < 8; i++)
                tapConsumer(turned > 0 ? USAGE_VOL_UP : USAGE_VOL_DOWN);
            break;
        case settings::K2_TRACKS:
            tapConsumer(dir > 0 ? USAGE_NEXT : USAGE_PREV);
            break;
        case settings::K2_BRIGHT:
        {
            settings::brightness = (uint8_t)constrain((int)settings::brightness + dir * 10, 10, 100);
            ui::applySettings();
            char text[28];
            snprintf(text, sizeof(text), tr(S_BRIGHT_FMT), settings::brightness);
            ui::meter(text, settings::brightness, ui::Tone::Accent, 1500);
            settingsDirtyAt = millis();
            break;
        }
        case settings::K2_SELECT:
        {
            int count = app::slotCount();
            if (count > 0)
            {
                int from = app::selected < 0 ? 0 : app::selected;
                app::select(((from + turned) % count + count) % count);
            }
            break;
        }
        default:
            break;
        }
    }
}

void loop()
{
    fwupdate::tick();
    if (fwupdate::active())             // receiving new firmware: only the serial link, the screen shows progress
    {
        protocol::poll();
        return;
    }

    input::poll();
    lock::tick();
    wifi::tick();
    if (settingsDirtyAt && millis() - settingsDirtyAt > 3000)
    {
        settingsDirtyAt = 0;
        settings::save();
    }

    uint8_t key;
    if (lock::locked())                 // only the PIN: keys are digits 1..9, turning deletes, a press enters
    {
        while (input::nextKeyPress(key))
        {
            if (!ui::activity())
                lock::key(key + 1);
        }
        if (input::encoderDelta() != 0)
        {
            if (!ui::activity())
                lock::backspace();
        }
        if (input::buttonEvent() == input::Button::Click)
        {
            if (!ui::activity())
                lock::submit();
        }
        uint32_t pin = 0;
        if (hid::pairingPending(pin))   // nobody pairs a new device with a locked pad
            hid::answerPairing(false);
        protocol::poll();
        ui::tick();
        delay(1);
        return;
    }
    while (input::nextKeyPress(key))
    {
        if (ui::activity())                     // the screen was asleep: this press only wakes it
            continue;
        if (menu::open())
        {
            uint32_t waiting = 0;
            if (!hid::pairingPending(waiting))  // the pairing question covers the menu: leave it alone
                menu::key(key);
            continue;
        }
        keys::press(key);
    }
    if (!menu::open())
        keys::tick();

    int turned = input::encoderDelta();
    if (turned != 0 && ui::activity())
        turned = 0;
    if (turned != 0)
    {
        if (menu::open())
        {
            menu::turn(turned);
        }
        else if (input::buttonHeld() && settings::knob2Mode != settings::K2_OFF)
        {
            input::buttonUsed();                // no click and no menu from this press
            knobSecond(turned);
        }
        else if (settings::knobMode == settings::KNOB_PAGES)
        {
            app::stepPage(turned > 0 ? 1 : -1);
        }
        else if (settings::knobMode == settings::KNOB_VOLUME)
        {
            for (int i = 0; i < abs(turned) && i < 8; i++)
                tapConsumer(turned > 0 ? USAGE_VOL_UP : USAGE_VOL_DOWN);
        }
        else
        {
            int count = app::slotCount();
            if (count > 0)
            {
                int from = app::selected < 0 ? 0 : app::selected;
                app::select(((from + turned) % count + count) % count);
                Serial.printf("SEL:%d:%d\n", app::currentPage, app::currentPage * SLOTS_PER_PAGE + app::selected);
            }
        }
    }

    // A Bluetooth device asks to pair: show its number and wait for a press (yes) or a hold (no).
    static bool pairingShown = false;
    uint32_t pin = 0;
    bool pairing = hid::pairingPending(pin);
    if (pairing && !pairingShown)
    {
        char big[12];
        snprintf(big, sizeof(big), "%06lu", (unsigned long)pin);
        ui::activity();
        ui::modal(tr(S_PAIR_TITLE), big, tr(S_PAIR_HINT));
        pairingShown = true;
    }
    if (pairingShown)
    {
        input::Button answer = pairing ? input::buttonEvent() : input::Button::None;
        if (answer == input::Button::Click || answer == input::Button::Long)
        {
            hid::answerPairing(answer == input::Button::Click);
            pairing = false;
        }
        if (!pairing)                       // answered, or the other side gave up
        {
            pairingShown = false;
            if (menu::open())
                menu::redraw();
            else
                ui::drawAll();
        }
        protocol::poll();
        delay(1);
        return;
    }

    input::Button button = input::buttonEvent();
    if (button != input::Button::None && ui::activity())
        button = input::Button::None;           // woke the screen
    switch (button)
    {
    case input::Button::Click:
        if (menu::open())
            menu::click();
        else if (settings::knobMode == settings::KNOB_PAGES)
            app::goHome();
        else if (settings::knobMode == settings::KNOB_VOLUME)
            tapConsumer(USAGE_MUTE);
        else if (app::selected >= 0)
            app::fire(app::selected);
        break;
    case input::Button::Long:
        if (menu::open())
            menu::close();
        else
        {
            keys::cancel();
            menu::show();
        }
        break;
    default:
        break;
    }

    menu::tick();
    protocol::poll();
    ui::tick();
    delay(1);
}
