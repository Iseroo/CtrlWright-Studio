#include "hid.h"
#include "config.h"
#include <NimBLEDevice.h>
#include <NimBLEHIDDevice.h>

namespace
{
    // Report 1: keyboard (8 bytes).  Report 2: one 16-bit consumer (media) usage.
    const uint8_t REPORT_MAP[] = {
        0x05, 0x01, 0x09, 0x06, 0xA1, 0x01, 0x85, 0x01,
        0x05, 0x07, 0x19, 0xE0, 0x29, 0xE7, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02,
        0x95, 0x01, 0x75, 0x08, 0x81, 0x01,
        0x95, 0x05, 0x75, 0x01, 0x05, 0x08, 0x19, 0x01, 0x29, 0x05, 0x91, 0x02,
        0x95, 0x01, 0x75, 0x03, 0x91, 0x01,
        0x95, 0x06, 0x75, 0x08, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x05, 0x07, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x81, 0x00,
        0xC0,
        0x05, 0x0C, 0x09, 0x01, 0xA1, 0x01, 0x85, 0x02,
        0x15, 0x00, 0x26, 0xFF, 0x03, 0x19, 0x00, 0x2A, 0xFF, 0x03, 0x75, 0x10, 0x95, 0x01, 0x81, 0x00,
        0xC0,
    };

    NimBLEHIDDevice *device = nullptr;
    NimBLECharacteristic *keysIn = nullptr;
    NimBLECharacteristic *mediaIn = nullptr;
    volatile bool isConnected = false;
    bool started = false;
    volatile bool enabled = false;

    // pairing: the BLE task waits here while the main loop asks the user
    volatile uint32_t pendingPin = 0;
    volatile bool pairingWaiting = false;
    volatile int pairingAnswer = -1;        // -1 none yet, 0 no, 1 yes

    class ServerEvents : public NimBLEServerCallbacks
    {
        void onConnect(NimBLEServer *) override { isConnected = true; }
        void onDisconnect(NimBLEServer *) override
        {
            isConnected = false;
            if (enabled)
                NimBLEDevice::startAdvertising();
        }
        // A new device wants to pair: both sides show the same number and the user confirms on the pad.
        bool onConfirmPIN(uint32_t pin) override
        {
            pendingPin = pin;
            pairingAnswer = -1;
            pairingWaiting = true;
            for (int i = 0; i < 300 && pairingAnswer < 0; i++)      // up to 30 s
                vTaskDelay(pdMS_TO_TICKS(100));
            pairingWaiting = false;
            return pairingAnswer == 1;
        }
    };
}

void blehid::begin()
{
    if (started)
        return;
    started = true;
    NimBLEDevice::init(DEVICE_NAME);
    NimBLEDevice::setSecurityAuth(true, true, true);            // bond, confirm on the pad, secure connections
    NimBLEDevice::setSecurityIOCap(BLE_HS_IO_DISPLAY_YESNO);

    NimBLEServer *server = NimBLEDevice::createServer();
    server->setCallbacks(new ServerEvents());

    device = new NimBLEHIDDevice(server);
    keysIn = device->inputReport(1);
    device->outputReport(1);                                    // keyboard LEDs (ignored)
    mediaIn = device->inputReport(2);
    device->manufacturer()->setValue("DIY");
    device->pnp(0x02, 0x303A, 0x8201, 0x0200);
    device->hidInfo(0x00, 0x01);
    device->reportMap((uint8_t *)REPORT_MAP, sizeof(REPORT_MAP));
    device->startServices();
    device->setBatteryLevel(100);

    NimBLEAdvertising *adv = NimBLEDevice::getAdvertising();
    adv->setAppearance(0x03C1);                                 // keyboard
    adv->addServiceUUID(device->hidService()->getUUID());
    adv->setScanResponse(true);
}

void blehid::setEnabled(bool on)
{
    if (on)
    {
        begin();
        enabled = true;
        NimBLEDevice::startAdvertising();
        return;
    }
    enabled = false;
    if (!started)
        return;
    NimBLEDevice::stopAdvertising();
    NimBLEServer *server = NimBLEDevice::getServer();
    if (server)
        for (uint16_t handle : server->getPeerDevices())
            server->disconnect(handle);
}

bool blehid::connected()
{
    return enabled && isConnected;
}

bool blehid::pairingPending(uint32_t &pin)
{
    pin = pendingPin;
    return pairingWaiting && pairingAnswer < 0;
}

void blehid::answerPairing(bool accept)
{
    pairingAnswer = accept ? 1 : 0;
}

void blehid::sendKeys(const hid::Report &r)
{
    if (!connected() || !keysIn)
        return;
    keysIn->setValue((const uint8_t *)&r, sizeof(r));
    keysIn->notify();
}

void blehid::sendConsumer(uint16_t usage)
{
    if (!connected() || !mediaIn)
        return;
    uint8_t v[2] = {(uint8_t)(usage & 0xFF), (uint8_t)(usage >> 8)};
    mediaIn->setValue(v, 2);
    mediaIn->notify();
}

void blehid::forgetBonds()
{
    if (!started)
        return;
    NimBLEServer *server = NimBLEDevice::getServer();
    if (server)
    {
        for (uint16_t handle : server->getPeerDevices())
            server->disconnect(handle);
    }
    NimBLEDevice::deleteAllBonds();
    if (enabled)
        NimBLEDevice::startAdvertising();
}
