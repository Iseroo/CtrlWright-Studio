#include "ui.h"
#include "app.h"
#include "config.h"
#include "hid.h"
#include "settings.h"
#include "store.h"
#include <TFT_eSPI.h>
#include "fonts/UiFont15.h"

namespace
{
    TFT_eSPI tft;
    TFT_eSprite titleSpr(&tft);                 // the info text is drawn off-screen so it can scroll without flicker
    TFT_eSprite scrollSpr(&tft);                // shared canvas for any other text that scrolls (see drawText)

    // ---- layout (pixels). Mirrored in the desktop app's preview.
    const int BAR_H = 30;
    const int GRID_Y = 32;
    const int CELL_W = 80, CELL_H = 68;         // 3 x 3 cells
    const int CARD_W = 78, CARD_H = 66;         // card inside a cell, 1 px inset
    const int CARD_R = 9;
    const int TITLE_X0 = 72, TITLE_W = 96, TITLE_H = 26;
    const int SCROLL_GAP = 36;                  // blank space between the end and the start of scrolling text
    const uint32_t SCROLL_REST_MS = 1500;       // text rests at its start before it moves (and between rounds)
    const uint32_t SCROLL_STEP_MS = 35;         // one pixel per step
    const uint32_t SCROLL_ACTIVE_MS = 8000;     // text keeps scrolling this long after it appeared or after any input;
                                                // then it finishes its round and stays at its start
    const int SCROLL_MAX_W = 232, SCROLL_MAX_H = 16;
    const int TEXT_H = 16;                      // the box one line of UiFont15 needs
    const int MAX_SCROLLERS = 24;
    const int MENU_ROWS = 7, MENU_ROW_H = 29;
    const int BL_CHANNEL = 0;

