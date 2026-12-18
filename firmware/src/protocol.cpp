// Line-based serial protocol used by the desktop app (desktop/src/lib/protocol.ts).
// Same commands and replies as the first firmware, plus GET_INFO, SET_OUTPUT, BLE_FORGET, the firmware update
// (FW_*), the lock (LOCK, UNLOCK, PC_LOCK, SET_PIN) and SET_VOLUME. The pad also sends LOCKED:<1|2> and UNLOCKED.
// Firmware 2.9: actions per variant (SET_ACT, SET_KEY, variants on the sequence commands), texts (SET_TEXT), web requests
// (SET_WEB), toggle keys (SET_LABEL2, SET_TOGGLE, second pictures), PC_SLEEP and Wi-Fi (WIFI_SET, WIFI_ENABLE,
// GET_WIFI). The pad sends TYPE:<base64> (text for the app to type), TOGGLE:<slot>:<0|1> and WEB:<slot>:<status>.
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
    bool imgSecond = false;
    uint8_t *imgBuf = nullptr;
    size_t imgLen = 0;
    uint32_t lastFromApp = 0;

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

    // decodes base64 into `out` (0-terminated); returns the byte count
    size_t decodeB64(const char *b64, char *out, size_t size)
    {
        uint32_t acc = 0;
        int bits = 0;
        size_t n = 0;
        for (const char *c = b64; *c && *c != '=' && n + 1 < size; c++)
        {
            int v = b64Value(*c);
            if (v < 0)
                continue;
            acc = (acc << 6) | (uint32_t)v;
            bits += 6;
            if (bits >= 8)
            {
                bits -= 8;
                out[n++] = (char)((acc >> bits) & 0xFF);
            }
        }
        out[n] = '\0';
        return n;
    }

    void printB64(const char *data, size_t len)
    {
        static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        char out[5] = {0};
        for (size_t i = 0; i < len; i += 3)
        {
            uint32_t v = (uint32_t)(uint8_t)data[i] << 16;
            if (i + 1 < len) v |= (uint32_t)(uint8_t)data[i + 1] << 8;
            if (i + 2 < len) v |= (uint8_t)data[i + 2];
            out[0] = B64[(v >> 18) & 63];
            out[1] = B64[(v >> 12) & 63];
            out[2] = i + 1 < len ? B64[(v >> 6) & 63] : '=';
            out[3] = i + 2 < len ? B64[v & 63] : '=';
            Serial.print(out);
        }
    }

    // Split "a:b:c" into at most `max` parts; the last part keeps any further ':'. Returns the count.
    int splitFields(const String &p, String *parts, int max)
    {
        int n = 0, from = 0;
        while (n < max - 1)
        {
            int colon = p.indexOf(':', from);
            if (colon < 0)
                break;
            parts[n++] = p.substring(from, colon);
            from = colon + 1;
        }
        parts[n++] = p.substring(from);
        return n;
    }

    MacroType typeFromName(const String &t)
    {
        if (t == "CDC") return MACRO_CDC;
        if (t == "SEQ") return MACRO_SEQ;
        if (t == "TXT") return MACRO_TEXT;
        if (t == "WEB") return MACRO_WEB;
        return MACRO_HID;
    }

    const char *typeName(MacroType t)
    {
        switch (t)
        {
        case MACRO_CDC: return "CDC";
        case MACRO_SEQ: return "SEQ";
        case MACRO_TEXT: return "TXT";
        case MACRO_WEB: return "WEB";
        default: return "HID";
        }
    }

    void parseKeys(const String &keys, uint8_t *out)
    {
        memset(out, 0, MAX_HID_KEYS);
        int ki = 0, from = 0;
        for (int i = 0; i <= (int)keys.length() && ki < MAX_HID_KEYS; i++)
        {
            if (i == (int)keys.length() || keys.charAt(i) == ',')
            {
                out[ki++] = (uint8_t)keys.substring(from, i).toInt();
                from = i + 1;
            }
        }
    }

    // Sets the action's kind and keys. A SEQ becomes one at SEQ_END; text and web requests at SET_TEXT / SET_WEB.
    void setAction(KeyAction &a, const String &type, int mods, const String &keys, const String &event)
    {
        MacroType t = typeFromName(type);
        a.type = t == MACRO_SEQ ? a.type : t;
        a.hidMods = (uint8_t)mods;
        strncpy(a.cdcEvent, event.c_str(), MAX_EVENT_LEN - 1);
        a.cdcEvent[MAX_EVENT_LEN - 1] = '\0';
        parseKeys(keys, a.hidKeys);
    }

    void endImageUpload()
    {
        free(imgBuf);
        imgBuf = nullptr;
        imgSlot = -1;
        imgSecond = false;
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

    // SET_SLOT:<idx>:<HID|CDC|SEQ|TXT|WEB>:<label>:<mods>:<k1,k2,...>:<event>   (the name and the press action)
    void setSlot(const String &p)
    {
        String f[6];
        if (splitFields(p, f, 6) < 6)
            return;
        int idx = f[0].toInt();
        if (!validSlot(idx))
            return;
        MacroSlot &s = store::slots[idx];
        strncpy(s.label, f[2].c_str(), MAX_LABEL_LEN - 1);
        s.label[MAX_LABEL_LEN - 1] = '\0';
        setAction(s.act[V_TAP], f[1], f[3].toInt(), f[4], f[5]);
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

    // SET_ACT:<idx>:<variant 1..3>:<type>:<mods>:<keys>:<event>   (double press, hold, toggle's second state)
    void setAct(const String &p)
    {
        String f[6];
        if (splitFields(p, f, 6) < 6)
            return;
        int idx = f[0].toInt(), v = f[1].toInt();
        if (!validSlot(idx) || v < V_TAP || v >= VARIANTS)
            return;
        setAction(store::slots[idx].act[v], f[2], f[3].toInt(), f[4], f[5]);
        store::save();
        Serial.printf("ACK:ACT:%d:%d\n", idx, v);
    }

    // SET_KEY:<idx>:<flags>:<altMask>   (toggle flag, and which actions the key has; unused ones are cleared)
    void setKey(const String &p)
    {
        String f[3];
        if (splitFields(p, f, 3) < 3)
            return;
        int idx = f[0].toInt();
        if (!validSlot(idx))
            return;
        MacroSlot &s = store::slots[idx];
        s.flags = (uint8_t)f[1].toInt();
        uint8_t mask = (uint8_t)(f[2].toInt() | 1);
        for (int v = 1; v < VARIANTS; v++)
        {
            if (!(mask & (1 << v)) && (s.altMask & (1 << v)))
            {
                store::removeAction(idx, v);
                memset(&s.act[v], 0, sizeof(KeyAction));
            }
        }
        s.altMask = mask;
        if (!(s.flags & SLOT_TOGGLE))
        {
            s.label2[0] = '\0';
            if (s.hasImage2)
                store::removeImage(idx, true);
            s.hasImage2 = false;
            store::setToggle(idx, false);
        }
        store::save();
        refreshIfVisible(idx);
        Serial.printf("ACK:KEY:%d\n", idx);
    }

    // SET_TEXT:<idx>:<variant>:<base64 UTF-8>  /  SET_WEB:<idx>:<variant>:<base64 request>
    void setBlob(const String &p, store::Blob kind)
    {
        String f[3];
        if (splitFields(p, f, 3) < 3)
            return;
        int idx = f[0].toInt(), v = f[1].toInt();
        if (!validSlot(idx) || v < 0 || v >= VARIANTS)
            return;
        size_t max = kind == store::BLOB_WEB ? MAX_WEB_LEN : MAX_TEXT_LEN;
        char *buf = (char *)malloc(max + 1);
        if (!buf)
        {
            Serial.println("ERR:OOM");
            return;
        }
        size_t n = decodeB64(f[2].c_str(), buf, max + 1);
        store::removeAction(idx, v);
        store::saveBlob(kind, idx, v, buf, n);
        free(buf);
        KeyAction &a = store::slots[idx].act[v];
        a.type = kind == store::BLOB_WEB ? MACRO_WEB : MACRO_TEXT;
        a.seqStepCount = 0;
        store::save();
        refreshIfVisible(idx);
        Serial.printf("ACK:%s:%d:%d\n", kind == store::BLOB_WEB ? "WEB" : "TEXT", idx, v);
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

    // SEQ_STEP:<slot>:<step>:<code>:<mods>:<delayMs>:<action 0 up, 1 down, 2 character>[:<variant>]
    void seqStep(const String &rest)
    {
        String f[7];
        int n = splitFields(rest, f, 7);
        if (n < 6)
            return;
        int slot = f[0].toInt(), step = f[1].toInt(), v = n > 6 ? f[6].toInt() : 0;
        if (!validSlot(slot) || step < 0 || step >= MAX_SEQ_STEPS || v < 0 || v >= VARIANTS)
            return;
        SeqStep steps[MAX_SEQ_STEPS] = {};
        uint8_t count = 0;
        store::loadSeq(slot, v, steps, count);
        steps[step].code = (uint32_t)strtoul(f[2].c_str(), nullptr, 10);
        steps[step].mods = (uint8_t)f[3].toInt();
        steps[step].delayMs = (uint16_t)f[4].toInt();
        steps[step].action = (uint8_t)constrain(f[5].toInt(), 0, 2);
        if (step + 1 > count)
            count = (uint8_t)(step + 1);
        store::saveSeq(slot, v, steps, count);
        store::slots[slot].act[v].seqStepCount = count;
        Serial.printf("ACK:SEQ_STEP:%d:%d\n", slot, step);
    }

    void sendBlob(store::Blob kind, int slot, int v)
    {
        size_t max = kind == store::BLOB_WEB ? MAX_WEB_LEN : MAX_TEXT_LEN;
        char *buf = (char *)malloc(max + 1);
        if (!buf)
            return;
        size_t n = store::loadBlob(kind, slot, v, buf, max + 1);
        Serial.printf("%s:%d:%d:", kind == store::BLOB_WEB ? "WEB" : "TEXT", slot, v);
        printB64(buf, n);
        Serial.println();
        free(buf);
    }

    // everything one action needs besides its SLOT / ACT line: steps, text or request
    void sendActionData(int i, int v)
    {
        const KeyAction &a = store::slots[i].act[v];
        if (a.type == MACRO_SEQ && a.seqStepCount > 0)
        {
            SeqStep steps[MAX_SEQ_STEPS];
            uint8_t n = 0;
            if (store::loadSeq(i, v, steps, n))
            {
                Serial.printf("SEQ:%d:%d\n", i, n);
                for (uint8_t si = 0; si < n; si++)
                {
                    if (v == 0)
                        Serial.printf("STEP:%d:%d:%lu:%d:%d:%d\n", i, si, (unsigned long)steps[si].code, steps[si].mods,
                                      steps[si].delayMs, steps[si].action);
                    else
                        Serial.printf("STEP:%d:%d:%lu:%d:%d:%d:%d\n", i, si, (unsigned long)steps[si].code, steps[si].mods,
                                      steps[si].delayMs, steps[si].action, v);
                }
            }
        }
        else if (a.type == MACRO_TEXT)
            sendBlob(store::BLOB_TEXT, i, v);
        else if (a.type == MACRO_WEB)
            sendBlob(store::BLOB_WEB, i, v);
    }

    String keysText(const KeyAction &a)
    {
        String keys;
        for (int k = 0; k < MAX_HID_KEYS; k++)
        {
            if (k)
                keys += ",";
            keys += String(a.hidKeys[k]);
        }
        return keys;
    }

    void sendConfig()
    {
        for (int p = 0; p < MAX_PAGES; p++)
            Serial.printf("PAGE:%d:COUNT:%d\n", p, store::pageSlotCount[p]);
        for (int i = 0; i < MAX_SLOTS; i++)
        {
            const MacroSlot &s = store::slots[i];
            const KeyAction &a = s.act[V_TAP];
            Serial.printf("SLOT:%d:%s:%s:%d:%s:%s:%d\n", i, typeName(a.type), s.label, a.hidMods, keysText(a).c_str(),
                          a.cdcEvent, s.hasImage ? 1 : 0);
            sendActionData(i, V_TAP);
            if (s.flags || s.altMask > 1)
            {
                // KEY:<i>:<flags>:<altMask>:<toggle on>:<has second picture>:<second name>
                Serial.printf("KEY:%d:%d:%d:%d:%d:%s\n", i, s.flags, s.altMask, store::toggleOn(i) ? 1 : 0,
                              s.hasImage2 ? 1 : 0, s.label2);
                for (int v = 1; v < VARIANTS; v++)
                {
                    if (!(s.altMask & (1 << v)))
                        continue;
                    const KeyAction &b = s.act[v];
                    Serial.printf("ACT:%d:%d:%s:%d:%s:%s\n", i, v, typeName(b.type), b.hidMods, keysText(b).c_str(), b.cdcEvent);
                    sendActionData(i, v);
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
            Serial.printf("INFO:FW:%s:USB:%d:BLE:%d:OUT:%s:PROFILE:%d:OTA:1:SLOT:%s:LOCK:%d:PIN:%d:KEYS:2:WIFI:%d:MAXSTEPS:%d:BOOTMHZ:%d\n",
                          FW_VERSION, hid::usbReady() ? 1 : 0, hid::bleConnected() ? 1 : 0, modes[(int)hid::mode()],
                          store::activeProfile, fwupdate::runningSlot(), lock::state(), lock::hasPin() ? 1 : 0,
                          wifi::connected() ? 2 : (settings::wifiEnabled ? 1 : 0), MAX_SEQ_STEPS, fwupdate::bootloaderMhz());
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
        else if (cmd.startsWith("SET_ACT:"))
        {
            setAct(cmd.substring(8));
        }
        else if (cmd.startsWith("SET_KEY:"))
        {
            setKey(cmd.substring(8));
        }
        else if (cmd.startsWith("SET_TEXT:"))
        {
            setBlob(cmd.substring(9), store::BLOB_TEXT);
        }
        else if (cmd.startsWith("SET_WEB:"))
        {
            setBlob(cmd.substring(8), store::BLOB_WEB);
        }
        else if (cmd.startsWith("SET_LABEL2:"))
        {
            // SET_LABEL2:<idx>:<name in the second state>
            String rest = cmd.substring(11);
            int colon = rest.indexOf(':');
            int idx = colon > 0 ? rest.substring(0, colon).toInt() : -1;
            if (!validSlot(idx))
                return;
            MacroSlot &s = store::slots[idx];
            strncpy(s.label2, rest.substring(colon + 1).c_str(), MAX_LABEL_LEN - 1);
            s.label2[MAX_LABEL_LEN - 1] = '\0';
            store::save();
            refreshIfVisible(idx);
            Serial.printf("ACK:LABEL2:%d\n", idx);
        }
        else if (cmd.startsWith("SET_TOGGLE:"))
        {
            // SET_TOGGLE:<idx>:<0|1>  (the app knows better, for example the real mute state)
            String rest = cmd.substring(11);
            int colon = rest.indexOf(':');
            int idx = colon > 0 ? rest.substring(0, colon).toInt() : -1;
            if (!validSlot(idx))
                return;
            store::setToggle(idx, rest.substring(colon + 1) == "1");
            refreshIfVisible(idx);
            Serial.printf("ACK:TOGGLE:%d\n", idx);
        }
        else if (cmd.startsWith("PC_SLEEP:"))
        {
            // the PC went to sleep / its screen turned off (1) or woke (0)
            if (cmd.substring(9) == "1")
                ui::sleep();
            else
                ui::wake();
            Serial.println("ACK:PC_SLEEP");
        }
        else if (cmd.startsWith("WIFI_SET:"))
        {
            // WIFI_SET:<base64 network name>:<base64 password>   (empty name forgets the network)
            String rest = cmd.substring(9);
            int colon = rest.indexOf(':');
            char ssid[40], pass[72];
            decodeB64(colon >= 0 ? rest.substring(0, colon).c_str() : rest.c_str(), ssid, 33);
            decodeB64(colon >= 0 ? rest.substring(colon + 1).c_str() : "", pass, 65);
            wifi::setNetwork(ssid, pass);
            Serial.println("ACK:WIFI_SET");
        }
        else if (cmd.startsWith("WIFI_ENABLE:"))
        {
            wifi::setEnabled(cmd.substring(12) == "1");
            Serial.println("ACK:WIFI_ENABLE");
        }
        else if (cmd == "GET_WIFI")
        {
            // WIFI:<on>:<connected>:<base64 network name>:<ip>:<rssi>
            Serial.printf("WIFI:%d:%d:", settings::wifiEnabled, wifi::connected() ? 1 : 0);
            printB64(wifi::ssid(), strlen(wifi::ssid()));
            Serial.printf(":%s:%d\n", wifi::ip().c_str(), wifi::rssi());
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
            // GET_IMG:<idx>[:B]  (B = the second state's picture)
            int idx = cmd.substring(8).toInt();
            bool second = cmd.endsWith(":B");
            if (!validSlot(idx))
                return;
            bool has = second ? store::slots[idx].hasImage2 : store::slots[idx].hasImage;
            uint8_t *buf = has ? (uint8_t *)malloc(IMG_BYTES) : nullptr;
            if (!buf || !store::readImage(idx, buf, IMG_BYTES, second))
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
            int idx = cmd.substring(10).toInt();          // IMG_BEGIN:<idx>[:B]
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
            imgSecond = cmd.endsWith(":B");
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
                if (imgLen >= IMG_BYTES && store::writeImage(idx, imgBuf, IMG_BYTES, imgSecond))
                {
                    if (imgSecond)
                        store::slots[idx].hasImage2 = true;
                    else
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
            int idx = cmd.substring(8).toInt();           // CLR_IMG:<idx>[:B]
            bool second = cmd.endsWith(":B");
            if (!validSlot(idx))
                return;
            store::removeImage(idx, second);
            if (second)
                store::slots[idx].hasImage2 = false;
            else
                store::slots[idx].hasImage = false;
            store::save();
            refreshIfVisible(idx);
            Serial.printf("ACK:CLR_IMG:%d\n", idx);
        }
        else if (cmd.startsWith("SET_SEQ:"))
        {
            // SET_SEQ:<idx>:<count>[:<variant>]
            String f[3];
            int n = splitFields(cmd.substring(8), f, 3);
            if (n < 2)
                return;
            int idx = f[0].toInt(), count = f[1].toInt(), v = n > 2 ? f[2].toInt() : 0;
            if (!validSlot(idx) || count < 0 || count > MAX_SEQ_STEPS || v < 0 || v >= VARIANTS)
                return;
            store::removeAction(idx, v);               // SEQ_STEP lines rebuild it from scratch
            KeyAction &a = store::slots[idx].act[v];
            a.seqStepCount = (uint8_t)count;
            if (count == 0 && a.type != MACRO_CDC)
                a.type = MACRO_HID;
            store::save();
            Serial.printf("ACK:SET_SEQ:%d:%d\n", idx, count);
        }
        else if (cmd.startsWith("SEQ_STEP:"))
        {
            seqStep(cmd.substring(9));
        }
        else if (cmd.startsWith("SEQ_END:"))
        {
            String f[2];                               // SEQ_END:<idx>[:<variant>]
            int n = splitFields(cmd.substring(8), f, 2);
            int idx = f[0].toInt(), v = n > 1 ? f[1].toInt() : 0;
            if (!validSlot(idx) || v < 0 || v >= VARIANTS)
                return;
            store::slots[idx].act[v].type = MACRO_SEQ;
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
    // Over Bluetooth the app may only report the PC's state (volume, lock, sleep) and pick the profile and page
    // (automatic switching), nothing that changes what the keys do.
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
        else if (strncmp(ble, "PC_SLEEP:", 9) == 0)
        {
            if (ble[9] == '1')
                ui::sleep();
            else
                ui::wake();
        }
        else if (strncmp(ble, "SET_PROFILE:", 12) == 0 && !lock::locked())
        {
            int idx = atoi(ble + 12);
            if (idx >= 0 && idx < PROFILE_COUNT && idx != store::activeProfile)
            {
                store::switchProfile(idx);
                app::profileSwitched();
            }
        }
        else if (strncmp(ble, "SET_PAGE:", 9) == 0 && !lock::locked())
            app::switchPage(atoi(ble + 9));
    }
    while (Serial.available())
    {
        char c = (char)Serial.read();
        if (c == '\n' || c == '\r')
        {
            if (lineLen > 0 && !overflow)
            {
                line[lineLen] = '\0';
                lastFromApp = millis();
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

bool protocol::appListening()
{
    return lastFromApp && millis() - lastFromApp < 25000;
}
