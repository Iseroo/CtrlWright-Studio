#include "hid.h"
#include <USB.h>
#include <USBHIDKeyboard.h>
#include <USBHIDConsumerControl.h>
#include "tusb.h"

namespace
{
    // Globals: their constructors register the HID interfaces before the core starts USB.
    USBHIDKeyboard keyboard;
    USBHIDConsumerControl consumer;
}

void usbhid::begin()
{
    keyboard.begin();
    consumer.begin();
    USB.begin();                 // already started at boot (CDC on boot); harmless if called again
}

bool usbhid::ready()
{
    // Ask the USB stack directly. A host has enumerated us and has not put the bus to sleep.
    // (Events would be missed here: enumeration can finish before setup() runs.)
    return tud_mounted() && !tud_suspended();
}

void usbhid::sendKeys(const hid::Report &r)
{
    KeyReport kr;
    kr.modifiers = r.mods;
    kr.reserved = 0;
    memcpy(kr.keys, r.keys, 6);
    keyboard.sendReport(&kr);
}

void usbhid::sendConsumer(uint16_t usage)
{
    if (usage)
        consumer.press(usage);
    else
        consumer.release();
}