    // ---- colours (RGB888 -> RGB565)
    constexpr uint16_t rgb(uint8_t r, uint8_t g, uint8_t b)
    {
        return (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
    }
    const uint16_t C_BG = rgb(0x0B, 0x0D, 0x14);
    const uint16_t C_TILE = rgb(0x17, 0x1B, 0x27);
    const uint16_t C_TILE_SEL = rgb(0x26, 0x2B, 0x4A);
    const uint16_t C_BORDER = rgb(0x26, 0x2B, 0x3A);
    const uint16_t C_ACCENT = rgb(0x8B, 0x74, 0xFF);
    const uint16_t C_TEXT = rgb(0xEC, 0xEE, 0xF4);
    const uint16_t C_MUTED = rgb(0x8C, 0x93, 0xA8);
    const uint16_t C_DIM = rgb(0x3A, 0x40, 0x52);
    const uint16_t C_GREEN = rgb(0x3F, 0xD6, 0x9A);
    const uint16_t C_BLUE = rgb(0x5B, 0x8C, 0xFF);
    const uint16_t C_RED = rgb(0xFF, 0x6B, 0x81);
    const uint16_t C_AMBER = rgb(0xF5, 0xB8, 0x4F);
    const uint16_t C_PINK = rgb(0xF0, 0x6E, 0xDC);
    const uint16_t C_ON_FILL = rgb(0x06, 0x12, 0x1C);    // text on a bright chip

    // ---- state
    uint32_t msgUntil = 0;
    bool msgShown = false;
    uint32_t lastActivity = 0;
    bool dimmed = false;
    uint32_t lastStatusCheck = 0;
    int shownStatus = -1;
    bool overlay = false;                       // the settings menu covers the screen
    bool asleep = false;                        // screen sleeping (clock or black); the next input only wakes it
    uint32_t sleepDrawnMin = 0xFFFFFFFF;        // minute the sleep clock was last drawn
    int titleMeter = -1;                        // 0..100: a level bar under the top-bar message, -1 none

    char titleText[128] = "";
    uint16_t titleColor = 0;
    int titleWidth = 0;
    int titleOffset = 0;
    uint32_t titleNextScroll = 0;
    bool titleMoving = false;
    uint32_t titleSince = 0;

    const char *menuTitle = nullptr;
    int menuCount = -1, menuTop = 0;

    void backlight(int pct)
    {
        ledcWrite(BL_CHANNEL, (uint32_t)(constrain(pct, 0, 100) * 255 / 100));
    }

    int statusBits()
    {
        return (hid::usbReady() ? 1 : 0) | (hid::bleConnected() ? 2 : 0) | (hid::usingBle() ? 4 : 0) |
               ((int)hid::mode() << 3) | (app::currentPage << 5);
    }

    // Shorten text (whole UTF-8 characters at a time) until it fits `maxW` pixels in the loaded font.
    void fitText(const char *text, char *out, size_t outSize, int maxW)
    {
        strncpy(out, text, outSize - 2);
        out[outSize - 2] = '\0';
        if (tft.textWidth(out) <= maxW)
            return;
        size_t len = strlen(out);
        while (len > 0)
        {
            len--;
            while (len > 0 && ((uint8_t)out[len] & 0xC0) == 0x80)
                len--;
            out[len] = '.';
            out[len + 1] = '\0';
            if (tft.textWidth(out) <= maxW)
                return;
        }
        out[0] = '\0';
    }

    // Overflowing text moves while the pad is in use: for a while after it appeared or after the last input.
    bool scrollWanted(uint32_t since, uint32_t now)
    {
        return now - since < SCROLL_ACTIVE_MS || now - lastActivity < SCROLL_ACTIVE_MS;
    }

    // ---- text that does not fit its box: shortened with a "." at rest, scrolling round while the pad is in use
    struct Scroller
    {
        int id = -1;                            // -1 = free slot
        int16_t x, top, w, h, cy;               // box on screen, and the text's middle line (as given to drawString)
        uint8_t datum;                          // ML_DATUM, MC_DATUM or MR_DATUM at rest
        uint16_t fg, bg;
        char text[48];
        int16_t width;                          // full text width in pixels
        int16_t offset;
        bool moving;
        uint32_t since;
        uint32_t next;                          // 0 = not scheduled
    };
    Scroller scrollers[MAX_SCROLLERS];

    // IDs: 0..8 tiles, 10.. menu rows (two per row), 40.. lock screen and modal.
    const int ID_TILE = 0, ID_MENU = 10, ID_LOCK = 40, ID_MODAL = 41;

    void dropScrollers(int from, int to)
    {
        for (Scroller &s : scrollers)
            if (s.id >= from && s.id <= to)
                s.id = -1;
    }

    void renderScroller(const Scroller &s)
    {
        scrollSpr.fillSprite(s.bg);
        scrollSpr.setTextColor(s.fg, s.bg);
        int y = s.cy - s.top;
        if (s.moving)
        {
            scrollSpr.setTextDatum(ML_DATUM);
            scrollSpr.drawString(s.text, -s.offset, y);
            scrollSpr.drawString(s.text, -s.offset + s.width + SCROLL_GAP, y);
        }
        else
        {
            char buf[sizeof(s.text) + 2];
            fitText(s.text, buf, sizeof(buf), s.w);
            int x = s.datum == MC_DATUM ? s.w / 2 : (s.datum == MR_DATUM ? s.w : 0);
            scrollSpr.setTextDatum(s.datum);
            scrollSpr.drawString(buf, x, y);
        }
        scrollSpr.pushSprite(s.x, s.top, 0, 0, s.w, s.h);
    }

    // Draw one line of text in a box `w` wide (left edge x). `ax`, `cy` and `datum` place it as tft.drawString would.
    // Text that does not fit is shortened, and scrolls (see tickScrollers). `id` names the place on screen.
    void drawText(int id, const char *text, int x, int w, int ax, int cy, uint8_t datum, uint16_t fg, uint16_t bg,
                  int h = TEXT_H)
    {
        dropScrollers(id, id);
        if (w <= 0)
            return;
        if (tft.textWidth(text) <= w || w > SCROLL_MAX_W)
        {
            tft.setTextDatum(datum);
            tft.setTextColor(fg, bg);
            tft.drawString(text, ax, cy);
            return;
        }
        for (Scroller &s : scrollers)
        {
            if (s.id != -1)
                continue;
            s.id = id;
            s.x = x;
            s.w = w;
            s.h = min(h, SCROLL_MAX_H);
            s.cy = cy;
            s.top = cy - s.h / 2;
            s.datum = datum;
            s.fg = fg;
            s.bg = bg;
            strncpy(s.text, text, sizeof(s.text) - 1);
            s.text[sizeof(s.text) - 1] = '\0';
            s.width = tft.textWidth(s.text);
            s.offset = 0;
            s.moving = false;
            s.since = millis();
            s.next = s.since + SCROLL_REST_MS;
            renderScroller(s);
            return;
        }
        // no free slot: just shortened
        char buf[sizeof(Scroller::text) + 2];
        fitText(text, buf, sizeof(buf), w);
        tft.setTextDatum(datum);
        tft.setTextColor(fg, bg);
        tft.drawString(buf, ax, cy);
    }

    void tickScrollers(uint32_t now)
    {
        for (Scroller &s : scrollers)
        {
            if (s.id == -1)
                continue;
            bool wanted = scrollWanted(s.since, now);
            if (!s.moving)
            {
                if (!wanted)
                    s.next = 0;
                else if (!s.next)
                    s.next = now + SCROLL_REST_MS;          // input after a quiet spell: rest, then move
                else if ((int32_t)(now - s.next) >= 0)
                {
                    s.moving = true;
                    s.offset = 0;
                    s.next = now;
                }
                if (!s.moving)
                    continue;
            }
            if ((int32_t)(now - s.next) < 0)
                continue;
            s.offset++;
            s.next = now + SCROLL_STEP_MS;
            if (s.offset >= s.width + SCROLL_GAP)
            {
                s.offset = 0;
                if (wanted)
                    s.next = now + SCROLL_REST_MS;          // another round after a short rest at the start
                else
                {
                    s.moving = false;                       // the pad is idle: stay at the start
                    s.next = 0;
                }
            }
            renderScroller(s);
        }
    }

    uint16_t kindColor(const KeyAction &a)
    {
        if (a.type == MACRO_SEQ)
            return C_PINK;
        if (a.type == MACRO_TEXT)
            return C_TEXT;
        if (a.type == MACRO_WEB)
            return C_RED;
        if (a.type == MACRO_CDC)
            return strncmp(a.cdcEvent, "PAGE:", 5) == 0 ? C_ACCENT : C_AMBER;
        for (uint8_t k : a.hidKeys)
            if (k >= 0xF0)
                return C_GREEN;                      // media key
        return C_BLUE;
    }

    // Every character of `text` is in the pad's font. A name with emoji (or other scripts) is drawn by the app
    // into the key's picture instead, so the pad then shows the picture alone.
    bool fontHasAll(const char *text)
    {
        uint16_t i = 0, len = (uint16_t)strlen(text);
        while (i < len)
        {
            if ((uint8_t)text[i] >= 0xF0)           // outside the Basic Multilingual Plane: emoji
                return false;
            uint16_t code = tft.decodeUTF8((uint8_t *)text, &i, len - i);
            uint16_t glyph = 0;
            if (code > 0x20 && !tft.getUnicodeIndex(code, &glyph))
                return false;
        }
        return true;
    }

    // small marks in the top-right corner: two dots = double press, a bar = hold; top-left: toggle state
    void drawBadges(const MacroSlot &s, int gi, int x, int y, uint16_t bg)
    {
        int bx = x + CARD_W - 9;
        if (store::hasVariant(s, V_HOLD))
        {
            tft.fillSmoothRoundRect(bx - 5, y + 6, 8, 3, 1, C_AMBER, bg);
            bx -= 12;
        }
        if (store::hasVariant(s, V_DOUBLE))
        {
            tft.fillSmoothCircle(bx - 3, y + 7, 2, C_PINK, bg);
            tft.fillSmoothCircle(bx + 2, y + 7, 2, C_PINK, bg);
        }
        if (s.flags & SLOT_TOGGLE)
        {
            bool on = store::toggleOn(gi);
            tft.fillSmoothRoundRect(x + 5, y + 4, 14, 7, 3, on ? C_GREEN : C_DIM, bg);
            tft.fillSmoothCircle(on ? x + 15 : x + 8, y + 7, 2, TFT_WHITE, on ? C_GREEN : C_DIM);
        }
    }

    // ---- info text in the middle of the top bar
    void renderTitle()
    {
        titleSpr.fillSprite(C_BG);
        titleSpr.setTextColor(titleColor, C_BG);
        if (titleWidth <= TITLE_W)
        {
            titleSpr.setTextDatum(MC_DATUM);
            titleSpr.drawString(titleText, TITLE_W / 2, TITLE_H / 2 + 1);
        }
        else if (!titleMoving)
        {
            char buf[sizeof(titleText) + 2];
            fitText(titleText, buf, sizeof(buf), TITLE_W);
            titleSpr.setTextDatum(ML_DATUM);
            titleSpr.drawString(buf, 0, TITLE_H / 2 + 1);
        }
        else
        {
            titleSpr.setTextDatum(ML_DATUM);
            titleSpr.drawString(titleText, -titleOffset, TITLE_H / 2 + 1);
            titleSpr.drawString(titleText, -titleOffset + titleWidth + SCROLL_GAP, TITLE_H / 2 + 1);
        }
        if (titleMeter >= 0)                        // level bar along the bottom of the message
        {
            titleSpr.fillRoundRect(8, TITLE_H - 4, TITLE_W - 16, 4, 2, C_DIM);
            int w = (TITLE_W - 16) * titleMeter / 100;
            if (w > 0)
                titleSpr.fillRoundRect(8, TITLE_H - 4, max(4, w), 4, 2, titleColor);
        }
        titleSpr.pushSprite(TITLE_X0, 2);
    }

    void setTitle(const char *text, uint16_t color, int meter = -1)
    {
        titleMeter = meter;
        strncpy(titleText, text, sizeof(titleText) - 1);
        titleText[sizeof(titleText) - 1] = '\0';
        titleColor = color;
        titleWidth = titleSpr.textWidth(titleText);
        titleOffset = 0;
        titleMoving = false;
        titleSince = millis();
        titleNextScroll = titleSince + SCROLL_REST_MS;  // long text rests a moment before it starts moving
        renderTitle();
    }

    // What the bar shows when there is no message: chosen in the settings ("Top bar").
    void idleText(char *out, size_t n)
    {
        int a = 0, b = 0, c = 0;
        switch (settings::infoMode)
        {
        case settings::INFO_OFF:
            out[0] = '\0';
            return;
        case settings::INFO_PROFILE:
            snprintf(out, n, "%s", store::profileName(store::activeProfile));
            return;
        case settings::INFO_DATE:
            if (wallclock::valid())
            {
                wallclock::getDate(a, b, c);
                snprintf(out, n, "%04d-%02d-%02d", a, b, c);
            }
            else
            {
                snprintf(out, n, "--");
            }
            return;
        case settings::INFO_MEDIA:
            if (nowplaying::get()[0])
            {
                snprintf(out, n, "%s", nowplaying::get());
                return;
            }
            break;                                    // nothing playing: show the clock instead
        default:
            break;
        }
        if (wallclock::valid())
        {
            wallclock::get(a, b);
            snprintf(out, n, "%02d:%02d", a, b);
        }
        else
        {
            snprintf(out, n, "--:--");
        }
    }

    void refreshIdleTitle(bool force)
    {
        char buf[sizeof(titleText)];
        idleText(buf, sizeof(buf));
        if (force || titleColor != C_TEXT || strcmp(buf, titleText) != 0)
            setTitle(buf, C_TEXT);
    }

    // ---- status bar
    void chip(int x, int w, const char *label, bool connected, bool inUse, uint16_t color)
    {
        const int y = 6, h = 18;
        if (inUse)
        {
            tft.fillSmoothRoundRect(x, y, w, h, 9, color, C_BG);
            tft.setTextColor(C_ON_FILL, color);
        }
        else
        {
            uint16_t line = connected ? color : C_DIM;
            tft.fillSmoothRoundRect(x, y, w, h, 9, line, C_BG);
            tft.fillSmoothRoundRect(x + 1, y + 1, w - 2, h - 2, 8, C_BG, line);
            tft.setTextColor(connected ? color : C_MUTED, C_BG);
        }
        tft.setTextDatum(MC_DATUM);
        tft.drawString(label, x + w / 2, y + h / 2 + 1);
    }

    void drawBar()
    {
        tft.fillRect(0, 0, TITLE_X0, BAR_H, C_BG);
        tft.fillRect(TITLE_X0 + TITLE_W, 0, 240 - TITLE_X0 - TITLE_W, BAR_H, C_BG);

        bool usb = hid::usbReady(), ble = hid::bleConnected(), viaBle = hid::usingBle();
        bool viaUsb = usb && !viaBle && hid::mode() != hid::Output::Ble;
        chip(4, 36, "USB", usb, viaUsb, C_GREEN);
        chip(44, 26, "BT", ble, viaBle, C_BLUE);

        // page dots, right-aligned: the current page is a wider pill
        int x = 234;
        for (int p = MAX_PAGES - 1; p >= 0; p--)
        {
            if (store::pageSlotCount[p] == 0)
                continue;
            if (p == app::currentPage)
            {
                x -= 16;
                tft.fillSmoothRoundRect(x, 12, 16, 6, 3, C_ACCENT, C_BG);
            }
            else
            {
                x -= 6;
                tft.fillSmoothRoundRect(x, 12, 6, 6, 3, C_DIM, C_BG);
            }
            x -= 5;
        }
        shownStatus = statusBits();
    }

    // ---- tiles
    // Put the background colour back outside a rounded corner (after a square picture was drawn over it).
    void maskTopCorners(int x, int y, int w, int r)
    {
        for (int dy = 0; dy < r; dy++)
        {
            for (int dx = 0; dx < r; dx++)
            {
                int ox = r - dx, oy = r - dy;
                if (ox * ox + oy * oy > r * r + r)
                {
                    tft.drawPixel(x + dx, y + dy, C_BG);
                    tft.drawPixel(x + w - 1 - dx, y + dy, C_BG);
                }
            }
        }
    }

    bool drawImage(int globalIdx, int x, int y, bool second)
    {
        uint16_t *buf = (uint16_t *)malloc(IMG_BYTES);
        if (!buf)
            return false;
        bool ok = store::readImage(globalIdx, (uint8_t *)buf, IMG_BYTES, second);
        if (ok)
        {
            // The file holds RGB565 high byte first, which is the order the display takes on the wire,
            // so it is pushed exactly as stored (no byte swap).
            tft.setSwapBytes(false);
            tft.pushImage(x, y, IMG_W, IMG_H, buf);
        }
        free(buf);
        return ok;
    }
}

void ui::begin()
{
    ledcSetup(BL_CHANNEL, 5000, 8);
    ledcAttachPin(pins::BACKLIGHT, BL_CHANNEL);
    backlight(0);

    tft.init();
    tft.setRotation(DISPLAY_ROTATION);
    tft.fillScreen(C_BG);
    tft.loadFont(UiFont15);                // anti-aliased font with accented letters, stays loaded
    tft.setTextWrap(false, false);
    // Without this, a glyph that crosses a sprite's right edge starts a new line, and the top of that line showed
    // under the top bar while the title scrolled.
    titleSpr.setColorDepth(16);
    titleSpr.createSprite(TITLE_W, TITLE_H);
    titleSpr.loadFont(UiFont15);
    titleSpr.setTextWrap(false, false);
    scrollSpr.setColorDepth(16);
    scrollSpr.createSprite(SCROLL_MAX_W, SCROLL_MAX_H);
    scrollSpr.loadFont(UiFont15);
    scrollSpr.setTextWrap(false, false);
    backlight(settings::brightness);
    lastActivity = millis();
}

void ui::applySettings()
{
    dimmed = false;
    backlight(settings::brightness);
}

void ui::drawAll()
{
    if (asleep)
        return;                                 // drawn when the screen wakes
    overlay = false;
    menuTitle = nullptr;
    menuCount = -1;
    dropScrollers(0, 1000);
    tft.fillRect(0, BAR_H, 240, GRID_Y - BAR_H, C_BG);
    drawBar();
    if (msgShown)
        renderTitle();
    else
        refreshIdleTitle(true);
    drawGrid();
}

void ui::drawGrid()
{
    if (overlay)
        return;
    tft.fillRect(0, GRID_Y, 240, 240 - GRID_Y, C_BG);
    dropScrollers(ID_TILE, ID_TILE + 8);
    int count = app::slotCount();
    for (int i = 0; i < count; i++)
        drawCell(i);
}

void ui::drawCell(int localIdx, bool pressed)
{
    if (overlay || asleep || localIdx < 0 || localIdx >= app::slotCount())
        return;
    int gi = app::currentPage * SLOTS_PER_PAGE + localIdx;
    const MacroSlot &s = store::slots[gi];
    bool second = (s.flags & SLOT_TOGGLE) && store::toggleOn(gi);       // a toggle key in its second state
    const char *label = second ? s.label2 : s.label;
    bool hasPicture = second ? s.hasImage2 : s.hasImage;
    const KeyAction &shownAction = s.act[second ? V_SECOND : V_TAP];
    int x = (localIdx % 3) * CELL_W + 1;
    int y = GRID_Y + (localIdx / 3) * CELL_H + 1;
    bool sel = localIdx == app::selected;

    uint16_t ring = pressed || sel ? C_ACCENT : C_BORDER;
    uint16_t fill = pressed ? C_ACCENT : (sel ? C_TILE_SEL : C_TILE);
    int t = (sel || pressed) ? 2 : 1;                         // ring thickness

    tft.fillSmoothRoundRect(x, y, CARD_W, CARD_H, CARD_R, ring, C_BG);
    tft.fillSmoothRoundRect(x + t, y + t, CARD_W - 2 * t, CARD_H - 2 * t, CARD_R - t, fill, ring);

    uint16_t fg = pressed || sel ? TFT_WHITE : C_TEXT;
    const int textX = x + 5, textW = CARD_W - 10;

    // a name the font cannot draw (emoji) is already in the picture: show the picture alone
    bool hasLabel = label[0] != '\0' && !(hasPicture && !fontHasAll(label));
    int imgY = hasLabel ? y + 1 : y + (CARD_H - IMG_H) / 2;
    if (hasPicture && drawImage(gi, x + 1, imgY, second))
    {
        if (hasLabel)
        {
            maskTopCorners(x, y, CARD_W, CARD_R);
            // a 15 px box (rows y+49..y+63): the moving text never covers the ring at the bottom of the tile
            drawText(ID_TILE + localIdx, label, textX, textW, x + CARD_W / 2, y + 56, MC_DATUM, fg, fill, 15);
        }
        else
            dropScrollers(ID_TILE + localIdx, ID_TILE + localIdx);
        // put the ring back over the picture's edges
        tft.drawSmoothRoundRect(x, y, CARD_R, CARD_R - t, CARD_W, CARD_H, ring, C_BG);
        drawBadges(s, gi, x, imgY > y + 1 ? y : imgY, C_BG);
        return;
    }

    // no picture: a small dot in the colour of the key's type, and the name
    if (!(s.flags & SLOT_TOGGLE))
        tft.fillSmoothCircle(x + 12, y + 13, 3, pressed ? TFT_WHITE : kindColor(shownAction), fill);
    drawBadges(s, gi, x, y, fill);
    drawText(ID_TILE + localIdx, hasLabel ? label : "-", textX, textW, x + CARD_W / 2, y + CARD_H / 2 + 4, MC_DATUM, fg, fill);
}

void ui::selectionChanged(int oldIdx, int newIdx)
{
    drawCell(oldIdx);
    drawCell(newIdx);
}

void ui::message(const char *text, Tone tone, uint32_t ms)
{
    meter(text, -1, tone, ms);
}

void ui::meter(const char *text, int percent, Tone tone, uint32_t ms)
{
    if (overlay || asleep)
        return;
    setTitle(text, tone == Tone::Bad ? C_RED : (tone == Tone::Accent ? C_ACCENT : C_TEXT),
             percent < 0 ? -1 : constrain(percent, 0, 100));
    msgUntil = millis() + ms;
    msgShown = true;
}

bool ui::activity()
{
    lastActivity = millis();
    if (asleep)
    {
        wake();
        return true;
    }
    if (dimmed)
    {
        dimmed = false;
        backlight(settings::brightness);
    }
    return false;
}

bool ui::sleeping()
{
    return asleep;
}

// ---------------------------------------------------------------- sleep
namespace
{
    void drawSleepClock()
    {
        int h = 0, m = 0;
        bool known = wallclock::valid();
        if (known)
            wallclock::get(h, m);
        uint32_t minute = millis() / 60000UL;
        sleepDrawnMin = known ? (uint32_t)(h * 60 + m) : minute;
        tft.fillScreen(TFT_BLACK);
        // the clock wanders a little every minute so nothing stays in one place for hours
        int dx = (int)(sleepDrawnMin % 7) * 6 - 18, dy = (int)(sleepDrawnMin % 5) * 8 - 16;
        char buf[8];
        if (known)
            snprintf(buf, sizeof(buf), "%02d:%02d", h, m);
        else
            snprintf(buf, sizeof(buf), "--:--");
        tft.unloadFont();                       // the large seven-segment font is a built-in bitmap font
        tft.setTextFont(7);
        tft.setTextSize(1);
        tft.setTextDatum(MC_DATUM);
        tft.setTextColor(C_MUTED, TFT_BLACK);
        tft.drawString(buf, 120 + dx, 108 + dy);
        tft.loadFont(UiFont15);
        if (known)
        {
            int y = 0, mo = 0, d = 0;
            wallclock::getDate(y, mo, d);
            char date[16];
            snprintf(date, sizeof(date), "%04d-%02d-%02d", y, mo, d);
            tft.setTextColor(C_DIM, TFT_BLACK);
            tft.drawString(date, 120 + dx, 150 + dy);
        }
    }
}

void ui::sleep()
{
    if (asleep)
        return;
    asleep = true;
    dimmed = false;
    msgShown = false;
    dropScrollers(0, 1000);
    menuTitle = nullptr;
    menuCount = -1;
    if (settings::sleepStyle == settings::SLEEP_BLANK)
    {
        tft.fillScreen(TFT_BLACK);
        backlight(0);
    }
    else
    {
        backlight(min<int>(BACKLIGHT_DIM_PCT * 2, settings::brightness));
        drawSleepClock();
    }
}

void ui::wake()
{
    if (!asleep)
        return;
    asleep = false;
    overlay = false;
    lastActivity = millis();
    backlight(settings::brightness);
    tft.fillScreen(C_BG);
    app::redrawScreen();
}

void ui::tick()
{
    uint32_t now = millis();
    if (msgShown && (int32_t)(now - msgUntil) >= 0)
    {
        msgShown = false;
        titleMeter = -1;
        if (!overlay && !asleep)
            refreshIdleTitle(true);
    }
    if (now - lastStatusCheck >= 250 && !asleep)
    {
        lastStatusCheck = now;
        if (!overlay)
        {
            if (statusBits() != shownStatus)
                drawBar();
            if (!msgShown)
                refreshIdleTitle(false);
        }
    }
    // text wider than its space scrolls round while the pad is in use, and stops at its start when it is not
    if (!overlay && !asleep && titleWidth > TITLE_W)
    {
        bool wanted = scrollWanted(titleSince, now);
        if (!titleMoving)
        {
            if (!wanted)
                titleNextScroll = 0;
            else if (!titleNextScroll)
                titleNextScroll = now + SCROLL_REST_MS;
            else if ((int32_t)(now - titleNextScroll) >= 0)
                titleMoving = true;
        }
        if (titleMoving && (int32_t)(now - titleNextScroll) >= 0)
        {
            titleOffset++;
            titleNextScroll = now + SCROLL_STEP_MS;
            if (titleOffset >= titleWidth + SCROLL_GAP)
            {
                titleOffset = 0;
                if (wanted)
                    titleNextScroll = now + SCROLL_REST_MS;
                else
                {
                    titleMoving = false;
                    titleNextScroll = 0;
                }
            }
            renderTitle();
        }
    }
    if (asleep)
    {
        if (settings::sleepStyle != settings::SLEEP_BLANK)
        {
            int h = 0, m = 0;
            bool known = wallclock::valid();
            if (known)
                wallclock::get(h, m);
            uint32_t minute = known ? (uint32_t)(h * 60 + m) : millis() / 60000UL;
            if (minute != sleepDrawnMin)
                drawSleepClock();
        }
        return;
    }
    tickScrollers(now);
    uint32_t sleepAfter = settings::sleepAfterMs();
    if (sleepAfter && now - lastActivity >= sleepAfter && !fwupdate::active())
    {
        sleep();
        return;
    }
    uint32_t dimAfter = settings::dimAfterMs();
    if (!dimmed && dimAfter && now - lastActivity >= dimAfter)
    {
        dimmed = true;
        backlight(min<int>(BACKLIGHT_DIM_PCT, settings::brightness));
    }
}

// ---------------------------------------------------------------- settings menu
void ui::menuList(const char *title, const MenuRow *rows, int count, int selected, bool editing)
{
    if (asleep)
        return;
    bool fresh = !overlay || title != menuTitle || count != menuCount;
    overlay = true;
    msgShown = false;

    int top = fresh ? 0 : menuTop;
    if (selected < top)
        top = selected;
    if (selected >= top + MENU_ROWS)
        top = selected - MENU_ROWS + 1;
    top = constrain(top, 0, max(0, count - MENU_ROWS));
    bool scrolled = top != menuTop;

    dropScrollers(ID_MENU, ID_MENU + 2 * MENU_ROWS);
    if (fresh)
    {
        dropScrollers(0, 1000);
        tft.fillScreen(C_BG);
        tft.setTextDatum(MC_DATUM);
        tft.setTextColor(C_TEXT, C_BG);
        tft.drawString(title, 120, BAR_H / 2 + 1);
        tft.fillSmoothRoundRect(96, 26, 48, 3, 1, C_ACCENT, C_BG);
    }
    else if (scrolled)
    {
        tft.fillRect(0, 32, 240, 240 - 32, C_BG);
    }
    menuTitle = title;
    menuCount = count;
    menuTop = top;

    const int x = 4, w = count > MENU_ROWS ? 226 : 232, h = 26;
    for (int i = top; i < count && i < top + MENU_ROWS; i++)
    {
        const MenuRow &r = rows[i];
        int y = 34 + (i - top) * MENU_ROW_H;
        bool sel = i == selected;
        uint16_t fill = sel ? C_TILE_SEL : C_TILE;
        if (sel)
        {
            tft.fillSmoothRoundRect(x, y, w, h, 8, C_ACCENT, C_BG);
            tft.fillSmoothRoundRect(x + 2, y + 2, w - 4, h - 4, 6, fill, C_ACCENT);
        }
        else
        {
            tft.fillSmoothRoundRect(x, y, w, h, 8, fill, C_BG);
        }
        int right = x + w - 11;
        if (r.checked)
        {
            tft.drawWideLine(right - 11, y + 13, right - 7, y + 17, 2, C_GREEN, fill);
            tft.drawWideLine(right - 7, y + 17, right, y + 8, 2, C_GREEN, fill);
            right -= 18;
        }
        int row = i - top, cy = y + h / 2 + 1;
        int valueW = 0;
        if (r.value && r.value[0])
        {
            valueW = min<int>(tft.textWidth(r.value), 104);
            drawText(ID_MENU + 2 * row + 1, r.value, right - valueW, valueW, right, cy, MR_DATUM,
                     sel && editing ? C_AMBER : (sel ? C_ACCENT : C_MUTED), fill);
        }
        int labelW = right - (x + 11) - valueW - 8;
        drawText(ID_MENU + 2 * row, r.label, x + 11, labelW, x + 11, cy, ML_DATUM, sel ? TFT_WHITE : C_TEXT, fill);
    }

    if (count > MENU_ROWS)                                    // scroll position marker on the right edge
    {
        const int trackY = 34, trackH = MENU_ROWS * MENU_ROW_H - 3;
        tft.fillRect(234, trackY, 4, trackH, C_BG);
        int thumbH = max(16, trackH * MENU_ROWS / count);
        int thumbY = trackY + (trackH - thumbH) * top / (count - MENU_ROWS);
        tft.fillSmoothRoundRect(234, thumbY, 4, thumbH, 2, C_DIM, C_BG);
    }
}

void ui::modal(const char *title, const char *big, const char *hint)
{
    if (asleep)
        wake();
    overlay = true;
    msgShown = false;
    menuTitle = nullptr;
    menuCount = -1;
    dropScrollers(0, 1000);
    tft.fillScreen(C_BG);
    tft.fillSmoothRoundRect(12, 40, 216, 160, 14, C_ACCENT, C_BG);
    tft.fillSmoothRoundRect(14, 42, 212, 156, 12, C_TILE, C_ACCENT);
    drawText(ID_MODAL, title, 22, 196, 120, 70, MC_DATUM, C_TEXT, C_TILE);
    tft.fillSmoothRoundRect(40, 96, 160, 40, 10, C_TILE_SEL, C_TILE);
    drawText(ID_MODAL + 1, big, 48, 144, 120, 117, MC_DATUM, TFT_WHITE, C_TILE_SEL);
    drawText(ID_MODAL + 2, hint, 22, 196, 120, 168, MC_DATUM, C_MUTED, C_TILE);
}

// ---------------------------------------------------------------- lock screen
void ui::lockScreen(const char *title, int entered, const char *status, bool statusBad, bool showKeys)
{
    if (asleep)
        return;                                 // drawn again when the screen wakes
    overlay = true;
    msgShown = false;
    menuTitle = nullptr;
    menuCount = -1;
    dropScrollers(0, 1000);
    tft.fillScreen(C_BG);

    // padlock: rounded body with a shackle over it
    tft.drawSmoothArc(120, 22, 10, 7, 90, 270, C_ACCENT, C_BG, true);
    tft.fillSmoothRoundRect(106, 21, 28, 21, 5, C_ACCENT, C_BG);
    tft.fillSmoothCircle(120, 30, 3, C_BG, C_ACCENT);

    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_TEXT, C_BG);
    tft.drawString(title, 120, 58);

