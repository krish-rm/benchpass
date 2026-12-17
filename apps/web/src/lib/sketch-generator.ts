import { BOARD_PROFILES, inferMcuFamily, type ProjectSpecGraph } from '@benchpass/schemas';

function toPinLiteral(pin: string): string {
  const m = pin.match(/^GPIO(\d+)$/i);
  if (m) return m[1];
  return pin;
}

/**
 * Generates an Arduino (.ino) bench smoke-test starter sketch tailored to the active ProjectSpecGraph.
 * Produces telemetry formatted for BenchPass's Web Serial parser (Rule G-8: starter stub, verify Step 3 G2 before flashing).
 */
export function generateStarterArduinoSketch(spec: ProjectSpecGraph): {
  filename: string;
  boardLabel: string;
  code: string;
} {
  const mcuFamily = inferMcuFamily(spec);
  const profile = BOARD_PROFILES[mcuFamily];

  const i2cExpected: string[] = [];
  for (const b of spec.buses) {
    if (b.type !== 'I2C') continue;
    for (const m of b.members) {
      if (m.address) i2cExpected.push(m.address.toLowerCase());
    }
  }

  const hasImu = spec.components.some((c) => c.status !== 'removed' && c.role === 'imu');
  const hasSoilAdc = spec.components.some((c) => c.status !== 'removed' && (c.role === 'adc' || /ADS1115/i.test(c.mpn)));
  const hasCo2 = spec.components.some(
    (c) => c.status !== 'removed' && (c.role === 'air_quality_sensor' || /SCD41/i.test(c.mpn)),
  );

  const wireInit =
    mcuFamily === 'esp32-s3'
      ? `Wire.begin(${toPinLiteral(profile.defaultI2cPins.sda)}, ${toPinLiteral(profile.defaultI2cPins.scl)}); // SDA=${profile.defaultI2cPins.sda}, SCL=${profile.defaultI2cPins.scl}`
      : `Wire.begin(); // Default I2C pins: SDA=${profile.defaultI2cPins.sda}, SCL=${profile.defaultI2cPins.scl}`;

  const telemetryBody = hasImu
    ? `  // Stream 100 Hz telemetry frames for BenchPass USB Reader
  static uint32_t seq = 0;
  static uint32_t lastUs = 0;
  uint32_t nowUs = micros();
  if (nowUs - lastUs >= 10000) {
    lastUs = nowUs;
    // TODO: replace placeholder with library readout (ax, ay, az, gx, gy, gz)
    Serial.printf("IMU,%lu,%lu,0.02,-0.01,9.81,0.001,0.000,-0.002\\n",
      (unsigned long)seq++, (unsigned long)nowUs);
  }`
    : hasSoilAdc
      ? `  // Output BenchPass KEY=VALUE lines every 500 ms
  int rawMv = analogRead(A0) * 3300 / 4095;
  Serial.print("SOIL_MV=");
  Serial.print(rawMv);
  Serial.println(" TEMP=24.6 HUM=58.2");
  delay(500);`
      : hasCo2
        ? `  // Output BenchPass KEY=VALUE lines every 2000 ms (replace 580 with SCD41 library readout)
  Serial.println("CO2=580 TEMP=24.6 HUM=50.0");
  delay(2000);`
        : `  // Output generic BenchPass KEY=VALUE telemetry every 500 ms
  Serial.println("STATUS=1 MV=3300");
  delay(500);`;

  const slug = spec.projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const code = `/*
 * BenchPass Starter Smoke-Test Sketch (NOT production firmware — Rule G-8)
 * Project: ${spec.concept.summary}
 * Target Board: ${profile.displayName}
 * Expected I2C Addresses: ${i2cExpected.join(', ') || 'none'}
 *
 * IMPORTANT: Complete Step 3 Safety Gate G2 (continuity & polarity check)
 * before connecting USB or battery power.
 */

#include <Wire.h>

void scanI2cAndReport() {
  Serial.print("I2C_FOUND:");
  bool first = true;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      if (!first) Serial.print(",");
      Serial.print(" 0x");
      if (addr < 16) Serial.print("0");
      Serial.print(addr, HEX);
      first = false;
    }
  }
  Serial.println();
}

void setup() {
  Serial.begin(${profile.defaultBaud});
  uint32_t t0 = millis();
  while (!Serial && (millis() - t0 < 2500)) { delay(10); }

  ${wireInit}
  Serial.println("BENCHPASS_BOOT fw=0.1.0 target=${mcuFamily}");
  scanI2cAndReport();
}

void loop() {
  if (Serial.available()) {
    char cmd = (char)Serial.read();
    if (cmd == 's' || cmd == 'S') {
      Serial.println("BENCHPASS_BOOT fw=0.1.0 target=${mcuFamily}");
      scanI2cAndReport();
    }
  }

${telemetryBody}
}
`;

  return {
    filename: `${slug}_benchpass_test.ino`,
    boardLabel: profile.displayName,
    code,
  };
}
