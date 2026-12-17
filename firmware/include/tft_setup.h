// TFT_eSPI configuration for the GMT130 (ST7789, 240x240, no CS pin) on the rev 1.0 PCB.
// Force-included into every source file by platformio.ini.
#ifndef CTRLWRIGHT_TFT_SETUP_H
#define CTRLWRIGHT_TFT_SETUP_H

#define ST7789_DRIVER
#define TFT_WIDTH   240
#define TFT_HEIGHT  240
#define CGRAM_OFFSET
#define TFT_INVERSION_ON

#define TFT_MOSI    10      // SDA
#define TFT_SCLK     9      // SCK
#define TFT_DC      12
#define TFT_RST     11      // RES
#define TFT_CS      -1      // module has no CS, it is tied low on the display
#define TFT_MISO    -1
#define TOUCH_CS    -1
// The backlight (GPIO13) is driven by the firmware with PWM, so TFT_BL is deliberately not defined.

#define USE_HSPI_PORT               // required on the ESP32-S3 with this Arduino core
#define SPI_FREQUENCY  40000000     // drop to 20000000 if the picture shows glitches

#define LOAD_GLCD
#define LOAD_FONT7                  // seven-segment digits for the sleep clock
#define SMOOTH_FONT

#endif
