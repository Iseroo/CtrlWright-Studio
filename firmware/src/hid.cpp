#include "hid.h"
#include "settings.h"
#include <Preferences.h>

namespace
{
    hid::Report report = {};
    hid::Output outMode = hid::Output::Auto;

    bool toUsb()
    {
        if (outMode == hid::Output::Ble)
            return false;
        return usbhid::ready();
    }

    bool toBle()
    {
        if (outMode == hid::Output::Usb)
            return false;
        if (outMode == hid::Output::Auto && usbhid::ready())
            return false;                       // plugged into a computer: USB wins
        return blehid::connected();
    }

    void sendKeys()
    {
        if (toUsb())
            usbhid::sendKeys(report);
        if (toBle())
            blehid::sendKeys(report);
    }

    // ASCII -> HID usage on a US layout. Sets `shift` when the character needs Shift.
    uint8_t asciiToUsage(uint8_t c, bool &shift)
    {
        shift = false;
        if (c >= 'a' && c <= 'z') return (uint8_t)(0x04 + (c - 'a'));
        if (c >= 'A' && c <= 'Z') { shift = true; return (uint8_t)(0x04 + (c - 'A')); }
        if (c >= '1' && c <= '9') return (uint8_t)(0x1E + (c - '1'));
        switch (c)
        {
        case '0': return 0x27;
        case '\n': return 0x28;
        case 27: return 0x29;
        case '\b': return 0x2A;
        case '\t': return 0x2B;
        case ' ': return 0x2C;
        case '-': return 0x2D;
        case '=': return 0x2E;
        case '[': return 0x2F;
        case ']': return 0x30;
        case '\\': return 0x31;
        case ';': return 0x33;
        case '\'': return 0x34;
        case '`': return 0x35;
        case ',': return 0x36;
        case '.': return 0x37;
        case '/': return 0x38;
        }
        shift = true;
        switch (c)
        {
        case '!': return 0x1E;
        case '@': return 0x1F;
        case '#': return 0x20;
        case '$': return 0x21;
        case '%': return 0x22;
        case '^': return 0x23;
        case '&': return 0x24;
        case '*': return 0x25;
        case '(': return 0x26;
        case ')': return 0x27;
        case '_': return 0x2D;
        case '+': return 0x2E;
        case '{': return 0x2F;
        case '}': return 0x30;
        case '|': return 0x31;
        case ':': return 0x33;
        case '"': return 0x34;
        case '~': return 0x35;
        case '<': return 0x36;
        case '>': return 0x37;
        case '?': return 0x38;
        }
        shift = false;
        return 0;
    }

    // Returns the HID usage for a key code, or 0. Modifier keys come back through `mods`.
    uint8_t decode(uint8_t key, uint8_t &mods)
    {
        mods = 0;
        if (key >= 136)
            return (uint8_t)(key - 136);
        if (key >= 128)
        {
            mods = (uint8_t)(1 << (key - 128));
            return 0;
        }
        bool shift;
        uint8_t usage = asciiToUsage(key, shift);
        if (usage && shift)
            mods = 0x02;
        return usage;
    }
}

void hid::begin()
{
    Preferences prefs;
    prefs.begin("ctrlwright", true);
    uint8_t m = prefs.getUChar("out", 0);
    prefs.end();
    outMode = m <= 2 ? (Output)m : Output::Auto;

    usbhid::begin();
    if (settings::bleEnabled)
        blehid::setEnabled(true);
}

bool hid::usbReady() { return usbhid::ready(); }
bool hid::bleConnected() { return blehid::connected(); }
int hid::bleRssi() { return blehid::rssi(); }
bool hid::usingBle() { return toBle(); }
bool hid::anyOutput() { return toUsb() || toBle(); }
hid::Output hid::mode() { return outMode; }

void hid::setMode(Output m)
{
    releaseAll();
    outMode = m;
    Preferences prefs;
    prefs.begin("ctrlwright", false);
    prefs.putUChar("out", (uint8_t)m);
    prefs.end();
}

void hid::forgetBonds()
{
    blehid::forgetBonds();
}

void hid::setBleEnabled(bool on) { blehid::setEnabled(on); }
bool hid::pairingPending(uint32_t &pin) { return blehid::pairingPending(pin); }
void hid::answerPairing(bool accept) { blehid::answerPairing(accept); }

void hid::pressMods(uint8_t mask)
{
    report.mods |= (uint8_t)(mask & 0x0F);
    sendKeys();
}

void hid::releaseMods(uint8_t mask)
{
    report.mods &= (uint8_t)~(mask & 0x0F);
    sendKeys();
}

void hid::press(uint8_t key)
{
    uint8_t mods;
    uint8_t usage = decode(key, mods);
    report.mods |= mods;
    if (usage)
    {
        bool present = false;
        for (uint8_t k : report.keys)
            present |= (k == usage);
        if (!present)
        {
            for (uint8_t &k : report.keys)
            {
                if (k == 0)
                {
                    k = usage;
                    break;
                }
            }
        }
    }
    sendKeys();
}

void hid::release(uint8_t key)
{
    uint8_t mods;
    uint8_t usage = decode(key, mods);
    report.mods &= (uint8_t)~mods;
    if (usage)
    {
        for (uint8_t &k : report.keys)
            if (k == usage)
                k = 0;
    }
    sendKeys();
}

void hid::releaseAll()
{
    report = {};
    // clear both links, whichever is active, so no key can stay stuck after a switch
    if (usbhid::ready())
        usbhid::sendKeys(report);
    if (blehid::connected())
        blehid::sendKeys(report);
}

void hid::consumerPress(uint16_t usage)
{
    if (toUsb())
        usbhid::sendConsumer(usage);
    if (toBle())
        blehid::sendConsumer(usage);
}

void hid::consumerRelease()
{
    if (usbhid::ready())
        usbhid::sendConsumer(0);
    if (blehid::connected())
        blehid::sendConsumer(0);
}
