export interface CircuitPinMapping {
  component: string;
  componentPin: string;
  esp32Pin: string;
  wireColor: string;
  notes: string;
}

export const ESP32_CIRCUIT_WIRING: CircuitPinMapping[] = [
  {
    component: '16×2 LCD (I2C Module)',
    componentPin: 'VCC',
    esp32Pin: 'VIN (5V)',
    wireColor: 'Red',
    notes: 'Powers LCD backlight and HD44780 controller (use 5V VIN from USB power)',
  },
  {
    component: '16×2 LCD (I2C Module)',
    componentPin: 'GND',
    esp32Pin: 'GND',
    wireColor: 'Black',
    notes: 'Common ground rail on breadboard',
  },
  {
    component: '16×2 LCD (I2C Module)',
    componentPin: 'SDA',
    esp32Pin: 'GPIO 21',
    wireColor: 'Yellow',
    notes: 'Default ESP32 I2C Data line (address typically 0x27 or 0x3F)',
  },
  {
    component: '16×2 LCD (I2C Module)',
    componentPin: 'SCL',
    esp32Pin: 'GPIO 22',
    wireColor: 'Orange',
    notes: 'Default ESP32 I2C Clock line',
  },
  {
    component: 'Active Piezo Buzzer',
    componentPin: '+ (Positive)',
    esp32Pin: 'GPIO 18',
    wireColor: 'Blue',
    notes: 'Triggers 2 short beeps whenever a new token is called (use 100Ω resistor if passive)',
  },
  {
    component: 'Active Piezo Buzzer',
    componentPin: '- (Negative)',
    esp32Pin: 'GND',
    wireColor: 'Black',
    notes: 'Common ground rail on breadboard',
  },
  {
    component: 'Tactile Push Button (NEXT CALL)',
    componentPin: 'Leg A',
    esp32Pin: 'GPIO 19',
    wireColor: 'Green',
    notes: 'Configured with INPUT_PULLUP; active LOW when pressed to trigger NEXT CALL',
  },
  {
    component: 'Tactile Push Button (NEXT CALL)',
    componentPin: 'Leg B',
    esp32Pin: 'GND',
    wireColor: 'Black',
    notes: 'Connects GPIO 19 to GND on button press (software debounced 250ms)',
  },
];

