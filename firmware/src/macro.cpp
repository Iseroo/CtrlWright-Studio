#include "app.h"
#include "config.h"
#include "hid.h"
#include "settings.h"
#include "store.h"
#include "ui.h"

namespace
{
    // Key codes 0xF0..0xF5 are media keys (same convention as the PC app).
    bool isConsumer(uint8_t code) { return code >= 0xF0; }

    uint16_t consumerUsage(uint8_t code)
    {
        switch (code)
        {
        case 0xF0: return 0x00CD;   // play / pause
        case 0xF1: return 0x00E9;   // volume up
        case 0xF2: return 0x00EA;   // volume down
        case 0xF3: return 0x00E2;   // mute
        case 0xF4: return 0x00B5;   // next track
        case 0xF5: return 0x00B6;   // previous track
        default: return 0;
        }
    }

    void runHid(const KeyAction &s)
    {
        bool any = false, allConsumer = true;
        for (uint8_t k : s.hidKeys)
        {
            if (!k)
                continue;
            any = true;
            if (!isConsumer(k))
                allConsumer = false;
        }
        if (any && allConsumer)
        {
            for (uint8_t k : s.hidKeys)
            {
                uint16_t usage = k ? consumerUsage(k) : 0;
                if (!usage)
                    continue;
                hid::consumerPress(usage);
                delay(TAP_HOLD_MS);
                hid::consumerRelease();
                delay(10);
                volume::changedByPad(usage);
            }
            return;
        }
        hid::pressMods(s.hidMods);
        delay(10);
        for (uint8_t k : s.hidKeys)
            if (k && !isConsumer(k))
                hid::press(k);
        delay(TAP_HOLD_MS);
        hid::releaseAll();
    }

    void runSeq(int globalIdx, int variant)
    {
        SeqStep steps[MAX_SEQ_STEPS];
        uint8_t count = 0;
        if (!store::loadSeq(globalIdx, variant, steps, count))
            return;
        hid::releaseAll();
        hid::consumerRelease();
        for (uint8_t i = 0; i < count; i++)
        {
            const SeqStep &st = steps[i];
            delay(st.delayMs < 8 ? 8 : st.delayMs);      // Bluetooth needs a few ms between reports
            if (st.action == STEP_CHAR)
            {
                macro::typeChar(st.code);
                continue;
            }
            uint8_t code = (uint8_t)st.code;
            bool consumer = isConsumer(code);
            if (st.action == STEP_DOWN)
            {
                if (consumer)
                {
                    hid::consumerPress(consumerUsage(code));
                }
                else
                {
                    if (st.mods)
                        hid::pressMods(st.mods);
                    if (code)
                        hid::press(code);
                }
            }
            else if (consumer)
            {
                hid::consumerRelease();
            }
            else
            {
                if (code)
                    hid::release(code);
                if (st.mods)
                    hid::releaseMods(st.mods);
            }
        }
        delay(8);
        hid::releaseAll();
        hid::consumerRelease();
    }

    // ---------------------------------------------------------------- typing text
    const uint8_t K_ENTER = 0x28 + 136, K_TAB = 0x2B + 136, K_NUM_PLUS = 0x57 + 136;
    const uint8_t MOD_CTRL = 0x01, MOD_SHIFT = 0x02, MOD_ALT = 0x04;

    void tap(uint8_t key)
    {
        hid::press(key);
        delay(8);
        hid::release(key);
        delay(8);
    }

    uint8_t numpadDigit(int d) { return (uint8_t)((d == 0 ? 0x62 : 0x59 + d - 1) + 136); }

    void hexDigits(uint32_t value, int minDigits, bool numpad)
    {
        char buf[9];
        snprintf(buf, sizeof(buf), "%0*lx", minDigits, (unsigned long)value);
        for (char *c = buf; *c; c++)
        {
            if (numpad && *c >= '0' && *c <= '9')
                tap(numpadDigit(*c - '0'));
            else
                tap((uint8_t)*c);
        }
    }

