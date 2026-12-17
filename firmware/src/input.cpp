#include "input.h"
#include "config.h"

namespace
{
    // ---- encoder: full quadrature decode in an interrupt, so no step is lost while the display draws
    volatile int32_t encCount = 0;
    volatile uint8_t encState = 0;
    const int8_t QDEC[16] = {0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0};
    int32_t encTaken = 0;

    void IRAM_ATTR encoderIsr()
    {
        uint8_t now = (uint8_t)((digitalRead(pins::ENC_A) << 1) | digitalRead(pins::ENC_B));
        encState = (uint8_t)(((encState << 2) | now) & 0x0F);
        encCount += QDEC[encState];
    }

    // ---- matrix
    bool keyDown[9] = {};
    uint8_t keyCounter[9] = {};
    uint8_t queue[16];
    uint8_t qHead = 0, qTail = 0;
    uint32_t lastScanMs = 0;

    void pushKey(uint8_t index)
    {
        uint8_t next = (uint8_t)((qHead + 1) % sizeof(queue));
        if (next != qTail)
        {
            queue[qHead] = index;
            qHead = next;
        }
    }

    void scanMatrix()
    {
        for (uint8_t r = 0; r < 3; r++)
        {
            pinMode(pins::ROW[r], OUTPUT);
            digitalWrite(pins::ROW[r], LOW);
            delayMicroseconds(30);
            for (uint8_t c = 0; c < 3; c++)
            {
                uint8_t i = (uint8_t)(r * 3 + c);
                bool raw = digitalRead(pins::COL[c]) == LOW;
                if (raw == keyDown[i])
                {
                    keyCounter[i] = 0;
                }
                else if (++keyCounter[i] >= KEY_DEBOUNCE_MS)
                {
                    keyDown[i] = raw;
                    keyCounter[i] = 0;
                    if (raw)
                        pushKey(i);
                }
            }
            pinMode(pins::ROW[r], INPUT);            // idle rows float, so pressed keys cannot fight each other
        }
    }

    // ---- button
    bool btnDown = false;
    uint8_t btnCounter = 0;
    uint32_t btnDownMs = 0;
    bool btnLongSent = false, btnVeryLongSent = false;
    input::Button btnPending = input::Button::None;

    void scanButton(uint32_t now)
    {
        bool raw = digitalRead(pins::ENC_SW) == LOW;
        if (raw == btnDown)
        {
            btnCounter = 0;
        }
        else if (++btnCounter >= BTN_DEBOUNCE_MS)
        {
            btnCounter = 0;
            btnDown = raw;
            if (raw)
            {
                btnDownMs = now;
                btnLongSent = btnVeryLongSent = false;
            }
            else if (!btnLongSent)
            {
                btnPending = input::Button::Click;
            }
        }
        if (btnDown)
        {
            uint32_t held = now - btnDownMs;
            if (!btnLongSent && held >= BTN_LONG_MS)
            {
                btnLongSent = true;
                btnPending = input::Button::Long;
            }
            else if (!btnVeryLongSent && held >= BTN_VERY_LONG_MS)
            {
                btnVeryLongSent = true;
                btnPending = input::Button::VeryLong;
            }
        }
    }
}

void input::begin()
{
    for (uint8_t c = 0; c < 3; c++)
        pinMode(pins::COL[c], INPUT_PULLUP);
    for (uint8_t r = 0; r < 3; r++)
        pinMode(pins::ROW[r], INPUT);

    pinMode(pins::ENC_A, INPUT_PULLUP);
    pinMode(pins::ENC_B, INPUT_PULLUP);
    pinMode(pins::ENC_SW, INPUT_PULLUP);
    uint8_t now = (uint8_t)((digitalRead(pins::ENC_A) << 1) | digitalRead(pins::ENC_B));
    encState = now;
    attachInterrupt(digitalPinToInterrupt(pins::ENC_A), encoderIsr, CHANGE);
    attachInterrupt(digitalPinToInterrupt(pins::ENC_B), encoderIsr, CHANGE);
}

void input::poll()
{
    uint32_t now = millis();
    if (now == lastScanMs)
        return;
    lastScanMs = now;
    scanMatrix();
    scanButton(now);
}

bool input::nextKeyPress(uint8_t &index)
{
    if (qHead == qTail)
        return false;
    index = queue[qTail];
    qTail = (uint8_t)((qTail + 1) % sizeof(queue));
    return true;
}

int input::encoderDelta()
{
    noInterrupts();
    int32_t count = encCount;
    interrupts();
    // an EC11 produces 4 quadrature edges per detent
    int32_t detents = (count - encTaken) / 4;
    encTaken += detents * 4;
    return ENC_REVERSE ? -detents : detents;
}

input::Button input::buttonEvent()
{
    Button e = btnPending;
    btnPending = Button::None;
    return e;
}

bool input::keyHeld(uint8_t index)
{
    return index < 9 && keyDown[index];
}

bool input::buttonHeld()
{
    return btnDown;
}

void input::buttonUsed()
{
    if (!btnDown)
        return;
    btnLongSent = btnVeryLongSent = true;   // nothing more from this press: no Long, no Click on release
    if (btnPending == Button::Long || btnPending == Button::Click)
        btnPending = Button::None;
}

bool input::anythingHeld()
{
    if (btnDown)
        return true;
    for (bool d : keyDown)
        if (d)
            return true;
    return false;
}
