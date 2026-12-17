// Wi-Fi for web requests sent by the pad itself (key kind "Web request"): Home Assistant, Hue, Shelly, webhooks...
// The network and password come from CtrlWright Studio over USB and stay in this pad's flash (NVS).
// The radio is shared with Bluetooth; the ESP32-S3 time-slices the two, which needs Wi-Fi modem sleep (the default).
//
// A stored request looks like an HTTP message:
//   METHOD
//   URL
//   Header-Name: value        (any number of header lines)
//                             (an empty line)
//   body                      (the rest, sent as is)
// HTTPS is encrypted but the server's certificate is not checked (the pad has no certificate store).
#include "app.h"
#include "settings.h"
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

namespace
{
    char ssidBuf[33] = "";
    char passBuf[65] = "";
    bool started = false;
    uint32_t lastAttempt = 0;
    const uint32_t RETRY_MS = 30000;
    const uint16_t TIMEOUT_MS = 6000;

    void loadNetwork()
    {
        Preferences prefs;
        prefs.begin("cwwifi", true);
        prefs.getString("ssid", ssidBuf, sizeof(ssidBuf));
        prefs.getString("pass", passBuf, sizeof(passBuf));
        prefs.end();
    }

    void connectNow()
    {
        if (!ssidBuf[0])
            return;
        lastAttempt = millis();
        if (!started)
        {
            WiFi.mode(WIFI_STA);
            WiFi.setHostname("CtrlWright");
            WiFi.setAutoReconnect(true);
            started = true;
        }
        WiFi.begin(ssidBuf, passBuf);
    }

    void stop()
    {
        if (!started)
            return;
        WiFi.disconnect(true);
        WiFi.mode(WIFI_OFF);
        started = false;
    }

    // one line of `p` (up to '\n'), advancing p
    String line(const char *&p)
    {
        const char *end = strchr(p, '\n');
        String out = end ? String(p).substring(0, end - p) : String(p);
        p = end ? end + 1 : p + strlen(p);
        out.trim();
        return out;
    }
}

void wifi::begin()
{
    loadNetwork();
    if (settings::wifiEnabled && ssidBuf[0])
        connectNow();
}

void wifi::tick()
{
    if (!settings::wifiEnabled || !ssidBuf[0])
        return;
    if (!started || (WiFi.status() != WL_CONNECTED && millis() - lastAttempt > RETRY_MS))
        connectNow();
}

void wifi::setEnabled(bool on)
{
    settings::wifiEnabled = on ? 1 : 0;
    settings::save();
    if (on)
        connectNow();
    else
        stop();
}

bool wifi::configured()
{
    return ssidBuf[0] != '\0';
}

void wifi::setNetwork(const char *ssid, const char *password)
{
    strncpy(ssidBuf, ssid ? ssid : "", sizeof(ssidBuf) - 1);
    ssidBuf[sizeof(ssidBuf) - 1] = '\0';
    strncpy(passBuf, password ? password : "", sizeof(passBuf) - 1);
    passBuf[sizeof(passBuf) - 1] = '\0';
    Preferences prefs;
    prefs.begin("cwwifi", false);
    prefs.putString("ssid", ssidBuf);
    prefs.putString("pass", passBuf);
    prefs.end();
    stop();
    if (ssidBuf[0])
    {
        settings::wifiEnabled = 1;
        settings::save();
        connectNow();
    }
}

const char *wifi::ssid()
{
    return ssidBuf;
}

bool wifi::connected()
{
    return started && WiFi.status() == WL_CONNECTED;
}

String wifi::ip()
{
    return connected() ? WiFi.localIP().toString() : String();
}

int wifi::rssi()
{
    return connected() ? WiFi.RSSI() : 0;
}

int wifi::request(const char *spec)
{
    if (!connected())
        return -1;
    const char *p = spec;
    String method = line(p);
    String url = line(p);
    method.toUpperCase();
    if (method.isEmpty())
        method = "GET";
    if (!url.startsWith("http://") && !url.startsWith("https://"))
        return -2;

    HTTPClient http;
    http.setTimeout(TIMEOUT_MS);
    http.setConnectTimeout(TIMEOUT_MS);
    http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
    WiFiClientSecure secure;
    WiFiClient plain;
    bool ok;
    if (url.startsWith("https://"))
    {
        secure.setInsecure();
        ok = http.begin(secure, url);
    }
    else
    {
        ok = http.begin(plain, url);
    }
    if (!ok)
        return -3;
    http.setUserAgent("CtrlWright");
    while (*p)
    {
        String h = line(p);
        if (h.isEmpty())
            break;                          // the body follows
        int colon = h.indexOf(':');
        if (colon > 0)
        {
            String value = h.substring(colon + 1);
            value.trim();
            http.addHeader(h.substring(0, colon), value);
        }
    }
    String body(p);
    int status = http.sendRequest(method.c_str(), body);
    http.end();
    return status;
}