    // A character the keyboard cannot send directly, typed with the operating system's own Unicode input.
    void unicodeInput(uint32_t cp)
    {
        switch (settings::unicodeMode)
        {
        case settings::UNI_WINDOWS:
            // Alt + numpad "+" + hex code. Needs EnableHexNumpad = "1" (REG_SZ) under
            // HKEY_CURRENT_USER\Control Panel\Input Method and a new sign-in; works in most, not all, programs.
            if (cp > 0xFFFF)
            {
                unicodeInput(0xD800 + ((cp - 0x10000) >> 10));
                unicodeInput(0xDC00 + ((cp - 0x10000) & 0x3FF));
                return;
            }
            hid::pressMods(MOD_ALT);
            delay(8);
            tap(K_NUM_PLUS);
            hexDigits(cp, 1, true);
            hid::releaseMods(MOD_ALT);
            delay(8);
            break;
        case settings::UNI_LINUX:
            // GTK / IBus: Ctrl + Shift + U, the hex code, then space
            hid::pressMods(MOD_CTRL | MOD_SHIFT);
            delay(8);
            tap('u');
            hid::releaseMods(MOD_CTRL | MOD_SHIFT);
            delay(8);
            hexDigits(cp, 4, false);
            tap(' ');
            break;
        case settings::UNI_MAC:
            // "Unicode Hex Input" keyboard layout: hold Option and type four hex digits (UTF-16 units)
            if (cp > 0xFFFF)
            {
                unicodeInput(0xD800 + ((cp - 0x10000) >> 10));
                unicodeInput(0xDC00 + ((cp - 0x10000) & 0x3FF));
                return;
            }
            hid::pressMods(MOD_ALT);
            delay(8);
            hexDigits(cp, 4, false);
            hid::releaseMods(MOD_ALT);
            delay(8);
            break;
        default:
            break;                          // only the app can type it
        }
    }

    void typeLocal(uint32_t cp)
    {
        if (cp == '\n' || cp == '\r')
            tap(K_ENTER);
        else if (cp == '\t')
            tap(K_TAB);
        else if (cp >= 0x20 && cp < 0x7F)
            tap((uint8_t)cp);               // US layout, like every key code the pad sends
        else
            unicodeInput(cp);
    }

    // next code point of UTF-8 text; advances `p`
    uint32_t nextCodepoint(const char *&p)
    {
        uint8_t c = (uint8_t)*p++;
        if (c < 0x80)
            return c;
        int extra = c >= 0xF0 ? 3 : (c >= 0xE0 ? 2 : (c >= 0xC0 ? 1 : 0));
        uint32_t cp = c & (0x3F >> extra);
        for (int i = 0; i < extra && ((uint8_t)*p & 0xC0) == 0x80; i++)
            cp = (cp << 6) | ((uint8_t)*p++ & 0x3F);
        return cp;
    }

    void sendTypeToApp(const char *utf8, size_t len)
    {
        static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        Serial.print("TYPE:");
        char out[5] = {0};
        for (size_t i = 0; i < len; i += 3)
        {
            uint32_t v = (uint32_t)(uint8_t)utf8[i] << 16;
            if (i + 1 < len) v |= (uint32_t)(uint8_t)utf8[i + 1] << 8;
            if (i + 2 < len) v |= (uint8_t)utf8[i + 2];
            out[0] = B64[(v >> 18) & 63];
            out[1] = B64[(v >> 12) & 63];
            out[2] = i + 1 < len ? B64[(v >> 6) & 63] : '=';
            out[3] = i + 2 < len ? B64[v & 63] : '=';
            Serial.print(out);
        }
        Serial.println();
    }

    bool viaApp()
    {
        return protocol::appListening() && hid::usbReady() && !hid::usingBle();
    }

