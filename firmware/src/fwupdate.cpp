// Firmware update over the USB serial link, sent by the desktop app. No BOOT / RESET buttons needed.
//
// The flash has two program slots (partitions.csv: ota_0, ota_1). The new firmware is written into the slot that
// is not running, checked (size, MD5, image header) and only then made the one to start. If anything goes wrong
// before that, the running firmware stays as it is.
//
// Rollback: a freshly installed firmware starts "on trial". It confirms itself after running for CONFIRM_MS.
// If it crashes or the pad loses power before that, the bootloader starts the previous firmware again.
//
// Protocol (see protocol.cpp):
//   FW_BEGIN:<bytes>:<md5 hex>  -> ACK:FW_BEGIN            | ERR:FW:<reason>
//   FW_DATA:<base64>            -> ACK:FW_DATA:<bytes so far> | ERR:FW:<reason>
//   FW_END                      -> ACK:FW_END, then the pad restarts into the new firmware | ERR:FW:<reason>
//   FW_ABORT                    -> ACK:FW_ABORT
#include <Arduino.h>
#include <Update.h>
#include <esp_ota_ops.h>
#include <esp_spi_flash.h>
#include "app.h"
#include "settings.h"
#include "ui.h"

// The Arduino core would confirm every new firmware at start-up; returning true leaves that to fwupdate::tick().
extern "C" bool verifyRollbackLater() { return true; }

namespace
{
    const uint32_t CONFIRM_MS = 15000;     // a new firmware that keeps running this long is kept
    const uint32_t IDLE_ABORT_MS = 10000;  // an update that stops arriving is abandoned

    bool busy = false;
    bool confirmed = false;
    size_t total = 0, written = 0;
    int shownPct = -1;
    uint32_t lastDataMs = 0;
    uint8_t chunk[800];

    int b64Value(char c)
    {
        if (c >= 'A' && c <= 'Z') return c - 'A';
        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
        if (c >= '0' && c <= '9') return c - '0' + 52;
        if (c == '+') return 62;
        if (c == '/') return 63;
        return -1;
    }

    void showProgress()
    {
        int pct = total ? (int)((uint64_t)written * 100 / total) : 0;
        if (shownPct >= 0 && pct / 5 == shownPct / 5)
            return;                                    // redraw every 5 %: drawing pauses the serial reads
        shownPct = pct;
        char big[8];
        snprintf(big, sizeof(big), "%d%%", pct);
        ui::modal(tr(S_UPDATING), big, tr(S_UPDATE_HINT));
    }

    void fail(const char *reason)
    {
        Serial.printf("ERR:FW:%s\n", reason);
        if (busy)
            Update.abort();
        busy = false;
        ui::drawAll();
        ui::message(tr(S_UPDATE_FAILED), ui::Tone::Bad, 4000);
    }
}

bool fwupdate::active() { return busy; }

void fwupdate::begin(size_t size, const char *md5)
{
    if (busy)
        Update.abort();
    busy = false;
    const esp_partition_t *next = esp_ota_get_next_update_partition(nullptr);
    if (!next)
    {
        fail("NO_SLOT");                // old partition table with one program slot
        return;
    }
    if (size == 0 || size > next->size)
    {
        fail("TOO_BIG");
        return;
    }
    if (!Update.begin(size, U_FLASH))
    {
        fail(Update.errorString());
        return;
    }
    if (md5 && strlen(md5) == 32)
        Update.setMD5(md5);
    busy = true;
    total = size;
    written = 0;
    shownPct = -1;
    lastDataMs = millis();
    ui::activity();
    showProgress();
    Serial.println("ACK:FW_BEGIN");
}

void fwupdate::data(const char *b64)
{
    if (!busy)
    {
        Serial.println("ERR:FW:NOT_STARTED");
        return;
    }
    size_t n = 0;
    uint32_t acc = 0;
    int bits = 0;
    for (const char *c = b64; *c && *c != '=' && n < sizeof(chunk); c++)
    {
        int v = b64Value(*c);
        if (v < 0)
            continue;
        acc = (acc << 6) | (uint32_t)v;
        bits += 6;
        if (bits >= 8)
        {
            bits -= 8;
            chunk[n++] = (uint8_t)((acc >> bits) & 0xFF);
        }
    }
    if (written + n > total || Update.write(chunk, n) != n)
    {
        fail(written + n > total ? "TOO_MUCH" : Update.errorString());
        return;
    }
    written += n;
    lastDataMs = millis();
    Serial.printf("ACK:FW_DATA:%u\n", (unsigned)written);
    showProgress();
}

void fwupdate::end()
{
    if (!busy)
    {
        Serial.println("ERR:FW:NOT_STARTED");
        return;
    }
    if (written != total)
    {
        fail("SHORT");
        return;
    }
    if (!Update.end())                     // checks the MD5 and the image, then makes it the one to start
    {
        fail(Update.errorString());
        return;
    }
    busy = false;
    Serial.println("ACK:FW_END");
    Serial.flush();
    delay(300);                            // let the reply reach the PC before USB goes away
    ESP.restart();
}

void fwupdate::abort()
{
    if (busy)
    {
        Update.abort();
        busy = false;
        ui::drawAll();
    }
    Serial.println("ACK:FW_ABORT");
}

void fwupdate::tick()
{
    if (busy && millis() - lastDataMs > IDLE_ABORT_MS)
        fail("TIMEOUT");
    if (!confirmed && millis() > CONFIRM_MS)
    {
        esp_ota_mark_app_valid_cancel_rollback();     // harmless when this firmware is not on trial
        confirmed = true;
    }
}

const char *fwupdate::runningSlot()
{
    const esp_partition_t *p = esp_ota_get_running_partition();
    return p ? p->label : "?";
}

int fwupdate::bootloaderMhz()
{
    uint8_t head[4];
    if (spi_flash_read(0, head, sizeof(head)) != ESP_OK || head[0] != 0xE9)
        return 0;
    switch (head[3] & 0x0F)                // low half of byte 3: SPI flash speed
    {
    case 0x0: return 40;
    case 0x1: return 26;
    case 0x2: return 20;
    case 0xF: return 80;
    default: return 0;
    }
}
