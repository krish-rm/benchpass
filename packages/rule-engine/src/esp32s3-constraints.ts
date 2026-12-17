import type { McuFamily } from '@benchpass/schemas';

export interface McuPinConstraint {
  pin: string;
  flag: 'strapping' | 'flash_psram_reserved' | 'usb' | 'input_only';
  severity: 'error' | 'warning';
  reason: string;
}

/**
 * ESP32-S3-WROOM-1 (including N16R8 Octal PSRAM variant) pin constraints.
 * Sourced from Espressif ESP32-S3-WROOM-1 datasheet v1.3 (Section 3.3 & Flash/PSRAM notes).
 */
export const ESP32_S3_PIN_CONSTRAINTS: Record<string, McuPinConstraint> = {
  GPIO0: { pin: 'GPIO0', flag: 'strapping', severity: 'error', reason: 'Boot mode strapping pin (must remain high at reset unless entering ROM download)' },
  GPIO3: { pin: 'GPIO3', flag: 'strapping', severity: 'warning', reason: 'JTAG signal source strapping pin; avoid external heavy pulls' },
  GPIO45: { pin: 'GPIO45', flag: 'strapping', severity: 'error', reason: 'VDD_SPI voltage strapping pin (must not be pulled high on 3.3V flash modules)' },
  GPIO46: { pin: 'GPIO46', flag: 'strapping', severity: 'error', reason: 'Boot mode / ROM print strapping pin (input-only/strapping; must stay low at boot)' },
  GPIO19: { pin: 'GPIO19', flag: 'usb', severity: 'warning', reason: 'USB D- (USB-JTAG/Serial); using as GPIO breaks native USB flashing/logging' },
  GPIO20: { pin: 'GPIO20', flag: 'usb', severity: 'warning', reason: 'USB D+ (USB-JTAG/Serial); using as GPIO breaks native USB flashing/logging' },
  // SPI0/SPI1 Flash & Octal PSRAM reserved pins on N16R8
  GPIO26: { pin: 'GPIO26', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO27: { pin: 'GPIO27', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO28: { pin: 'GPIO28', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO29: { pin: 'GPIO29', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO30: { pin: 'GPIO30', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO31: { pin: 'GPIO31', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO32: { pin: 'GPIO32', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for internal SPI flash/PSRAM' },
  GPIO33: { pin: 'GPIO33', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for Octal PSRAM on N16R8/R8 variants' },
  GPIO34: { pin: 'GPIO34', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for Octal PSRAM on N16R8/R8 variants' },
  GPIO35: { pin: 'GPIO35', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for Octal PSRAM on N16R8/R8 variants' },
  GPIO36: { pin: 'GPIO36', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for Octal PSRAM on N16R8/R8 variants' },
  GPIO37: { pin: 'GPIO37', flag: 'flash_psram_reserved', severity: 'error', reason: 'Reserved for Octal PSRAM on N16R8/R8 variants' },
};

/**
 * Seeed Studio XIAO nRF52840 pin constraints (Seeed XIAO BLE wiki / BQ25101 charge-current & internal VBAT pins).
 */
export const SEEED_XIAO_NRF52840_PIN_CONSTRAINTS: Record<string, McuPinConstraint> = {
  'P0.13': { pin: 'P0.13', flag: 'strapping', severity: 'warning', reason: 'Controls BQ25101 50 mA vs 100 mA charge current; leave floating for <=150 mAh LiPo safety' },
  'P0.14': { pin: 'P0.14', flag: 'flash_psram_reserved', severity: 'error', reason: 'Internal VBAT resistor-divider enable pin (VBAT_ENABLE); do not reuse externally' },
  'P0.31': { pin: 'P0.31', flag: 'input_only', severity: 'error', reason: 'Internal VBAT ADC sense pin (PIN_VBAT); do not tie to external signals' },
  'P0.18': { pin: 'P0.18', flag: 'strapping', severity: 'error', reason: 'Dedicated nRESET pin on nRF52840' },
};

export const RP2040_PIN_CONSTRAINTS: Record<string, McuPinConstraint> = {
  GPIO23: { pin: 'GPIO23', flag: 'flash_psram_reserved', severity: 'warning', reason: 'On Raspberry Pi Pico, controls onboard SMPS power-save mode' },
  GPIO24: { pin: 'GPIO24', flag: 'input_only', severity: 'warning', reason: 'On Raspberry Pi Pico, senses VBUS presence' },
  GPIO25: { pin: 'GPIO25', flag: 'flash_psram_reserved', severity: 'warning', reason: 'On Raspberry Pi Pico, tied to onboard LED' },
};

export function normalizeGpioName(rawPin: string): string {
  const s = rawPin.trim().toUpperCase();
  if (/^IO\d+$/.test(s)) {
    return `GPIO${s.slice(2)}`;
  }
  if (/^GP\d+$/.test(s)) {
    return `GPIO${s.slice(2)}`;
  }
  return s;
}

export function getMcuPinConstraint(mcuFamily: McuFamily, rawPin: string): McuPinConstraint | undefined {
  const norm = normalizeGpioName(rawPin);
  switch (mcuFamily) {
    case 'esp32-s3':
      return ESP32_S3_PIN_CONSTRAINTS[norm];
    case 'seeed-xiao-nrf52840':
      return SEEED_XIAO_NRF52840_PIN_CONSTRAINTS[norm];
    case 'rp2040':
      return RP2040_PIN_CONSTRAINTS[norm];
    default:
      return undefined;
  }
}
