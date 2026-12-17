// Locking the pad (see app.h). The PIN is kept as a salted SHA-256 hash; a PIN lock survives a power cycle.
// After 5 wrong PINs the pad makes you wait 30 s, doubling with every further miss (up to 16 min).
#include "app.h"
#include "settings.h"
#include "ui.h"
#include <Preferences.h>
#include <esp_system.h>
#include <mbedtls/md.h>

namespace
{
    const char *NS = "ctrlwright";
    const int PIN_MIN = 4, PIN_MAX = 8, FREE_TRIES = 5;

    uint8_t st = lock::NONE;
    bool pinSet = false;
    uint8_t salt[16];
    uint8_t hash[32];

    char entry[PIN_MAX + 1];
    int entryLen = 0;
    bool wrongShown = false;
    uint8_t fails = 0;
    uint32_t waitUntil = 0;         // millis() until which no PIN is taken; 0 = none
    int shownWait = -1;

    void digest(const char *pin, uint8_t out[32])
    {
        uint8_t buf[sizeof(salt) + PIN_MAX];
        size_t n = strnlen(pin, PIN_MAX);
        memcpy(buf, salt, sizeof(salt));
        memcpy(buf + sizeof(salt), pin, n);
        mbedtls_md(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), buf, sizeof(salt) + n, out);
    }

    void saveState()
    {
        Preferences prefs;
        prefs.begin(NS, false);
        prefs.putUChar("locked", st == lock::PIN ? 1 : 0);
        prefs.putUChar("pinfail", fails);
        prefs.end();
    }

    int waitSeconds()
    {
        if (!waitUntil)
            return 0;
        int32_t left = (int32_t)(waitUntil - millis());
        return left > 0 ? (left + 999) / 1000 : 0;
    }

    void startWait()
    {
        if (fails < FREE_TRIES)
            return;
        uint32_t seconds = 30UL << min(fails - FREE_TRIES, 5);
        waitUntil = millis() + seconds * 1000UL;
        if (!waitUntil)
            waitUntil = 1;
    }

    void draw()
    {
        char buf[48];
        const char *status = "";
        bool bad = false;
        int w = waitSeconds();
        shownWait = w;
        if (w > 0)
        {
            snprintf(buf, sizeof(buf), tr(S_WAIT_FMT), w);
            status = buf;
            bad = true;
        }
        else if (wrongShown)
        {
            status = tr(S_WRONG_PIN);
            bad = true;
        }
        else if (st == lock::PC)
        {
            status = tr(S_PC_LOCKED);
        }
        else if (entryLen == 0)
        {
            status = tr(S_ENTER_PIN);
        }
        ui::lockScreen(tr(S_LOCKED), entryLen, status, bad, pinSet);
    }

    void enter(uint8_t s)
    {
        if (menu::open())
            menu::close();
        st = s;
        entryLen = 0;
        wrongShown = false;
        if (!fwupdate::active())
            draw();
        Serial.printf("LOCKED:%d\n", s);
    }

    void leave()
    {
        st = lock::NONE;
        entryLen = 0;
        wrongShown = false;
        saveState();
        ui::activity();                     // the idle timer starts again, so auto-lock does not strike at once
        if (!fwupdate::active())
            ui::drawAll();
        Serial.println("UNLOCKED");
    }
}

void lock::redraw()
{
    if (locked())
        draw();
}

void lock::begin()
{
    Preferences prefs;
    prefs.begin(NS, true);
    pinSet = prefs.getBool("pinset", false) && prefs.getBytes("pinsalt", salt, sizeof(salt)) == sizeof(salt) &&
             prefs.getBytes("pinhash", hash, sizeof(hash)) == sizeof(hash);
    bool wasLocked = prefs.getUChar("locked", 0) == 1;
    fails = prefs.getUChar("pinfail", 0);
    prefs.end();
    startWait();
    if (pinSet && wasLocked)
    {
        st = PIN;
        draw();
    }
}

uint8_t lock::state() { return st; }
bool lock::hasPin() { return pinSet; }

bool lock::lockNow()
{
    if (!pinSet)
        return false;
    if (st != PIN)
    {
        enter(PIN);
        saveState();
    }
    return true;
}

void lock::setPc(bool pcLocked)
{
    if (pcLocked && st == NONE)
        enter(PC);
    else if (!pcLocked && st == PC)
        leave();
}

void lock::unlock()
{
    fails = 0;
    waitUntil = 0;
    if (st != NONE)
        leave();
    else
        saveState();
}

bool lock::setPin(const char *digits)
{
    size_t n = strlen(digits);
    if (n == 0)
    {
        pinSet = false;
        Preferences prefs;
        prefs.begin(NS, false);
        prefs.remove("pinsalt");
        prefs.remove("pinhash");
        prefs.putBool("pinset", false);
        prefs.end();
        if (st == PIN)
            unlock();
        else if (st == PC)
            draw();                         // no keypad any more
        return true;
    }
    if (n < (size_t)PIN_MIN || n > (size_t)PIN_MAX)
        return false;
    for (size_t i = 0; i < n; i++)
        if (digits[i] < '1' || digits[i] > '9')
            return false;
    esp_fill_random(salt, sizeof(salt));
    digest(digits, hash);
    pinSet = true;
    fails = 0;
    waitUntil = 0;
    Preferences prefs;
    prefs.begin(NS, false);
    prefs.putBytes("pinsalt", salt, sizeof(salt));
    prefs.putBytes("pinhash", hash, sizeof(hash));
    prefs.putBool("pinset", true);
    prefs.putUChar("pinfail", 0);
    prefs.end();
    if (st == PC)
        draw();                             // the keypad appears
    return true;
}

void lock::key(int digit)
{
    if (st == NONE || !pinSet || waitSeconds() > 0 || digit < 1 || digit > 9)
        return;
    if (entryLen < PIN_MAX)
        entry[entryLen++] = (char)('0' + digit);
    wrongShown = false;
    draw();
}

void lock::backspace()
{
    if (st == NONE || !pinSet)
        return;
    if (entryLen > 0)
        entryLen--;
    wrongShown = false;
    draw();
}

void lock::submit()
{
    if (st == NONE || !pinSet || waitSeconds() > 0 || entryLen == 0)
        return;
    entry[entryLen] = '\0';
    uint8_t tried[32];
    digest(entry, tried);
    memset(entry, 0, sizeof(entry));
    uint8_t diff = entryLen < PIN_MIN ? 1 : 0;
    for (int i = 0; i < 32; i++)
        diff |= tried[i] ^ hash[i];
    entryLen = 0;
    if (diff == 0)
    {
        fails = 0;
        waitUntil = 0;
        leave();
        return;
    }
    if (fails < 250)
        fails++;
    wrongShown = true;
    startWait();
    saveState();
    draw();
}

void lock::tick()
{
    if (st != NONE)
    {
        if (waitUntil && waitSeconds() != shownWait && !fwupdate::active())
        {
            if (waitSeconds() == 0)
            {
                waitUntil = 0;
                wrongShown = false;
            }
            draw();
        }
        return;
    }
    uint16_t minutes = settings::autoLockMinutes(settings::autoLockIndex);
    if (pinSet && minutes && !fwupdate::active() && ui::idleMs() >= (uint32_t)minutes * 60000UL)
        lockNow();
}