export function generateEsp32ArduinoCode(params: {
  serverBaseUrl: string;
  deviceId: string;
  doctorId: string;
}): string {
  const cleanBase = params.serverBaseUrl.replace(/\/+$/, '');
  return `/*
 * MedQueue Hospital System — ESP32 Smart Queue Display & Buzzer Firmware
 * Hardware: ESP32 DevKit v1 + 16x2 I2C LCD (0x27) + Active Buzzer + Push Button
 *
 * SECURITY NOTICE:
 * - Never store Firebase Admin credentials or SMS API keys in ESP32 firmware.
 * - Authenticate only with your server's scoped ESP32_DEVICE_KEY via HTTPS.
 *
 * Required Arduino IDE Libraries:
 * 1. LiquidCrystal I2C by Frank de Brabander
 * 2. ArduinoJson (v7+) by Benoit Blanchon
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoJson.h>

// ===================== CONFIGURATION =====================
const char* WIFI_SSID        = "YOUR_HOSPITAL_WIFI_SSID";
const char* WIFI_PASSWORD    = "YOUR_HOSPITAL_WIFI_PASSWORD";

const char* SERVER_BASE_URL  = "${cleanBase}";
const char* DEVICE_ID        = "${params.deviceId}";
const char* DOCTOR_ID        = "${params.doctorId}";
const char* ESP32_DEVICE_KEY = "SET_MATCHING_ESP32_DEVICE_KEY_FROM_SERVER_ENV";

// Pin Definitions
const int PIN_BUZZER         = 18;
const int PIN_NEXT_BUTTON    = 19;
const int LCD_I2C_ADDRESS    = 0x27; // Change to 0x3F if your I2C scanner reports 0x3F

// Timing Constants
const unsigned long POLL_INTERVAL_MS    = 3000; // Poll every 3 seconds
const unsigned long DEBOUNCE_DELAY_MS   = 350;

LiquidCrystal_I2C lcd(LCD_I2C_ADDRESS, 16, 2);

String lastToken           = "---";
long   lastBuzzerSequence  = -1;
int    lastWaitingCount    = 0;
String roomLabel           = "OPD";

unsigned long lastPollMs   = 0;
unsigned long lastBtnMs    = 0;

void ringBuzzer(int beeps) {
  for (int i = 0; i < beeps; i++) {
    digitalWrite(PIN_BUZZER, HIGH);
    delay(180);
    digitalWrite(PIN_BUZZER, LOW);
    if (i < beeps - 1) delay(120);
  }
}

void renderLcd(const String& line1, const String& line2) {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(line1.substring(0, 16));
  lcd.setCursor(0, 1);
  lcd.print(line2.substring(0, 16));
}

void renderQueueScreen() {
  String top = "NOW: " + lastToken;
  String bottom = roomLabel.substring(0, 7) + " WAIT:" + String(lastWaitingCount);
  renderLcd(top, bottom);
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;

  renderLcd("MedQueue IoT", "Connecting WiFi");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    renderLcd("WiFi Connected", WiFi.localIP().toString());
    ringBuzzer(1);
    delay(1200);
    renderQueueScreen();
  } else {
    renderLcd("WiFi Failed", "Retrying...");
  }
}

void pollQueueStatus() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWifi();
    return;
  }

  String url = String(SERVER_BASE_URL) +
               "/api/esp32/status?deviceId=" + String(DEVICE_ID) +
               "&doctorId=" + String(DOCTOR_ID) +
               "&rssi=" + String(WiFi.RSSI()) +
               "&fw=1.0.0";

  HTTPClient http;
  WiFiClientSecure secureClient;
  bool isHttps = url.startsWith("https://");

  if (isHttps) {
    // For production deployments, pin your root CA certificate with secureClient.setCACert(ROOT_CA)
    secureClient.setInsecure();
    http.begin(secureClient, url);
  } else {
    http.begin(url);
  }

  http.addHeader("X-Device-Key", ESP32_DEVICE_KEY);
  http.setTimeout(6000);

  int httpCode = http.GET();
  if (httpCode == 200) {
    String payload = http.getString();
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, payload);

    if (!err) {
      String currentToken = doc["currentToken"] | "---";
      int waitingCount    = doc["waitingCount"] | 0;
      long buzzerSeq      = doc["buzzerSequence"] | 0;
      roomLabel           = doc["roomNumber"] | "OPD";

      bool tokenChanged   = (currentToken != lastToken) || (waitingCount != lastWaitingCount);
      bool shouldBuzz     = (lastBuzzerSequence != -1 && buzzerSeq > lastBuzzerSequence);

      lastToken           = currentToken;
      lastWaitingCount    = waitingCount;
      lastBuzzerSequence  = buzzerSeq;

      if (tokenChanged) {
        renderQueueScreen();
      }
      if (shouldBuzz) {
        ringBuzzer(2);
      }
    }
  } else if (httpCode == 401) {
    renderLcd("Auth Error 401", "Check Device Key");
  }
  http.end();
}

void triggerHardwareNextCall() {
  if (WiFi.status() != WL_CONNECTED) return;

  renderLcd("Calling Next...", "Please Wait");

  String url = String(SERVER_BASE_URL) + "/api/esp32/next-call";
  HTTPClient http;
  WiFiClientSecure secureClient;

  if (url.startsWith("https://")) {
    secureClient.setInsecure();
    http.begin(secureClient, url);
  } else {
    http.begin(url);
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", ESP32_DEVICE_KEY);
  http.setTimeout(6000);

  String body = "{\\"deviceId\\":\\"" + String(DEVICE_ID) +
                "\\",\\"doctorId\\":\\"" + String(DOCTOR_ID) + "\\"}";

  int httpCode = http.POST(body);
  if (httpCode == 200) {
    String payload = http.getString();
    JsonDocument doc;
    if (!deserializeJson(doc, payload)) {
      lastToken          = doc["currentToken"] | "---";
      lastWaitingCount   = doc["waitingCount"] | 0;
      lastBuzzerSequence = doc["buzzerSequence"] | lastBuzzerSequence;
      renderQueueScreen();
      ringBuzzer(2);
    }
  } else {
    renderLcd("Next Call Err", "HTTP " + String(httpCode));
    delay(1200);
    renderQueueScreen();
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_NEXT_BUTTON, INPUT_PULLUP);

  Wire.begin(21, 22);
  lcd.init();
  lcd.backlight();

  renderLcd("MedQueue System", "Booting ESP32...");
  delay(800);
  connectWifi();
  pollQueueStatus();
}

void loop() {
  unsigned long now = millis();

  // Check physical NEXT CALL push button (active LOW)
  if (digitalRead(PIN_NEXT_BUTTON) == LOW && (now - lastBtnMs > DEBOUNCE_DELAY_MS)) {
    lastBtnMs = now;
    triggerHardwareNextCall();
    lastPollMs = now;
  }

  // Periodic polling & heartbeat to backend
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    pollQueueStatus();
  }
}
`;
}
