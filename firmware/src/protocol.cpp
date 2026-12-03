// Line-based serial protocol used by the desktop app (desktop/src/lib/protocol.ts).
// Same commands and replies as the first firmware, plus GET_INFO, SET_OUTPUT, BLE_FORGET, the firmware update
// (FW_*), the lock (LOCK, UNLOCK, PC_LOCK, SET_PIN) and SET_VOLUME. The pad also sends LOCKED:<1|2> and UNLOCKED.
#include "app.h"
#include "config.h"
#include "hid.h"
#include "settings.h"
#include "store.h"
#include "ui.h"

namespace
{
    char line[1100];                 // IMG_DATA lines carry 512 base64 characters, FW_DATA lines up to 1064
    size_t lineLen = 0;
    bool overflow = false;

    int imgSlot = -1;
    uint8_t *imgBuf = nullptr;
    size_t imgLen = 0;

    bool validSlot(int i) { return i >= 0 && i < MAX_SLOTS; }

    int b64Value(char c)
    {
        if (c >= 'A' && c <= 'Z') return c - 'A';
        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
        if (c >= '0' && c <= '9') return c - '0' + 52;
        if (c == '+') return 62;
        if (c == '/') return 63;
        return -1;
    }

    void endImageUpload()
    {
        free(imgBuf);
        imgBuf = nullptr;
        imgSlot = -1;
        imgLen = 0;
    }

    // Redraw one cell only: a full grid redraw blocks the loop long enough to lose serial data.
    void refreshIfVisible(int slot)
    {
        if (slot / SLOTS_PER_PAGE == app::currentPage)
            ui::drawCell(slot % SLOTS_PER_PAGE);
    }

    void setSlotCount(const String &rest)
    {
        int colon = rest.indexOf(':');
        int page = colon >= 0 ? rest.substring(0, colon).toInt() : app::currentPage;
        int count = colon >= 0 ? rest.substring(colon + 1).toInt() : rest.toInt();
        if (page < 0 || page >= MAX_PAGES || count < 0 || count > SLOTS_PER_PAGE)
            return;
        store::pageSlotCount[page] = count;
        if (page == app::currentPage)
        {
            if (app::selected >= count)
                app::selected = count - 1;
            if (!menu::open())
                ui::drawAll();
        }
        store::save();
        Serial.println("ACK:COUNT");
    }

    // SET_SLOT:<idx>:<HID|CDC>:<label>:<mods>:<k1,k2,...>:<event>
    void setSlot(const String &p)
    {
        int colons[5];
        int n = 0;
        for (int i = 0; i < (int)p.length() && n < 5; i++)
            if (p.charAt(i) == ':')
                colons[n++] = i;
        if (n < 5)
            return;
        int idx = p.substring(0, colons[0]).toInt();
        if (!validSlot(idx))
            return;
        String type = p.substring(colons[0] + 1, colons[1]);
        String label = p.substring(colons[1] + 1, colons[2]);
        int mods = p.substring(colons[2] + 1, colons[3]).toInt();
        String keys = p.substring(colons[3] + 1, colons[4]);
        String event = p.substring(colons[4] + 1);

        MacroSlot &s = store::slots[idx];
        s.type = type == "CDC" ? MACRO_CDC : MACRO_HID;
        strncpy(s.label, label.c_str(), MAX_LABEL_LEN - 1);
        s.label[MAX_LABEL_LEN - 1] = '\0';
        s.hidMods = (uint8_t)mods;
        strncpy(s.cdcEvent, event.c_str(), MAX_EVENT_LEN - 1);
        s.cdcEvent[MAX_EVENT_LEN - 1] = '\0';
        memset(s.hidKeys, 0, MAX_HID_KEYS);
        int ki = 0, from = 0;
        for (int i = 0; i <= (int)keys.length() && ki < MAX_HID_KEYS; i++)
        {
            if (i == (int)keys.length() || keys.charAt(i) == ',')
            {
                s.hidKeys[ki++] = (uint8_t)keys.substring(from, i).toInt();
                from = i + 1;
            }
        }
        int page = idx / SLOTS_PER_PAGE, local = idx % SLOTS_PER_PAGE;
        bool grew = local + 1 > store::pageSlotCount[page];
        if (grew)
            store::pageSlotCount[page] = local + 1;
        store::save();
        Serial.printf("ACK:%d\n", idx);
        if (grew && page == app::currentPage && !menu::open())
            ui::drawAll();
        else
            refreshIfVisible(idx);
    }

