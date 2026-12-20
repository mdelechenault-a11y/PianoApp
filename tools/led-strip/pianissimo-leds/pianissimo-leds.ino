// Pianissimo – ruban de LED au-dessus des touches, piloté par l'appli.
//
// Carte : ESP32-S3 (par ex. ESP32-S3-DevKitC-1). Ruban : WS2812B (144 LED/m conseillé).
// L'appli envoie les couleurs en Bluetooth (tablette ou PC) ou par le câble USB (USB MIDI).
//
// Arduino IDE : carte « ESP32S3 Dev Module », menu Outils > USB Mode : « USB-OTG (TinyUSB) ».
// Bibliothèque à installer : « Adafruit NeoPixel ». Voir tools/led-strip/README.md.

#include <Adafruit_NeoPixel.h>
#include <Preferences.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#if !ARDUINO_USB_MODE  // USB-OTG (TinyUSB) : la carte est aussi un appareil USB MIDI
#include "USB.h"
#include "USBMIDI.h"
#define WITH_USB_MIDI 1
USBMIDI MIDI;
#endif

// ---------- À adapter si besoin ----------
#define LED_PIN 4          // broche reliée à l'entrée DIN du ruban
#define MAX_LEDS 300       // longueur maximale gérée
#define DEFAULT_LEDS 176   // 88 touches x 2 LED (ruban 144 LED/m) ; réglable depuis l'appli
#define MAX_MA 2500        // courant maximal accordé au ruban (mA) : à garder sous l'alimentation
#define DEVICE_NAME "Pianissimo LED"
#define VERSION 1

// identifiants Bluetooth (les mêmes dans l'appli)
#define SERVICE_UUID "60b5809c-3fd9-4d68-815f-16fe619a569c"
#define RX_UUID "556b3184-02e3-4782-a4f7-12846e490f42"  // l'appli écrit ici
#define TX_UUID "69b9d063-a600-4995-9e03-f5a5f8eb50c5"  // réponses de la carte

// ---------- Protocole (identique en Bluetooth et en USB) ----------
// Une suite de commandes, tous les octets < 0x80 (en USB : dans un SysEx F0 7D 50 ... F7).
//   01 sH sL n r g b : allume n LED (1..127) à partir de la LED s (sH*128+sL), couleur r,g,b (0..127)
//   02               : tout éteindre
//   03 l             : luminosité générale (0..127)
//   04 nH nL         : nombre de LED du ruban (gardé en mémoire)
//   05               : « bonjour » -> la carte répond 05 version nH nL
//   06               : test (balayage arc-en-ciel)
enum { CMD_FILL = 1, CMD_CLEAR = 2, CMD_BRIGHT = 3, CMD_SETUP = 4, CMD_HELLO = 5, CMD_TEST = 6 };
static const uint8_t CMD_LEN[] = {1, 7, 1, 2, 3, 1, 1};

Adafruit_NeoPixel strip(MAX_LEDS, LED_PIN, NEO_GRB + NEO_KHZ800);
Preferences prefs;
uint8_t col[MAX_LEDS * 3];  // couleurs demandées (0..127)
uint16_t nLeds = DEFAULT_LEDS;
uint8_t bright = 64;
bool dirty = true;
uint32_t lastShow = 0;

// messages reçus en Bluetooth : copiés dans une file, traités dans loop()
struct Msg {
  uint8_t src;  // 0 Bluetooth, 1 USB
  uint16_t len;
  uint8_t d[244];
};
QueueHandle_t inbox;
BLECharacteristic *txChar = nullptr;
BLEServer *server = nullptr;
volatile bool bleConnected = false, bleJustConnected = false, bleJustDisconnected = false;

void reply(uint8_t src, const uint8_t *d, size_t n);

