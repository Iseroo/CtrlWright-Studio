#include "settings.h"
#include <Preferences.h>
#include <sys/time.h>
#include <time.h>

uint8_t settings::knobMode = settings::KNOB_PAGES;
uint8_t settings::infoMode = settings::INFO_CLOCK;
uint8_t settings::language = settings::LANG_EN;
uint8_t settings::brightness = 100;
uint8_t settings::dimIndex = 2;
uint8_t settings::homePage = 0;
uint8_t settings::bleEnabled = 1;
uint8_t settings::autoLockIndex = 0;

namespace
{
    const uint16_t DIM_MINUTES[settings::DIM_CHOICES] = {0, 1, 3, 10};
    const uint8_t BRIGHT_LEVELS[settings::BRIGHT_CHOICES] = {25, 50, 75, 100};
    const uint16_t AUTOLOCK_MINUTES[settings::AUTOLOCK_CHOICES] = {0, 1, 5, 15, 30};

    bool clockSet = false;

    char mediaText[128] = "";
    uint32_t mediaAtMs = 0;
    const uint32_t MEDIA_STALE_MS = 30000;      // the PC app repeats the text every 10 s while it is connected
}

void settings::begin()
{
    Preferences prefs;
    prefs.begin("ctrlwright", true);
    knobMode = prefs.getUChar("knob", KNOB_PAGES);
    infoMode = prefs.getUChar("info", INFO_CLOCK);
    language = prefs.getUChar("lang", LANG_EN);
    brightness = prefs.getUChar("bright", 100);
    dimIndex = prefs.getUChar("dim", 2);
    homePage = prefs.getUChar("home", 0);
    bleEnabled = prefs.getUChar("ble", 1) ? 1 : 0;
    autoLockIndex = prefs.getUChar("alock", 0);
    prefs.end();
    if (homePage > 2)
        homePage = 0;
    if (knobMode >= KNOB_MODE_COUNT)
        knobMode = KNOB_PAGES;
    if (infoMode >= INFO_MODE_COUNT)
        infoMode = INFO_CLOCK;
    if (language >= LANG_COUNT)
        language = LANG_EN;
    if (brightness < 10 || brightness > 100)
        brightness = 100;
    if (dimIndex >= DIM_CHOICES)
        dimIndex = 2;
    if (autoLockIndex >= AUTOLOCK_CHOICES)
        autoLockIndex = 0;
}

void settings::save()
{
    Preferences prefs;
    prefs.begin("ctrlwright", false);
    prefs.putUChar("knob", knobMode);
    prefs.putUChar("info", infoMode);
    prefs.putUChar("lang", language);
    prefs.putUChar("bright", brightness);
    prefs.putUChar("dim", dimIndex);
    prefs.putUChar("home", homePage);
    prefs.putUChar("ble", bleEnabled);
    prefs.putUChar("alock", autoLockIndex);
    prefs.end();
}

uint16_t settings::dimMinutes(int index) { return DIM_MINUTES[constrain(index, 0, DIM_CHOICES - 1)]; }
uint32_t settings::dimAfterMs() { return (uint32_t)DIM_MINUTES[dimIndex] * 60UL * 1000UL; }
uint8_t settings::brightnessChoice(int index) { return BRIGHT_LEVELS[constrain(index, 0, BRIGHT_CHOICES - 1)]; }
uint16_t settings::autoLockMinutes(int index) { return AUTOLOCK_MINUTES[constrain(index, 0, AUTOLOCK_CHOICES - 1)]; }

// ---------------------------------------------------------------- clock
// The system clock holds local time directly (no time zone), so gmtime() gives what the PC shows.
void wallclock::setEpoch(uint32_t localSeconds)
{
    struct timeval tv = {(time_t)localSeconds, 0};
    settimeofday(&tv, nullptr);
    clockSet = true;
}

void wallclock::setTime(int hour, int minute)
{
    time_t now = clockSet ? time(nullptr) : 1767225600;      // 2026-01-01 if the date is unknown
    struct tm t;
    gmtime_r(&now, &t);
    time_t midnight = now - (t.tm_hour * 3600 + t.tm_min * 60 + t.tm_sec);
    setEpoch((uint32_t)(midnight + constrain(hour, 0, 23) * 3600 + constrain(minute, 0, 59) * 60));
}

bool wallclock::valid() { return clockSet; }