    void imageData(const char *b64)
    {
        uint32_t acc = 0;
        int bits = 0;
        for (const char *c = b64; *c && *c != '=' && imgLen < IMG_MAX_UPLOAD; c++)
        {
            int v = b64Value(*c);
            if (v < 0)
                continue;
            acc = (acc << 6) | (uint32_t)v;
            bits += 6;
            if (bits >= 8)
            {
                bits -= 8;
                imgBuf[imgLen++] = (uint8_t)((acc >> bits) & 0xFF);
            }
        }
    }

    // SEQ_STEP:<slot>:<step>:<keycode>:<mods>:<delayMs>:<keyDown>
    void seqStep(const String &rest)
    {
        int v[6];
        int from = 0;
        for (int i = 0; i < 6; i++)
        {
            int colon = rest.indexOf(':', from);
            if (colon < 0 && i < 5)
                return;
            v[i] = (colon < 0 ? rest.substring(from) : rest.substring(from, colon)).toInt();
            from = colon + 1;
        }
        int slot = v[0], step = v[1];
        if (!validSlot(slot) || step < 0 || step >= MAX_SEQ_STEPS)
            return;
        SeqStep steps[MAX_SEQ_STEPS] = {};
        uint8_t count = 0;
        store::loadSeq(slot, steps, count);
        steps[step].keycode = (uint8_t)v[2];
        steps[step].mods = (uint8_t)v[3];
        steps[step].delayMs = (uint16_t)v[4];
        steps[step].keyDown = v[5] != 0;
        if (step + 1 > count)
            count = (uint8_t)(step + 1);
        store::saveSeq(slot, steps, count);
        store::slots[slot].seqStepCount = count;
        Serial.printf("ACK:SEQ_STEP:%d:%d\n", slot, step);
    }

    void sendConfig()
    {
        for (int p = 0; p < MAX_PAGES; p++)
            Serial.printf("PAGE:%d:COUNT:%d\n", p, store::pageSlotCount[p]);
        for (int i = 0; i < MAX_SLOTS; i++)
        {
            const MacroSlot &s = store::slots[i];
            String keys;
            for (int k = 0; k < MAX_HID_KEYS; k++)
            {
                if (k)
                    keys += ",";
                keys += String(s.hidKeys[k]);
            }
            Serial.printf("SLOT:%d:%s:%s:%d:%s:%s:%d\n", i,
                          s.type == MACRO_HID ? "HID" : (s.type == MACRO_SEQ ? "SEQ" : "CDC"),
                          s.label, s.hidMods, keys.c_str(), s.cdcEvent, s.hasImage ? 1 : 0);
            if (s.type == MACRO_SEQ && s.seqStepCount > 0)
            {
                SeqStep steps[MAX_SEQ_STEPS];
                uint8_t n = 0;
                if (store::loadSeq(i, steps, n))
                {
                    Serial.printf("SEQ:%d:%d\n", i, n);
                    for (uint8_t si = 0; si < n; si++)
                        Serial.printf("STEP:%d:%d:%d:%d:%d:%d\n", i, si, steps[si].keycode, steps[si].mods,
                                      steps[si].delayMs, steps[si].keyDown ? 1 : 0);
                }
            }
            Serial.flush();
        }
        Serial.println("END_CONFIG");
    }

