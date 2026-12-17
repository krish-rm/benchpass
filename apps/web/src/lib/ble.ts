/**
 * Web Bluetooth (BLE) GATT Telemetry Client (PRD §6.3 V1).
 * Supports Nordic UART Service (NUS) used by Seeed XIAO nRF52840 & ESP32-S3 BLE examples.
 */

export const NORDIC_UART_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NORDIC_UART_TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // Notify (device -> browser)
export const NORDIC_UART_RX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // Write (browser -> device)

export interface BleStreamSession {
  deviceName: string;
  sendCommand: (cmd: string) => Promise<void>;
  disconnect: () => void;
}

interface GattCharacteristicLike {
  startNotifications: () => Promise<unknown>;
  addEventListener: (type: string, listener: (ev: { target?: { value?: DataView } }) => void) => void;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
}

interface BluetoothNavigatorLike {
  bluetooth?: {
    requestDevice: (opts: {
      filters?: Array<{ services?: string[] }>;
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<{
      name?: string;
      addEventListener: (type: string, cb: () => void) => void;
      gatt?: {
        connect: () => Promise<{
          disconnect: () => void;
          getPrimaryService: (uuid: string) => Promise<{
            getCharacteristic: (uuid: string) => Promise<GattCharacteristicLike>;
          }>;
        }>;
      };
    }>;
  };
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export async function connectBleUartStream(params: {
  onText: (chunk: string) => void;
  onDisconnect?: () => void;
}): Promise<BleStreamSession> {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as BluetoothNavigatorLike;
  if (!nav.bluetooth) {
    throw new Error('Web Bluetooth is only supported in Chrome/Edge on desktop or Android over HTTPS/localhost.');
  }

  const device = await nav.bluetooth.requestDevice({
    filters: [{ services: [NORDIC_UART_SERVICE_UUID] }],
    optionalServices: [NORDIC_UART_SERVICE_UUID],
  });

  if (!device.gatt) {
    throw new Error('Selected BLE device does not expose a GATT server.');
  }

  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(NORDIC_UART_SERVICE_UUID);
  const txChar = await service.getCharacteristic(NORDIC_UART_TX_CHAR_UUID);
  const rxChar = await service.getCharacteristic(NORDIC_UART_RX_CHAR_UUID).catch(() => null);

  const decoder = new TextDecoder();
  await txChar.startNotifications();
  txChar.addEventListener('characteristicvaluechanged', (ev) => {
    const dv = ev.target?.value;
    if (!dv) return;
    const text = decoder.decode(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), { stream: true });
    if (text) params.onText(text);
  });

  device.addEventListener('gattserverdisconnected', () => {
    params.onDisconnect?.();
  });

  return {
    deviceName: device.name || 'BLE-Device',
    sendCommand: async (cmd: string) => {
      if (!rxChar) return;
      const bytes = new TextEncoder().encode(`${cmd}\n`);
      if (rxChar.writeValueWithoutResponse) {
        await rxChar.writeValueWithoutResponse(bytes);
      } else if (rxChar.writeValue) {
        await rxChar.writeValue(bytes);
      }
    },
    disconnect: () => server.disconnect(),
  };
}