void render() {
  // luminosité générale, puis limite de courant (environ 20 mA par couleur à fond)
  uint32_t sum = 0;
  for (uint16_t i = 0; i < nLeds * 3; i++) sum += (uint32_t)col[i] * 2 * bright / 127;
  float k = 1.0f;
  float mA = sum * 20.0f / 255.0f + nLeds * 1.0f;
  if (mA > MAX_MA) k = (MAX_MA - nLeds * 1.0f) / (mA - nLeds * 1.0f);
  for (uint16_t i = 0; i < nLeds; i++) {
    uint8_t c[3];
    for (int j = 0; j < 3; j++) c[j] = (uint8_t)min(255.0f, col[i * 3 + j] * 2.0f * bright / 127.0f * k);
    strip.setPixelColor(i, c[0], c[1], c[2]);
  }
  strip.show();
  lastShow = millis();
  dirty = false;
}

void clearAll() {
  memset(col, 0, sizeof(col));
  dirty = true;
}

void setCount(uint16_t n) {
  n = constrain(n, 1, MAX_LEDS);
  if (n == nLeds) return;
  strip.clear();
  strip.show();
  nLeds = n;
  strip.updateLength(nLeds);
  prefs.putUShort("n", nLeds);
  clearAll();
}

// balayage arc-en-ciel puis extinction (test du câblage et de l'alimentation)
void sweep() {
  for (uint16_t i = 0; i < nLeds; i++) {
    strip.clear();
    uint32_t c = strip.ColorHSV((uint32_t)i * 65535 / nLeds, 255, 90);
    for (int k = -2; k <= 2; k++)
      if (i + k >= 0 && i + k < nLeds) strip.setPixelColor(i + k, c);
    strip.show();
    delay(6);
  }
  dirty = true;
}

void flashStart(uint8_t r, uint8_t g, uint8_t b) {
  for (int rep = 0; rep < 2; rep++) {
    for (int i = 0; i < 3 && i < nLeds; i++) strip.setPixelColor(i, r, g, b);
    strip.show();
    delay(120);
    strip.clear();
    strip.show();
    delay(120);
  }
  dirty = true;
}

void process(uint8_t src, const uint8_t *d, size_t n) {
  size_t i = 0;
  while (i < n) {
    uint8_t c = d[i];
    if (c == 0 || c >= sizeof(CMD_LEN) || i + CMD_LEN[c] > n) {
      i++;  // octet inconnu ou commande incomplète : ignoré
      continue;
    }
    const uint8_t *p = d + i;
    switch (c) {
      case CMD_FILL: {
        uint16_t s = (p[1] << 7) | p[2];
        for (uint16_t k = s; k < s + p[3] && k < nLeds; k++) {
          col[k * 3] = p[4];
          col[k * 3 + 1] = p[5];
          col[k * 3 + 2] = p[6];
        }
        dirty = true;
        break;
      }
      case CMD_CLEAR: clearAll(); break;
      case CMD_BRIGHT:
        bright = p[1];
        prefs.putUChar("b", bright);
        dirty = true;
        break;
      case CMD_SETUP: setCount((p[1] << 7) | p[2]); break;
      case CMD_HELLO: {
        uint8_t r[4] = {CMD_HELLO, VERSION, (uint8_t)(nLeds >> 7), (uint8_t)(nLeds & 127)};
        reply(src, r, 4);
        break;
      }
      case CMD_TEST: sweep(); break;
    }
    i += CMD_LEN[c];
  }
}

// ---------- Bluetooth ----------
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer *s) override {
    bleConnected = true;
    bleJustConnected = true;
  }
  void onDisconnect(BLEServer *s) override {
    bleConnected = false;
    bleJustDisconnected = true;
  }
};
class RxCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *ch) override {
    static Msg m;
    size_t n = ch->getLength();
    if (!n) return;
    m.src = 0;
    m.len = min(n, sizeof(m.d));
    memcpy(m.d, ch->getData(), m.len);
    xQueueSend(inbox, &m, 0);
  }
};

void setupBle() {
  BLEDevice::init(DEVICE_NAME);
  BLEDevice::setMTU(247);
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCB());
  BLEService *svc = server->createService(SERVICE_UUID);
  BLECharacteristic *rx = svc->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCB());
  txChar = svc->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_READ);
  txChar->addDescriptor(new BLE2902());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
}