    void runWeb(int globalIdx, int variant)
    {
        static char spec[MAX_WEB_LEN + 1];
        if (!store::loadBlob(store::BLOB_WEB, globalIdx, variant, spec, sizeof(spec)))
            return;
        if (!wifi::connected())
        {
            ui::message(tr(settings::wifiEnabled && wifi::configured() ? S_WIFI_CONNECTING : S_NO_WIFI), ui::Tone::Bad, 2000);
            return;
        }
        int status = wifi::request(spec);
        char text[32];
        if (status >= 200 && status < 400)
        {
            snprintf(text, sizeof(text), tr(S_REQ_OK_FMT), status);
            ui::message(text, ui::Tone::Accent, 1500);
        }
        else if (status > 0)
        {
            snprintf(text, sizeof(text), "%s (%d)", tr(S_REQ_FAIL), status);
            ui::message(text, ui::Tone::Bad, 2500);
        }
        else
        {
            ui::message(tr(S_REQ_FAIL), ui::Tone::Bad, 2500);
        }
        Serial.printf("WEB:%d:%d\n", globalIdx, status);
    }
}

void macro::typeText(const char *utf8)
{
    size_t len = strlen(utf8);
    if (len == 0)
        return;
    if (viaApp())
    {
        sendTypeToApp(utf8, len);
        return;
    }
    hid::releaseAll();
    const char *p = utf8;
    while (*p)
        typeLocal(nextCodepoint(p));
    hid::releaseAll();
}

void macro::typeChar(uint32_t cp)
{
    if (viaApp() && cp >= 0x80)
    {
        char buf[5];
        int n = 0;
        if (cp < 0x800)
        {
            buf[n++] = (char)(0xC0 | (cp >> 6));
        }
        else if (cp < 0x10000)
        {
            buf[n++] = (char)(0xE0 | (cp >> 12));
            buf[n++] = (char)(0x80 | ((cp >> 6) & 0x3F));
        }
        else
        {
            buf[n++] = (char)(0xF0 | (cp >> 18));
            buf[n++] = (char)(0x80 | ((cp >> 12) & 0x3F));
            buf[n++] = (char)(0x80 | ((cp >> 6) & 0x3F));
        }
        buf[n++] = (char)(0x80 | (cp & 0x3F));
        buf[n] = '\0';
        sendTypeToApp(buf, n);
        return;
    }
    typeLocal(cp);
}

bool macro::run(int globalIdx, int variant)
{
    if (globalIdx < 0 || globalIdx >= MAX_SLOTS || variant < 0 || variant >= VARIANTS)
        return false;
    const KeyAction &s = store::slots[globalIdx].act[variant];

    if (s.type == MACRO_CDC)
    {
        // "PAGE:n" is handled by the pad itself; everything else goes to the PC app.
        if (strncmp(s.cdcEvent, "PAGE:", 5) == 0)
        {
            int page = atoi(s.cdcEvent + 5);
            app::switchPage(page);
            Serial.printf("EVENT:PAGE_SWITCH:%d\n", page);
            return true;
        }
        if (strcmp(s.cdcEvent, "LOCK") == 0)                  // "Lock pad" key
        {
            if (!lock::lockNow())
                ui::message(tr(S_NO_PIN), ui::Tone::Bad, 2500);
            return true;
        }
        Serial.printf("EVENT:%s\n", s.cdcEvent);
        return true;
    }
    if (s.type == MACRO_WEB)                // needs Wi-Fi, not a computer
    {
        runWeb(globalIdx, variant);
        return true;
    }

    if (!hid::anyOutput())
        return false;
    if (s.type == MACRO_SEQ)
        runSeq(globalIdx, variant);
    else if (s.type == MACRO_TEXT)
    {
        static char text[MAX_TEXT_LEN + 1];
        if (store::loadBlob(store::BLOB_TEXT, globalIdx, variant, text, sizeof(text)))
            typeText(text);
    }
    else
        runHid(s);
    return true;
}