    if (showKeys)
    {
        const int dots = 8, gap = 18, x0 = 120 - (dots - 1) * gap / 2;
        for (int i = 0; i < dots; i++)
        {
            if (i < entered)
                tft.fillSmoothCircle(x0 + i * gap, 82, 5, C_ACCENT, C_BG);
            else
                tft.drawSmoothCircle(x0 + i * gap, 82, 5, C_DIM, C_BG);
        }
    }

    if (status && status[0])
    {
        drawText(ID_LOCK, status, 6, 228, 120, 104, MC_DATUM, statusBad ? C_RED : C_MUTED, C_BG);
    }

    if (showKeys)
    {
        const int w = 72, h = 34, gx = 6, gy = 5, y0 = 122;
        for (int i = 0; i < 9; i++)
        {
            int x = 6 + (i % 3) * (w + gx), y = y0 + (i / 3) * (h + gy);
            tft.fillSmoothRoundRect(x, y, w, h, 8, C_BORDER, C_BG);
            tft.fillSmoothRoundRect(x + 1, y + 1, w - 2, h - 2, 7, C_TILE, C_BORDER);
            char d[2] = {(char)('1' + i), 0};
            tft.setTextColor(C_TEXT, C_TILE);
            tft.drawString(d, x + w / 2, y + h / 2 + 1);
        }
    }
}

uint32_t ui::idleMs()
{
    return millis() - lastActivity;
}