// ---------- USB MIDI ----------
#ifdef WITH_USB_MIDI
uint8_t sx[600];
size_t sxLen = 0;
bool inSx = false;
void sysexByte(uint8_t b) {
  if (b == 0xF0) {
    inSx = true;
    sxLen = 0;
  } else if (b == 0xF7) {
    // en-tête attendu : 7D (usage non commercial) 50 (« P »)
    if (inSx && sxLen >= 2 && sx[0] == 0x7D && sx[1] == 0x50) process(1, sx + 2, sxLen - 2);
    inSx = false;
  } else if (inSx) {
    if (b >= 0x80) inSx = false;  // message interrompu
    else if (sxLen < sizeof(sx)) sx[sxLen++] = b;
  }
}
void pollUsb() {
  midiEventPacket_t p;
  while (MIDI.readPacket(&p)) {
    uint8_t cin = p.header & 0x0F;
    if (cin == 0x4 || cin == 0x7) {  // SysEx : début/suite, ou fin avec 3 octets
      sysexByte(p.byte1);
      sysexByte(p.byte2);
      sysexByte(p.byte3);
    } else if (cin == 0x5) sysexByte(p.byte1);  // fin avec 1 octet
    else if (cin == 0x6) {                      // fin avec 2 octets
      sysexByte(p.byte1);
      sysexByte(p.byte2);
    }
  }
}
void usbSysex(const uint8_t *d, size_t n) {
  uint8_t b[64];
  size_t k = 0;
  b[k++] = 0xF0;
  b[k++] = 0x7D;
  b[k++] = 0x50;
  for (size_t i = 0; i < n && k < sizeof(b) - 1; i++) b[k++] = d[i];
  b[k++] = 0xF7;
  // découpage en paquets USB MIDI de 3 octets
  for (size_t i = 0; i < k; i += 3) {
    size_t r = k - i;
    midiEventPacket_t p = {0, 0, 0, 0};
    if (r > 3) p.header = 0x04;
    else p.header = r == 3 ? 0x07 : r == 2 ? 0x06 : 0x05;
    p.byte1 = b[i];
    if (r > 1) p.byte2 = b[i + 1];
    if (r > 2) p.byte3 = b[i + 2];
    MIDI.writePacket(&p);
  }
}
#endif

void reply(uint8_t src, const uint8_t *d, size_t n) {
  if (src == 0) {
    if (txChar && bleConnected) {
      txChar->setValue((uint8_t *)d, n);
      txChar->notify();
    }
  }
#ifdef WITH_USB_MIDI
  else usbSysex(d, n);
#endif
}

void setup() {
  prefs.begin("pianissimo", false);
  nLeds = constrain(prefs.getUShort("n", DEFAULT_LEDS), 1, MAX_LEDS);
  bright = prefs.getUChar("b", 64);
  strip.begin();
  strip.updateLength(nLeds);
  strip.clear();
  strip.show();
  inbox = xQueueCreate(24, sizeof(Msg));
#ifdef WITH_USB_MIDI
  USB.productName(DEVICE_NAME);
  MIDI.begin();
  USB.begin();
#endif
  setupBle();
  sweep();  // au démarrage : le ruban fonctionne
  clearAll();
}

void loop() {
  static Msg m;
  while (xQueueReceive(inbox, &m, 0) == pdTRUE) process(m.src, m.d, m.len);
#ifdef WITH_USB_MIDI
  pollUsb();
#endif
  if (bleJustConnected) {
    bleJustConnected = false;
    flashStart(0, 90, 20);  // vert : appli connectée
  }
  if (bleJustDisconnected) {
    bleJustDisconnected = false;
    clearAll();
    delay(200);
    BLEDevice::startAdvertising();  // prêt pour la prochaine connexion
  }
  // affichage au plus toutes les 4 ms (l'envoi au ruban prend ~5 ms pour 176 LED)
  if (dirty && millis() - lastShow >= 4) render();
  delay(1);
}