void wallclock::get(int &hour, int &minute)
{
    time_t now = time(nullptr);
    struct tm t;
    gmtime_r(&now, &t);
    hour = t.tm_hour;
    minute = t.tm_min;
}

void wallclock::getDate(int &year, int &month, int &day)
{
    time_t now = time(nullptr);
    struct tm t;
    gmtime_r(&now, &t);
    year = t.tm_year + 1900;
    month = t.tm_mon + 1;
    day = t.tm_mday;
}

// ---------------------------------------------------------------- now playing
void nowplaying::set(const char *text)
{
    if (!text)
        text = "";
    size_t n = strlen(text);
    if (n > sizeof(mediaText) - 1)
    {
        // cut on a character boundary: never leave half of a multi-byte (UTF-8) character
        n = sizeof(mediaText) - 1;
        while (n > 0 && ((uint8_t)text[n] & 0xC0) == 0x80)
            n--;
    }
    memcpy(mediaText, text, n);
    mediaText[n] = '\0';
    mediaAtMs = millis();
}

const char *nowplaying::get()
{
    if (mediaText[0] && millis() - mediaAtMs > MEDIA_STALE_MS)
        mediaText[0] = '\0';
    return mediaText;
}

// ---------------------------------------------------------------- texts
namespace
{
    const char *const TEXTS[settings::LANG_COUNT][S_COUNT] = {
        // English
        {"Settings", "Back", "Profile", "Top bar", "Send keys via", "Knob turns", "Brightness", "Dim screen", "Clock",
         "Language", "Bluetooth",
         "Auto", "USB",
         "Pages", "Volume", "Select key",
         "Never", "%d min",
         "Clock", "Date", "Now playing", "Profile name", "Nothing",
         "Forget pairings", "Cancel", "Done",
         "Hours", "Minutes", "not set",
         "Not connected", "Page %d",
         "Home page", "On", "Off", "Pair this device?", "Press: yes   Hold: no",
         "Updating firmware", "Do not unplug", "Update failed",
         "Lock now", "Auto-lock", "Locked", "Enter PIN", "Wrong PIN", "Wait %d s", "Locked with the PC", "Set a PIN in the app",
         "Volume %d%%", "Muted", "Volume +", "Volume -",
         "Menu keys", "About", "Key %d", "Up", "Down", "Value -", "Value +", "OK", "Close menu", "First item", "Last item", "Knob turn", "Knob press", "Knob hold", "Move", "Firmware", "Needs app", "Connected", "BT signal", "Chip temp.", "Running for", "Free memory", "Storage", "BT address"},
        // Magyar
        {"Beállítások", "Vissza", "Profil", "Felső sáv", "Kapcsolat", "Tekerőgomb", "Fényerő", "Halványítás", "Óra",
         "Nyelv", "Bluetooth",
         "Auto", "USB",
         "Oldalak", "Hangerő", "Kijelölés",
         "Soha", "%d perc",
         "Óra", "Dátum", "Most szól", "Profil neve", "Semmi",
         "Párosítások törlése", "Mégse", "Kész",
         "Óra", "Perc", "nincs beállítva",
         "Nincs kapcsolat", "%d. oldal",
         "Kezdőoldal", "Be", "Ki", "Párosítás?", "Nyomás: igen   Tartás: nem",
         "Frissítés", "Ne húzd ki", "Sikertelen frissítés",
         "Zárolás most", "Automatikus zár", "Zárolva", "Add meg a PIN-t", "Hibás PIN", "Várj %d mp-et", "A géppel együtt zárolva", "Állíts be PIN-t az appban",
         "Hangerő %d%%", "Némítva", "Hangerő +", "Hangerő -",
         "Gombok a menüben", "Eszköz adatai", "%d. gomb", "Fel", "Le", "Érték -", "Érték +", "OK", "Menü bezárása", "Első elem", "Utolsó elem", "Tekerés", "Gombnyomás", "Gomb tartása", "Mozgás", "Firmware", "Szükséges app", "Csatlakozva", "BT jelerősség", "Chip hőfok", "Üzemidő", "Szabad memória", "Tárhely", "BT cím"},
        // Deutsch
        {"Einstellungen", "Zurück", "Profil", "Kopfzeile", "Senden über", "Drehknopf", "Helligkeit", "Abdunkeln", "Uhr",
         "Sprache", "Bluetooth",
         "Auto", "USB",
         "Seiten", "Lautstärke", "Auswahl",
         "Nie", "%d Min.",
         "Uhr", "Datum", "Aktueller Titel", "Profilname", "Nichts",
         "Kopplungen löschen", "Abbrechen", "Fertig",
         "Stunden", "Minuten", "nicht gestellt",
         "Nicht verbunden", "Seite %d",
         "Startseite", "Ein", "Aus", "Gerät koppeln?", "Drücken: ja   Halten: nein",
         "Firmware-Update", "Nicht abstecken", "Update fehlgeschlagen",
         "Jetzt sperren", "Auto-Sperre", "Gesperrt", "PIN eingeben", "Falsche PIN", "Warte %d s", "Mit dem PC gesperrt", "PIN in der App festlegen",
         "Lautstärke %d%%", "Stumm", "Lauter", "Leiser",
         "Menütasten", "Geräteinfo", "Taste %d", "Hoch", "Runter", "Wert -", "Wert +", "OK", "Menü schließen", "Erster Eintrag", "Letzter Eintrag", "Knopf drehen", "Knopf drücken", "Knopf halten", "Bewegen", "Firmware", "Benötigte App", "Verbunden", "BT-Signal", "Chiptemp.", "Laufzeit", "Freier Speicher", "Speicher", "BT-Adresse"},
        // Español
        {"Ajustes", "Atrás", "Perfil", "Barra superior", "Enviar por", "Rueda", "Brillo", "Atenuar", "Reloj",
         "Idioma", "Bluetooth",
         "Auto", "USB",
         "Páginas", "Volumen", "Selección",
         "Nunca", "%d min",
         "Reloj", "Fecha", "Reproduciendo", "Nombre del perfil", "Nada",
         "Olvidar emparejados", "Cancelar", "Hecho",
         "Horas", "Minutos", "sin ajustar",
         "Sin conexión", "Página %d",
         "Página inicial", "Sí", "No", "¿Emparejar?", "Pulsar: sí   Mantener: no",
         "Actualizando", "No desconectar", "Error al actualizar",
         "Bloquear ahora", "Bloqueo auto", "Bloqueado", "Introduce el PIN", "PIN incorrecto", "Espera %d s", "Bloqueado con el PC", "Pon un PIN en la app",
         "Volumen %d%%", "Silencio", "Volumen +", "Volumen -",
         "Teclas del menú", "Información", "Tecla %d", "Arriba", "Abajo", "Valor -", "Valor +", "OK", "Cerrar menú", "Primer elemento", "Último elemento", "Girar rueda", "Pulsar rueda", "Mantener rueda", "Mover", "Firmware", "App necesaria", "Conectado", "Señal BT", "Temp. del chip", "Encendido", "Memoria libre", "Almacenamiento", "Dirección BT"},
        // Français
        {"Réglages", "Retour", "Profil", "Barre du haut", "Envoi par", "Molette", "Luminosité", "Veille écran", "Horloge",
         "Langue", "Bluetooth",
         "Auto", "USB",
         "Pages", "Volume", "Sélection",
         "Jamais", "%d min",
         "Horloge", "Date", "Lecture en cours", "Nom du profil", "Rien",
         "Oublier les appareils", "Annuler", "Terminé",
         "Heures", "Minutes", "non réglée",
         "Non connecté", "Page %d",
         "Page d'accueil", "Oui", "Non", "Associer ?", "Appui : oui   Long : non",
         "Mise à jour", "Ne pas débrancher", "Échec de la mise à jour",
         "Verrouiller", "Verrou auto", "Verrouillé", "Saisir le PIN", "PIN incorrect", "Attendre %d s", "Verrouillé avec le PC", "Définir un PIN dans l'app",
         "Volume %d%%", "Muet", "Volume +", "Volume -",
         "Touches du menu", "Infos appareil", "Touche %d", "Haut", "Bas", "Valeur -", "Valeur +", "OK", "Fermer le menu", "Premier élément", "Dernier élément", "Tourner molette", "Appui molette", "Maintenir molette", "Déplacer", "Firmware", "App requise", "Connecté", "Signal BT", "Temp. de la puce", "Allumé depuis", "Mémoire libre", "Stockage", "Adresse BT"},
    };
    const char *const LANG_NAMES[settings::LANG_COUNT] = {"English", "Magyar", "Deutsch", "Español", "Français"};
}

const char *tr(StrId id)
{
    return TEXTS[settings::language < settings::LANG_COUNT ? settings::language : 0][id];
}

const char *languageName(int language)
{
    return LANG_NAMES[constrain(language, 0, settings::LANG_COUNT - 1)];
}
