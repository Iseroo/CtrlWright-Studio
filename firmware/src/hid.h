// Keyboard output over USB and Bluetooth LE.
//
// Key codes use the Arduino Keyboard convention, because that is what the PC config app stores:
//   0..127    ASCII character (US layout; capitals and symbols add Shift)
//   128..135  modifier keys (KEY_LEFT_CTRL = 128 ...)
//   136..239  HID usage + 136 (KEY_F1 = 0xC2, arrows, ...)
// Media keys are sent separately as 16-bit consumer usages.
#pragma once
#include <Arduino.h>

namespace hid
{
    enum class Output : uint8_t { Auto = 0, Usb = 1, Ble = 2 };

    // 8-byte boot keyboard report shared by both transports.
    struct Report
    {
        uint8_t mods;
        uint8_t reserved;
        uint8_t keys[6];
    };

    void begin();

    bool usbReady();            // a USB host has enumerated the pad
    bool bleConnected();        // a Bluetooth host is connected
    int bleRssi();              // signal strength of that connection in dBm, 0 when there is none
    bool usingBle();            // where key presses currently go
    bool anyOutput();

    Output mode();
    void setMode(Output m);     // saved in flash
    void forgetBonds();         // delete all Bluetooth pairings and advertise again
    void setBleEnabled(bool on);            // radio on / off (the setting itself lives in settings)
    bool pairingPending(uint32_t &pin);     // a device is waiting for the user to confirm this number
    void answerPairing(bool accept);

    void pressMods(uint8_t mask);       // bit0 Ctrl, bit1 Shift, bit2 Alt, bit3 GUI
    void releaseMods(uint8_t mask);
    void press(uint8_t key);
    void release(uint8_t key);
    void releaseAll();

    void consumerPress(uint16_t usage);
    void consumerRelease();
}

// Transport back ends (usb_hid.cpp / ble_hid.cpp). Kept apart because the USB and NimBLE headers
// both define HID helper macros.
namespace usbhid
{
    void begin();
    bool ready();
    void sendKeys(const hid::Report &r);
    void sendConsumer(uint16_t usage);
}

namespace blehid
{
    void begin();
    void setEnabled(bool on);
    bool connected();
    int rssi();                 // dBm of the first connection, 0 if not connected
    bool pairingPending(uint32_t &pin);
    void answerPairing(bool accept);
    void sendKeys(const hid::Report &r);
    void sendConsumer(uint16_t usage);
    void forgetBonds();
    // a command the app wrote to the vendor report over Bluetooth, if one is waiting
    bool takeCommand(char *out, size_t size);
}
