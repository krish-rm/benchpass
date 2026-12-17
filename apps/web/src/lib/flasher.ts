import { BOARD_PROFILES, type McuFamily } from '@benchpass/schemas';

export interface FlashFirmwareParams {
  mcuFamily?: McuFamily;
  firmwareBytes?: Uint8Array;
  onLog: (line: string) => void;
}

export async function waitForEsp32S3Port(timeoutMs = 8000): Promise<unknown> {
  const navSerial = (navigator as unknown as {
    serial?: {
      getPorts: () => Promise<Array<{ getInfo?: () => { usbVendorId?: number; usbProductId?: number } }>>;
    };
  }).serial;
  if (!navSerial) throw new Error('Web Serial API unavailable');

  const { ESPRESSIF_VID, USB_JTAG_SERIAL_PID } = await import('esptool-js');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const ports = await navSerial.getPorts();
    const match = ports.find((p) => {
      const info = p.getInfo?.() ?? {};
      return info.usbVendorId === ESPRESSIF_VID && info.usbProductId === USB_JTAG_SERIAL_PID;
    });
    if (match) return match;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for ESP32-S3 USB-JTAG/CDC port re-enumeration');
}

/**
 * Board-aware Web Serial probe & flash helper (AC-2.1 requires G2 pre-power unlock before calling).
 * Supports ESP32-S3 (esptool-js) as well as Seeed XIAO nRF52840 / RP2040 / STM32 / generic CDC boards.
 */
export async function connectAndSmokeTestBoard({
  mcuFamily = 'esp32-s3',
  firmwareBytes,
  onLog,
}: FlashFirmwareParams): Promise<{ chip: string; flashed: boolean; method: string }> {
  const profile = BOARD_PROFILES[mcuFamily];
  const navSerial = (navigator as unknown as {
    serial?: {
      requestPort: (opts?: { filters?: Array<{ usbVendorId?: number }> }) => Promise<{
        open: (opts: { baudRate: number }) => Promise<void>;
        close?: () => Promise<void>;
        getInfo?: () => { usbVendorId?: number; usbProductId?: number };
        writable?: WritableStream<Uint8Array>;
      }>;
    };
  }).serial;
  if (!navSerial) {
    throw new Error('Web Serial API requires Chromium desktop (Chrome or Edge).');
  }

  if (profile.flashMethod === 'esptool-js') {
    const { ESPLoader, ESPRESSIF_VID, Transport } = await import('esptool-js');
    const device = await navSerial.requestPort({
      filters: [{ usbVendorId: ESPRESSIF_VID }],
    });
    const transport = new Transport(device as never, false);
    const loader = new ESPLoader({
      transport,
      baudrate: 115200,
      romBaudrate: 115200,
      terminal: {
        clean: () => {},
        writeLine: (data: string) => onLog(data),
        write: (data: string) => onLog(data),
      },
    });

    const chip = await loader.main();
    onLog(`Connected via esptool-js: ${chip}`);

    let flashed = false;
    if (firmwareBytes && firmwareBytes.length > 0) {
      await loader.writeFlash({
        fileArray: [{ data: firmwareBytes, address: 0x0 }],
        flashSize: 'keep',
        flashMode: 'keep',
        flashFreq: 'keep',
        eraseAll: false,
        compress: true,
      });
      await loader.after('hard_reset');
      flashed = true;
      onLog('Firmware flashed and hard-reset triggered.');
    }

    await transport.disconnect();
    return { chip, flashed, method: 'esptool-js' };
  }

  // Non-Espressif boards (Seeed XIAO nRF52840 0x2886, RP2040 0x2e8a, STM32, Generic CDC)
  onLog(profile.plainEnglishFlashGuide);
  const filters = profile.usbVendorIds.length
    ? profile.usbVendorIds.map((usbVendorId) => ({ usbVendorId }))
    : undefined;
  const port = await navSerial.requestPort(filters ? { filters } : undefined);
  const info = port.getInfo?.() ?? {};
  await port.open({ baudRate: profile.defaultBaud });
  if (port.writable) {
    const writer = port.writable.getWriter();
    await writer.write(new TextEncoder().encode('s\n'));
    writer.releaseLock();
    onLog(`Sent diagnostic ping ('s') to ${profile.displayName} (VID 0x${(info.usbVendorId ?? 0).toString(16)}).`);
  }
  await port.close?.().catch(() => {});
  return {
    chip: profile.displayName,
    flashed: false,
    method: profile.flashMethod,
  };
}

export async function connectAndFlashEsp32S3({
  firmwareBytes,
  onLog,
}: Omit<FlashFirmwareParams, 'mcuFamily'>): Promise<{ chip: string; flashed: boolean }> {
  const res = await connectAndSmokeTestBoard({ mcuFamily: 'esp32-s3', firmwareBytes, onLog });
  return { chip: res.chip, flashed: res.flashed };
}