    void handle(const String &cmd)
    {
        if (cmd == "PING")
        {
            Serial.println("PONG");
        }
        else if (cmd == "GET_INFO")
        {
            static const char *modes[] = {"AUTO", "USB", "BLE"};
            Serial.printf("INFO:FW:%s:USB:%d:BLE:%d:OUT:%s:PROFILE:%d:OTA:1:SLOT:%s:LOCK:%d:PIN:%d\n", FW_VERSION,
                          hid::usbReady() ? 1 : 0, hid::bleConnected() ? 1 : 0, modes[(int)hid::mode()],
                          store::activeProfile, fwupdate::runningSlot(), lock::state(), lock::hasPin() ? 1 : 0);
        }
        else if (cmd.startsWith("FW_BEGIN:"))
        {
            // FW_BEGIN:<bytes>:<md5 hex>   (see fwupdate.cpp)
            String rest = cmd.substring(9);
            int colon = rest.indexOf(':');
            size_t size = (size_t)strtoul(rest.c_str(), nullptr, 10);
            endImageUpload();
            fwupdate::begin(size, colon > 0 ? rest.c_str() + colon + 1 : nullptr);
        }
        else if (cmd.startsWith("FW_DATA:"))
        {
            fwupdate::data(cmd.c_str() + 8);
        }
        else if (cmd == "FW_END")
        {
            fwupdate::end();
        }
        else if (cmd == "FW_ABORT")
        {
            fwupdate::abort();
        }
        else if (cmd == "LOCK")
        {
            Serial.println(lock::lockNow() ? "ACK:LOCK" : "ERR:NO_PIN");
        }
        else if (cmd == "UNLOCK")
        {
            lock::unlock();
            Serial.println("ACK:UNLOCK");
        }
        else if (cmd.startsWith("PC_LOCK:"))
        {
            lock::setPc(cmd.substring(8) == "1");
            Serial.println("ACK:PC_LOCK");
        }
        else if (cmd.startsWith("SET_PIN:"))
        {
            // SET_PIN:<4..8 digits 1..9>, or SET_PIN: to remove the PIN
            Serial.println(lock::setPin(cmd.c_str() + 8) ? "ACK:PIN" : "ERR:PIN_FORMAT");
        }
        else if (cmd.startsWith("SET_VOLUME:"))
        {
            // SET_VOLUME:<0..100>:<1 if muted>
            String rest = cmd.substring(11);
            int colon = rest.indexOf(':');
            volume::fromPc(rest.toInt(), colon >= 0 && rest.substring(colon + 1) == "1");
            Serial.println("ACK:VOLUME");
        }
        else if (cmd.startsWith("SET_OUTPUT:"))
        {
            String m = cmd.substring(11);
            hid::setMode(m == "USB" ? hid::Output::Usb : (m == "BLE" ? hid::Output::Ble : hid::Output::Auto));
            Serial.println("ACK:OUTPUT");
        }
        else if (cmd.startsWith("SET_TIME:"))
        {
            // SET_TIME:<hour>:<minute>:<second>  (local time, sent by the PC app when it connects)
            // SET_TIME:<seconds since 1970, local time>   (also accepts <hour>:<minute>)
            const char *arg = cmd.c_str() + 9;
            int h = 0, m = 0;
            if (strchr(arg, ':'))
            {
                if (sscanf(arg, "%d:%d", &h, &m) == 2)
                    wallclock::setTime(h, m);
            }
            else
            {
                wallclock::setEpoch((uint32_t)strtoul(arg, nullptr, 10));
            }
            Serial.println("ACK:TIME");
        }
        else if (cmd.startsWith("SET_MEDIA:"))
        {
            // what is playing on the PC, for the top bar ("" = nothing). Repeated by the app as a keep-alive.
            nowplaying::set(cmd.c_str() + 10);
            Serial.println("ACK:MEDIA");
        }
        else if (cmd == "GET_PROFILES")
        {
            for (int i = 0; i < PROFILE_COUNT; i++)
                Serial.printf("PROF:%d:%d:%s\n", i, i == store::activeProfile ? 1 : 0, store::profileName(i));
            Serial.println("END_PROFILES");
        }
        else if (cmd.startsWith("SET_PROFILE_NAME:"))
        {
            String rest = cmd.substring(17);
            int colon = rest.indexOf(':');
            int idx = colon > 0 ? rest.substring(0, colon).toInt() : -1;
            if (idx < 0 || idx >= PROFILE_COUNT)
                return;
            store::setProfileName(idx, rest.substring(colon + 1).c_str());
            Serial.printf("ACK:PROFILE_NAME:%d\n", idx);
        }
        else if (cmd.startsWith("SET_PROFILE:"))
        {
            int idx = cmd.substring(12).toInt();
            if (idx < 0 || idx >= PROFILE_COUNT)
                return;
            endImageUpload();
            store::switchProfile(idx);
            Serial.printf("ACK:PROFILE:%d\n", idx);
            app::profileSwitched();
        }
        else if (cmd.startsWith("GET_IMG:"))
        {
            // send a stored picture back: IMG:<slot>:<bytes>, IMGD:<base64> lines, END_IMG:<slot>
            int idx = cmd.substring(8).toInt();
            if (!validSlot(idx))
                return;
            uint8_t *buf = store::slots[idx].hasImage ? (uint8_t *)malloc(IMG_BYTES) : nullptr;
            if (!buf || !store::readImage(idx, buf, IMG_BYTES))
            {
                free(buf);
                Serial.printf("NO_IMG:%d\n", idx);
                return;
            }
            static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            Serial.printf("IMG:%d:%d\n", idx, IMG_BYTES);
            char out[4 * 60 + 1];
            for (size_t pos = 0; pos < IMG_BYTES; pos += 180)
            {
                size_t n = min((size_t)180, (size_t)IMG_BYTES - pos), o = 0;
                for (size_t i = 0; i < n; i += 3)
                {
                    uint32_t v = (uint32_t)buf[pos + i] << 16;
                    if (i + 1 < n) v |= (uint32_t)buf[pos + i + 1] << 8;
                    if (i + 2 < n) v |= buf[pos + i + 2];
                    out[o++] = B64[(v >> 18) & 63];
                    out[o++] = B64[(v >> 12) & 63];
                    out[o++] = i + 1 < n ? B64[(v >> 6) & 63] : '=';
                    out[o++] = i + 2 < n ? B64[v & 63] : '=';
                }
                out[o] = '\0';
                Serial.print("IMGD:");
                Serial.println(out);
            }
            free(buf);
            Serial.flush();
            Serial.printf("END_IMG:%d\n", idx);
        }
        else if (cmd == "BLE_FORGET")
        {
            hid::forgetBonds();
            Serial.println("ACK:BLE_FORGET");
        }
        else if (cmd.startsWith("SET_PAGE_COUNT:"))
        {
            Serial.println("ACK:PAGE_COUNT");
        }
        else if (cmd.startsWith("SET_SLOT_COUNT:"))
        {
            setSlotCount(cmd.substring(15));
        }
        else if (cmd.startsWith("SET_SLOT:"))
        {
            setSlot(cmd.substring(9));
        }
        else if (cmd.startsWith("IMG_BEGIN:"))
        {
            int idx = cmd.substring(10).toInt();
            if (!validSlot(idx))
                return;
            endImageUpload();
            imgBuf = (uint8_t *)malloc(IMG_MAX_UPLOAD);
            if (!imgBuf)
            {
                Serial.println("ERR:IMG_OOM");
                return;
            }
            imgSlot = idx;
            Serial.printf("ACK:IMG_BEGIN:%d\n", idx);
        }
        else if (cmd.startsWith("IMG_DATA:"))
        {
            if (imgSlot >= 0 && imgBuf)
            {
                imageData(cmd.c_str() + 9);
                Serial.printf("ACK:IMG_DATA:%d\n", (int)imgLen);     // lets the sender pace itself
            }
            else
            {
                Serial.println("ERR:IMG_NOT_STARTED");
            }
        }
        else if (cmd.startsWith("IMG_END:"))
        {
            if (imgSlot < 0 || !imgBuf)
                return;
            int idx = cmd.substring(8).toInt();
            if (idx == imgSlot)
            {
                if (imgLen >= IMG_BYTES && store::writeImage(idx, imgBuf, IMG_BYTES))
                {
                    store::slots[idx].hasImage = true;
                    store::save();
                    Serial.printf("ACK:IMG:%d:%d\n", idx, (int)imgLen);
                }
                else if (imgLen < IMG_BYTES)
                {
                    Serial.printf("ERR:IMG_SHORT:%d:%d\n", (int)imgLen, IMG_BYTES);
                }
                else
                {
                    Serial.println("ERR:IMG_WRITE");
                }
                refreshIfVisible(idx);
            }
            endImageUpload();
        }
        else if (cmd.startsWith("IMG_TEST:"))
        {
            // Self-test: the pad makes its own picture (colour bars), stores it and shows it.
            // If this appears, storage and display are fine and any problem is in the upload.
            int idx = cmd.substring(9).toInt();
            if (!validSlot(idx))
                return;
            uint8_t *buf = (uint8_t *)malloc(IMG_BYTES);
            if (!buf)
            {
                Serial.println("ERR:IMG_OOM");
                return;
            }
            static const uint16_t bars[] = {0xF800, 0xFFE0, 0x07E0, 0x07FF, 0x001F, 0xF81F, 0xFFFF, 0x8410};
            for (int y = 0; y < IMG_H; y++)
            {
                for (int x = 0; x < IMG_W; x++)
                {
                    uint16_t c = bars[(x * 8) / IMG_W];
                    if (y < 2 || y >= IMG_H - 2 || x < 2 || x >= IMG_W - 2)
                        c = 0xFFFF;
                    buf[(y * IMG_W + x) * 2] = (uint8_t)(c >> 8);
                    buf[(y * IMG_W + x) * 2 + 1] = (uint8_t)(c & 0xFF);
                }
            }
            bool ok = store::writeImage(idx, buf, IMG_BYTES);
            free(buf);
            if (!ok)
            {
                Serial.println("ERR:IMG_WRITE");
                return;
            }
            store::slots[idx].hasImage = true;
            store::save();
            Serial.printf("ACK:IMG_TEST:%d\n", idx);
            refreshIfVisible(idx);
        }
        else if (cmd.startsWith("CLR_IMG:"))
        {
            int idx = cmd.substring(8).toInt();
            if (!validSlot(idx))
                return;
            store::removeImage(idx);
            store::slots[idx].hasImage = false;
            store::save();
            refreshIfVisible(idx);
            Serial.printf("ACK:CLR_IMG:%d\n", idx);
        }
        else if (cmd.startsWith("SET_SEQ:"))
        {
            String rest = cmd.substring(8);
            int colon = rest.indexOf(':');
            if (colon < 0)
                return;
            int idx = rest.substring(0, colon).toInt();
            int count = rest.substring(colon + 1).toInt();
            if (!validSlot(idx) || count < 0 || count > MAX_SEQ_STEPS)
                return;
            store::removeSeq(idx);                     // SEQ_STEP lines rebuild it from scratch
            store::slots[idx].seqStepCount = (uint8_t)count;
            if (count == 0)
                store::slots[idx].type = MACRO_HID;
            store::save();
            Serial.printf("ACK:SET_SEQ:%d:%d\n", idx, count);
        }
        else if (cmd.startsWith("SEQ_STEP:"))
        {
            seqStep(cmd.substring(9));
        }
        else if (cmd.startsWith("SEQ_END:"))
        {
            int idx = cmd.substring(8).toInt();
            if (!validSlot(idx))
                return;
            store::slots[idx].type = MACRO_SEQ;
            store::save();
            refreshIfVisible(idx);
            Serial.printf("ACK:SEQ_END:%d\n", idx);
        }
        else if (cmd == "GET_CONFIG")
        {
            sendConfig();
        }
        else if (cmd.startsWith("SET_PAGE:"))
        {
            int page = cmd.substring(9).toInt();
            if (page >= 0 && page < MAX_PAGES && store::pageSlotCount[page] > 0)
            {
                app::switchPage(page);
                Serial.printf("ACK:PAGE:%d\n", page);
            }
        }
    }
}

void protocol::poll()
{
    // Over Bluetooth the app may only report the PC's volume and lock state, nothing that changes the pad.
    char ble[40];
    if (blehid::takeCommand(ble, sizeof(ble)))
    {
        if (strncmp(ble, "PC_LOCK:", 8) == 0)
            lock::setPc(ble[8] == '1');
        else if (strncmp(ble, "SET_VOLUME:", 11) == 0)
        {
            const char *colon = strchr(ble + 11, ':');
            volume::fromPc(atoi(ble + 11), colon && colon[1] == '1');
        }
    }
    while (Serial.available())
    {
        char c = (char)Serial.read();
        if (c == '\n' || c == '\r')
        {
            if (lineLen > 0 && !overflow)
            {
                line[lineLen] = '\0';
                handle(String(line));
            }
            lineLen = 0;
            overflow = false;
        }
        else if (lineLen < sizeof(line) - 1)
        {
            line[lineLen++] = c;
        }
        else
        {
            overflow = true;                           // too long: drop the whole line
        }
    }
}
