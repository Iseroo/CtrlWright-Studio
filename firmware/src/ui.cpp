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

    // ---- layout (pixels). Mirrored in the desktop app's preview.
    const int BAR_H = 30;
    const int GRID_Y = 32;
    const int CELL_W = 80, CELL_H = 68;         // 3 x 3 cells
    const int CARD_W = 78, CARD_H = 66;         // card inside a cell, 1 px inset
    const int CARD_R = 9;
    const int TITLE_X0 = 72, TITLE_W = 96, TITLE_H = 26;
    const int SCROLL_GAP = 36;                  // blank space between the end and the start of scrolling text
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

    char titleText[128] = "";
    uint16_t titleColor = 0;
    int titleWidth = 0;
    int titleOffset = 0;
    uint32_t titleNextScroll = 0;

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

    uint16_t kindColor(const MacroSlot &s)
    {
        if (s.type == MACRO_SEQ)
            return C_PINK;
        if (s.type == MACRO_CDC)
            return strncmp(s.cdcEvent, "PAGE:", 5) == 0 ? C_ACCENT : C_AMBER;
        for (uint8_t k : s.hidKeys)
            if (k >= 0xF0)
                return C_GREEN;                      // media key
        return C_BLUE;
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
        else
        {
            titleSpr.setTextDatum(ML_DATUM);
            titleSpr.drawString(titleText, -titleOffset, TITLE_H / 2 + 1);
            titleSpr.drawString(titleText, -titleOffset + titleWidth + SCROLL_GAP, TITLE_H / 2 + 1);
        }
        titleSpr.pushSprite(TITLE_X0, 2);
    }

    void setTitle(const char *text, uint16_t color)
    {
        strncpy(titleText, text, sizeof(titleText) - 1);
        titleText[sizeof(titleText) - 1] = '\0';
        titleColor = color;
        titleWidth = titleSpr.textWidth(titleText);
        titleOffset = 0;
        titleNextScroll = millis() + 1500;            // long text rests a moment before it starts moving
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

    bool drawImage(int globalIdx, int x, int y)
    {
        uint16_t *buf = (uint16_t *)malloc(IMG_BYTES);
        if (!buf)
            return false;
        bool ok = store::readImage(globalIdx, (uint8_t *)buf, IMG_BYTES);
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
    titleSpr.setColorDepth(16);
    titleSpr.createSprite(TITLE_W, TITLE_H);
    titleSpr.loadFont(UiFont15);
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
    overlay = false;
    menuTitle = nullptr;
    menuCount = -1;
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
    int count = app::slotCount();
    for (int i = 0; i < count; i++)
        drawCell(i);
}

void ui::drawCell(int localIdx, bool pressed)
{
    if (overlay || localIdx < 0 || localIdx >= app::slotCount())
        return;
    int gi = app::currentPage * SLOTS_PER_PAGE + localIdx;
    const MacroSlot &s = store::slots[gi];
    int x = (localIdx % 3) * CELL_W + 1;
    int y = GRID_Y + (localIdx / 3) * CELL_H + 1;
    bool sel = localIdx == app::selected;

    uint16_t ring = pressed || sel ? C_ACCENT : C_BORDER;
    uint16_t fill = pressed ? C_ACCENT : (sel ? C_TILE_SEL : C_TILE);
    int t = (sel || pressed) ? 2 : 1;                         // ring thickness

    tft.fillSmoothRoundRect(x, y, CARD_W, CARD_H, CARD_R, ring, C_BG);
    tft.fillSmoothRoundRect(x + t, y + t, CARD_W - 2 * t, CARD_H - 2 * t, CARD_R - t, fill, ring);

    char label[MAX_LABEL_LEN + 2];
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(pressed || sel ? TFT_WHITE : C_TEXT, fill);

    bool hasLabel = s.label[0] != '\0';
    int imgY = hasLabel ? y + 1 : y + (CARD_H - IMG_H) / 2;
    if (s.hasImage && drawImage(gi, x + 1, imgY))
    {
        if (hasLabel)
        {
            maskTopCorners(x, y, CARD_W, CARD_R);
            fitText(s.label, label, sizeof(label), CARD_W - 10);
            tft.drawString(label, x + CARD_W / 2, y + 57);
        }
        // put the ring back over the picture's edges
        tft.drawSmoothRoundRect(x, y, CARD_R, CARD_R - t, CARD_W, CARD_H, ring, C_BG);
        return;
    }

    // no picture: a small dot in the colour of the key's type, and the name
    tft.fillSmoothCircle(x + 12, y + 13, 3, pressed ? TFT_WHITE : kindColor(s), fill);
    fitText(hasLabel ? s.label : "-", label, sizeof(label), CARD_W - 10);
    tft.drawString(label, x + CARD_W / 2, y + CARD_H / 2 + 4);
}

void ui::selectionChanged(int oldIdx, int newIdx)
{
    drawCell(oldIdx);
    drawCell(newIdx);
}

void ui::message(const char *text, Tone tone, uint32_t ms)
{
    if (overlay)
        return;
    setTitle(text, tone == Tone::Bad ? C_RED : (tone == Tone::Accent ? C_ACCENT : C_TEXT));
    msgUntil = millis() + ms;
    msgShown = true;
}

void ui::activity()
{
    lastActivity = millis();
    if (dimmed)
    {
        dimmed = false;
        backlight(settings::brightness);
    }
}

void ui::tick()
{
    uint32_t now = millis();
    if (msgShown && (int32_t)(now - msgUntil) >= 0)
    {
        msgShown = false;
        if (!overlay)
            refreshIdleTitle(true);
    }
    if (now - lastStatusCheck >= 250)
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
    // text wider than its space scrolls round and round
    if (!overlay && titleWidth > TITLE_W && (int32_t)(now - titleNextScroll) >= 0)
    {
        titleOffset++;
        titleNextScroll = now + 35;
        if (titleOffset >= titleWidth + SCROLL_GAP)
        {
            titleOffset = 0;
            titleNextScroll = now + 1500;
        }
        renderTitle();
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

    if (fresh)
    {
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
        char buf[40];
        int valueW = 0;
        if (r.value && r.value[0])
        {
            fitText(r.value, buf, sizeof(buf), 104);
            valueW = tft.textWidth(buf);
            tft.setTextDatum(MR_DATUM);
            tft.setTextColor(sel && editing ? C_AMBER : (sel ? C_ACCENT : C_MUTED), fill);
            tft.drawString(buf, right, y + h / 2 + 1);
        }
        fitText(r.label, buf, sizeof(buf), right - (x + 11) - valueW - 8);
        tft.setTextDatum(ML_DATUM);
        tft.setTextColor(sel ? TFT_WHITE : C_TEXT, fill);
        tft.drawString(buf, x + 11, y + h / 2 + 1);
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
    overlay = true;
    msgShown = false;
    menuTitle = nullptr;
    menuCount = -1;
    tft.fillScreen(C_BG);
    tft.fillSmoothRoundRect(12, 40, 216, 160, 14, C_ACCENT, C_BG);
    tft.fillSmoothRoundRect(14, 42, 212, 156, 12, C_TILE, C_ACCENT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_TEXT, C_TILE);
    tft.drawString(title, 120, 70);
    tft.fillSmoothRoundRect(40, 96, 160, 40, 10, C_TILE_SEL, C_TILE);
    tft.setTextColor(TFT_WHITE, C_TILE_SEL);
    tft.drawString(big, 120, 117);
    tft.setTextColor(C_MUTED, C_TILE);
    tft.drawString(hint, 120, 168);
}

// ---------------------------------------------------------------- lock screen
void ui::lockScreen(const char *title, int entered, const char *status, bool statusBad, bool showKeys)
{
    overlay = true;
    msgShown = false;
    menuTitle = nullptr;
    menuCount = -1;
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
        char buf[48];
        fitText(status, buf, sizeof(buf), 228);
        tft.setTextColor(statusBad ? C_RED : C_MUTED, C_BG);
        tft.drawString(buf, 120, 104);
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

