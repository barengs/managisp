import { CustomerPayment, formatCurrency } from './api';

export type PrinterMode = 'browser' | 'webserial' | 'webusb' | 'webbluetooth';
export type PaperSize = '58mm' | '80mm' | 'a5' | 'a4';
export type ReceiptFontSize = 'small' | 'normal' | 'large';

export interface PairedDeviceMeta {
  name: string;
  vendorId?: number;
  productId?: number;
  serialNumber?: string;
  bluetoothId?: string;
}

export interface PrinterConfig {
  mode: PrinterMode;
  paperSize: PaperSize;
  fontSize: ReceiptFontSize;
  marginMm: number;
  copies: number;
  baudRate: number;
  feedLines: number;
  autoCut: boolean;
  autoOpenAfterPayment: boolean;
  autoPrintAfterPayment: boolean;
  showCashier: boolean;
  showNotes: boolean;
  showDiscountBreakdown: boolean;
  showCreditBalance: boolean;
  showJournalRef: boolean;
  headerTitle: string;
  headerAddress: string;
  headerPhone: string;
  footerMessage: string;
  pairedDevice: PairedDeviceMeta | null;
}

export const PRINTER_CONFIG_KEY = 'managisp_printer_config_v1';

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  mode: 'browser',
  paperSize: '58mm',
  fontSize: 'normal',
  marginMm: 2,
  copies: 1,
  baudRate: 9600,
  feedLines: 3,
  autoCut: true,
  autoOpenAfterPayment: true,
  autoPrintAfterPayment: false,
  showCashier: true,
  showNotes: true,
  showDiscountBreakdown: true,
  showCreditBalance: true,
  showJournalRef: true,
  headerTitle: '',
  headerAddress: '',
  headerPhone: '',
  footerMessage: 'Terima kasih atas pembayaran Anda.\nSimpan struk ini sebagai bukti sah.',
  pairedDevice: null,
};

export interface ReceiptData {
  receiptNumber: string;
  businessName: string;
  customerLabel: string;
  customerUsername?: string;
  packageName?: string;
  paidAt: string;
  paymentMethod: string;
  cashierName: string;
  amountPaid: number;
  grossAmount?: number;
  discountAmount?: number;
  creditUsed?: number;
  creditAdded?: number;
  newCreditBalance?: number;
  journalEntryNumber?: string;
  unisolated?: boolean;
  notes?: string;
  currency?: string;
  isTest?: boolean;
}

export function loadPrinterConfig(): PrinterConfig {
  try {
    const raw = localStorage.getItem(PRINTER_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PrinterConfig>;
    return {
      ...DEFAULT_PRINTER_CONFIG,
      ...parsed,
      marginMm: Math.min(20, Math.max(0, Number(parsed.marginMm ?? DEFAULT_PRINTER_CONFIG.marginMm))),
      copies: Math.min(5, Math.max(1, Number(parsed.copies ?? DEFAULT_PRINTER_CONFIG.copies))),
      baudRate: Number(parsed.baudRate ?? DEFAULT_PRINTER_CONFIG.baudRate) || 9600,
      feedLines: Math.min(10, Math.max(0, Number(parsed.feedLines ?? DEFAULT_PRINTER_CONFIG.feedLines))),
    };
  } catch {
    return { ...DEFAULT_PRINTER_CONFIG };
  }
}

export function savePrinterConfig(cfg: PrinterConfig): void {
  try {
    localStorage.setItem(PRINTER_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function paymentToReceiptData(
  payment: CustomerPayment,
  opts?: {
    businessName?: string;
    customerName?: string;
    packageName?: string;
    journalEntryNumber?: string;
    newCreditBalance?: number;
    unisolated?: boolean;
    currency?: string;
  },
): ReceiptData {
  return {
    receiptNumber: payment.payment_number,
    businessName: opts?.businessName || 'SabaLink',
    customerLabel: opts?.customerName || payment.secret_name,
    customerUsername: payment.secret_name,
    packageName: opts?.packageName,
    paidAt: payment.paid_at,
    paymentMethod: payment.payment_method,
    cashierName: payment.received_by,
    amountPaid: payment.amount,
    grossAmount: payment.gross_amount,
    discountAmount: payment.discount_amount,
    creditUsed: payment.credit_used,
    creditAdded: payment.credit_added,
    newCreditBalance: opts?.newCreditBalance,
    journalEntryNumber: opts?.journalEntryNumber,
    unisolated: opts?.unisolated,
    notes: payment.notes,
    currency: opts?.currency || 'Rp',
  };
}

export function buildTestReceipt(businessName = 'SabaLink'): ReceiptData {
  return {
    receiptNumber: 'TEST-PRINT-0001',
    businessName,
    customerLabel: 'Budi Santoso',
    customerUsername: '11220270101_BUDI_SANTOSO',
    packageName: '20Mb Home',
    paidAt: new Date().toISOString(),
    paymentMethod: 'cash',
    cashierName: 'Operator',
    amountPaid: 150000,
    grossAmount: 175000,
    discountAmount: 25000,
    journalEntryNumber: 'JRN-TEST-0001',
    notes: 'Struk uji koneksi printer browser',
    currency: 'Rp',
    isTest: true,
  };
}

export interface PrinterCapabilities {
  isSecureContext: boolean;
  webSerial: boolean;
  webUsb: boolean;
  webBluetooth: boolean;
}

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
  writable: WritableStream<Uint8Array> | null;
}

interface UsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
}

interface UsbAlternateLike {
  interfaceClass: number;
  endpoints: UsbEndpointLike[];
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternate: UsbAlternateLike;
  alternates: UsbAlternateLike[];
}

interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration: { interfaces: UsbInterfaceLike[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<unknown>;
}

interface BluetoothCharacteristicLike {
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
}

interface BluetoothServiceLike {
  getCharacteristics(): Promise<BluetoothCharacteristicLike[]>;
}

interface BluetoothServerLike {
  connected: boolean;
  connect(): Promise<BluetoothServerLike>;
  disconnect(): void;
  getPrimaryService(service: string): Promise<BluetoothServiceLike>;
}

interface BluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: BluetoothServerLike;
}

type NavWithPrinters = Navigator & {
  serial?: {
    requestPort(): Promise<SerialPortLike>;
    getPorts(): Promise<SerialPortLike[]>;
  };
  usb?: {
    requestDevice(options: { filters: unknown[] }): Promise<UsbDeviceLike>;
    getDevices(): Promise<UsbDeviceLike[]>;
  };
  bluetooth?: {
    requestDevice(options: {
      acceptAllDevices?: boolean;
      filters?: Array<{ services?: string[]; namePrefix?: string }>;
      optionalServices?: string[];
    }): Promise<BluetoothDeviceLike>;
  };
};

const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

let cachedBtDevice: BluetoothDeviceLike | null = null;

export function getPrinterCapabilities(): PrinterCapabilities {
  const nav = navigator as NavWithPrinters;
  return {
    isSecureContext: Boolean(window.isSecureContext),
    webSerial: Boolean(nav.serial),
    webUsb: Boolean(nav.usb),
    webBluetooth: Boolean(nav.bluetooth),
  };
}

export async function pairWebSerialPrinter(): Promise<PairedDeviceMeta> {
  const nav = navigator as NavWithPrinters;
  if (!nav.serial) {
    throw new Error('Browser ini tidak mendukung Web Serial API. Gunakan Chrome/Edge/Opera versi terbaru.');
  }
  const port = await nav.serial.requestPort();
  const info = port.getInfo ? port.getInfo() : {};
  const label =
    info.usbVendorId != null
      ? `Serial Printer (${info.usbVendorId.toString(16).toUpperCase()}:${(info.usbProductId || 0).toString(16).toUpperCase()})`
      : 'Serial / Bluetooth COM Printer';
  return {
    name: label,
    vendorId: info.usbVendorId,
    productId: info.usbProductId,
  };
}

export async function pairWebUsbPrinter(): Promise<PairedDeviceMeta> {
  const nav = navigator as NavWithPrinters;
  if (!nav.usb) {
    throw new Error('Browser ini tidak mendukung WebUSB API. Gunakan Chrome/Edge/Opera di HTTPS atau localhost.');
  }
  const device = await nav.usb.requestDevice({ filters: [] });
  return {
    name: device.productName || device.manufacturerName || `USB Printer (${device.vendorId.toString(16)}:${device.productId.toString(16)})`,
    vendorId: device.vendorId,
    productId: device.productId,
    serialNumber: device.serialNumber,
  };
}

export async function pairWebBluetoothPrinter(): Promise<PairedDeviceMeta> {
  const nav = navigator as NavWithPrinters;
  if (!nav.bluetooth) {
    throw new Error('Browser ini tidak mendukung Web Bluetooth API. Gunakan Chrome/Edge/Android di HTTPS atau localhost.');
  }
  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINTER_SERVICES,
  });
  cachedBtDevice = device;
  return {
    name: device.name || 'Bluetooth Thermal Printer',
    bluetoothId: device.id,
  };
}

export async function listAuthorizedPrinters(mode: PrinterMode): Promise<PairedDeviceMeta[]> {
  const nav = navigator as NavWithPrinters;
  if (mode === 'webserial' && nav.serial) {
    const ports = await nav.serial.getPorts();
    return ports.map((p, idx) => {
      const info = p.getInfo ? p.getInfo() : {};
      return {
        name:
          info.usbVendorId != null
            ? `Serial (${info.usbVendorId.toString(16).toUpperCase()}:${(info.usbProductId || 0).toString(16).toUpperCase()})`
            : `Serial Port #${idx + 1}`,
        vendorId: info.usbVendorId,
        productId: info.usbProductId,
      };
    });
  }
  if (mode === 'webusb' && nav.usb) {
    const devices = await nav.usb.getDevices();
    return devices.map((d) => ({
      name: d.productName || d.manufacturerName || `USB (${d.vendorId.toString(16)}:${d.productId.toString(16)})`,
      vendorId: d.vendorId,
      productId: d.productId,
      serialNumber: d.serialNumber,
    }));
  }
  if (mode === 'webbluetooth' && cachedBtDevice) {
    return [{ name: cachedBtDevice.name || 'Bluetooth Printer', bluetoothId: cachedBtDevice.id }];
  }
  return [];
}

function padTwoCols(left: string, right: string, width: number): string {
  const cleanL = left.replace(/\r?\n/g, ' ');
  const cleanR = right.replace(/\r?\n/g, ' ');
  const gap = width - cleanL.length - cleanR.length;
  if (gap >= 1) return `${cleanL}${' '.repeat(gap)}${cleanR}`;
  const maxL = Math.max(4, width - cleanR.length - 1);
  return `${cleanL.slice(0, maxL)} ${cleanR}`;
}

function formatDateId(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function buildReceiptText(receipt: ReceiptData, cfg: PrinterConfig): string {
  const width = cfg.paperSize === '58mm' ? 32 : cfg.paperSize === '80mm' ? 48 : 48;
  const line = '-'.repeat(width);
  const dbl = '='.repeat(width);
  const cur = receipt.currency || 'Rp';
  const title = (cfg.headerTitle.trim() || receipt.businessName || 'SabaLink').toUpperCase();
  const lines: string[] = [];

  lines.push(title);
  if (cfg.headerAddress.trim()) lines.push(cfg.headerAddress.trim());
  if (cfg.headerPhone.trim()) lines.push(`WA/Telp: ${cfg.headerPhone.trim()}`);
  lines.push(receipt.isTest ? '*** TEST PRINT ***' : 'BUKTI PEMBAYARAN');
  lines.push(dbl);
  lines.push(padTwoCols('No. Struk', receipt.receiptNumber, width));
  lines.push(padTwoCols('Tanggal', formatDateId(receipt.paidAt), width));
  lines.push(padTwoCols('Pelanggan', receipt.customerLabel, width));
  if (receipt.customerUsername && receipt.customerUsername !== receipt.customerLabel) {
    lines.push(padTwoCols('Username', receipt.customerUsername, width));
  }
  if (receipt.packageName) {
    lines.push(padTwoCols('Paket', receipt.packageName, width));
  }
  lines.push(padTwoCols('Metode', receipt.paymentMethod.toUpperCase(), width));
  if (cfg.showCashier && receipt.cashierName) {
    lines.push(padTwoCols('Kasir', receipt.cashierName, width));
  }
  if (cfg.showJournalRef && receipt.journalEntryNumber) {
    lines.push(padTwoCols('Ref Jurnal', receipt.journalEntryNumber, width));
  }
  lines.push(line);

  if (cfg.showDiscountBreakdown && (receipt.discountAmount || 0) > 0) {
    const gross = receipt.grossAmount || receipt.amountPaid + (receipt.discountAmount || 0);
    lines.push(padTwoCols('Subtotal', formatCurrency(gross, cur), width));
    lines.push(padTwoCols('Diskon', `-${formatCurrency(receipt.discountAmount || 0, cur)}`, width));
  }
  if (cfg.showCreditBalance && (receipt.creditUsed || 0) > 0) {
    lines.push(padTwoCols('Pakai Saldo', formatCurrency(receipt.creditUsed || 0, cur), width));
  }
  if (cfg.showCreditBalance && (receipt.creditAdded || 0) > 0) {
    lines.push(padTwoCols('Masuk Saldo', `+${formatCurrency(receipt.creditAdded || 0, cur)}`, width));
  }
  lines.push(padTwoCols('TOTAL BAYAR', formatCurrency(receipt.amountPaid, cur), width));
  if (cfg.showCreditBalance && receipt.newCreditBalance !== undefined) {
    lines.push(padTwoCols('Saldo Akhir', formatCurrency(receipt.newCreditBalance, cur), width));
  }
  if (receipt.unisolated) {
    lines.push('Status: Isolir dibuka otomatis');
  }
  if (cfg.showNotes && receipt.notes && receipt.notes.trim()) {
    lines.push(line);
    lines.push(`Catatan: ${receipt.notes.trim()}`);
  }
  lines.push(dbl);
  if (cfg.footerMessage.trim()) {
    lines.push(cfg.footerMessage.trim());
  }
  return lines.join('\n');
}

function encodeAscii(str: string): Uint8Array {
  const safe = str
    .normalize('NFKD')
    .replace(/[^\x20-\x7E\n]/g, '');
  const out = new Uint8Array(safe.length);
  for (let i = 0; i < safe.length; i++) {
    out[i] = safe.charCodeAt(i);
  }
  return out;
}

export function buildEscPosBytes(receipt: ReceiptData, cfg: PrinterConfig): Uint8Array {
  const width = cfg.paperSize === '58mm' ? 32 : 48;
  const line = `${'-'.repeat(width)}\n`;
  const dbl = `${'='.repeat(width)}\n`;
  const cur = receipt.currency || 'Rp';
  const title = (cfg.headerTitle.trim() || receipt.businessName || 'SabaLink').toUpperCase();

  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const pushText = (text: string) => chunks.push(encodeAscii(text));

  const copyCount = Math.min(5, Math.max(1, cfg.copies || 1));
  for (let copy = 0; copy < copyCount; copy++) {
    push(0x1b, 0x40); // ESC @ Init
    push(0x1b, 0x61, 0x01); // Align center
    push(0x1b, 0x45, 0x01); // Bold on
    push(0x1d, 0x21, 0x01); // Double height
    pushText(`${title}\n`);
    push(0x1d, 0x21, 0x00); // Normal size
    push(0x1b, 0x45, 0x00); // Bold off
    if (cfg.headerAddress.trim()) pushText(`${cfg.headerAddress.trim()}\n`);
    if (cfg.headerPhone.trim()) pushText(`WA/Telp: ${cfg.headerPhone.trim()}\n`);
    push(0x1b, 0x45, 0x01);
    pushText(receipt.isTest ? '*** TEST PRINT ***\n' : 'BUKTI PEMBAYARAN\n');
    push(0x1b, 0x45, 0x00);
    if (copyCount > 1) pushText(`(Salinan ${copy + 1}/${copyCount})\n`);

    push(0x1b, 0x61, 0x00); // Align left
    pushText(dbl);
    pushText(`${padTwoCols('No. Struk', receipt.receiptNumber, width)}\n`);
    pushText(`${padTwoCols('Tanggal', formatDateId(receipt.paidAt), width)}\n`);
    pushText(`${padTwoCols('Pelanggan', receipt.customerLabel, width)}\n`);
    if (receipt.customerUsername && receipt.customerUsername !== receipt.customerLabel) {
      pushText(`${padTwoCols('Username', receipt.customerUsername, width)}\n`);
    }
    if (receipt.packageName) {
      pushText(`${padTwoCols('Paket', receipt.packageName, width)}\n`);
    }
    pushText(`${padTwoCols('Metode', receipt.paymentMethod.toUpperCase(), width)}\n`);
    if (cfg.showCashier && receipt.cashierName) {
      pushText(`${padTwoCols('Kasir', receipt.cashierName, width)}\n`);
    }
    if (cfg.showJournalRef && receipt.journalEntryNumber) {
      pushText(`${padTwoCols('Ref Jurnal', receipt.journalEntryNumber, width)}\n`);
    }
    pushText(line);

    if (cfg.showDiscountBreakdown && (receipt.discountAmount || 0) > 0) {
      const gross = receipt.grossAmount || receipt.amountPaid + (receipt.discountAmount || 0);
      pushText(`${padTwoCols('Subtotal', formatCurrency(gross, cur), width)}\n`);
      pushText(`${padTwoCols('Diskon', `-${formatCurrency(receipt.discountAmount || 0, cur)}`, width)}\n`);
    }
    if (cfg.showCreditBalance && (receipt.creditUsed || 0) > 0) {
      pushText(`${padTwoCols('Pakai Saldo', formatCurrency(receipt.creditUsed || 0, cur), width)}\n`);
    }
    if (cfg.showCreditBalance && (receipt.creditAdded || 0) > 0) {
      pushText(`${padTwoCols('Masuk Saldo', `+${formatCurrency(receipt.creditAdded || 0, cur)}`, width)}\n`);
    }

    push(0x1b, 0x45, 0x01); // Bold total
    pushText(`${padTwoCols('TOTAL BAYAR', formatCurrency(receipt.amountPaid, cur), width)}\n`);
    push(0x1b, 0x45, 0x00);

    if (cfg.showCreditBalance && receipt.newCreditBalance !== undefined) {
      pushText(`${padTwoCols('Saldo Akhir', formatCurrency(receipt.newCreditBalance, cur), width)}\n`);
    }
    if (receipt.unisolated) {
      pushText('Status: Isolir dibuka otomatis\n');
    }
    if (cfg.showNotes && receipt.notes && receipt.notes.trim()) {
      pushText(line);
      pushText(`Catatan: ${receipt.notes.trim()}\n`);
    }

    pushText(dbl);
    push(0x1b, 0x61, 0x01); // Center footer
    if (cfg.footerMessage.trim()) {
      pushText(`${cfg.footerMessage.trim()}\n`);
    }
    for (let f = 0; f < Math.max(1, cfg.feedLines); f++) {
      pushText('\n');
    }
    if (cfg.autoCut) {
      push(0x1d, 0x56, 0x42, 0x00); // GS V B 0 Partial cut
    }
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

export async function printReceiptDirect(receipt: ReceiptData, cfg: PrinterConfig): Promise<void> {
  const bytes = buildEscPosBytes(receipt, cfg);
  const nav = navigator as NavWithPrinters;

  if (cfg.mode === 'webserial') {
    if (!nav.serial) throw new Error('Web Serial API tidak didukung browser ini.');
    const ports = await nav.serial.getPorts();
    let port = ports.find((p) => {
      const info = p.getInfo ? p.getInfo() : {};
      return (
        cfg.pairedDevice?.vendorId != null &&
        info.usbVendorId === cfg.pairedDevice.vendorId &&
        info.usbProductId === cfg.pairedDevice.productId
      );
    });
    if (!port) port = ports[0];
    if (!port) {
      port = await nav.serial.requestPort();
    }
    await port.open({ baudRate: cfg.baudRate || 9600 });
    try {
      if (!port.writable) throw new Error('Port serial tidak dapat ditulis.');
      const writer = port.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
    } finally {
      await port.close().catch(() => {});
    }
    return;
  }

  if (cfg.mode === 'webusb') {
    if (!nav.usb) throw new Error('WebUSB API tidak didukung browser ini.');
    const devices = await nav.usb.getDevices();
    let device = devices.find(
      (d) =>
        cfg.pairedDevice?.vendorId != null &&
        d.vendorId === cfg.pairedDevice.vendorId &&
        d.productId === cfg.pairedDevice.productId,
    );
    if (!device) device = devices[0];
    if (!device) {
      device = await nav.usb.requestDevice({ filters: [] });
    }
    if (!device.opened) await device.open();
    try {
      if (!device.configuration) await device.selectConfiguration(1);
      const ifaces = device.configuration?.interfaces || [];
      let chosenIface: number | null = null;
      let chosenEp: number | null = null;
      for (const iface of ifaces) {
        for (const ep of iface.alternate.endpoints) {
          if (ep.direction === 'out') {
            chosenIface = iface.interfaceNumber;
            chosenEp = ep.endpointNumber;
            break;
          }
        }
        if (chosenEp != null) break;
      }
      if (chosenIface == null || chosenEp == null) {
        throw new Error('Endpoint OUT USB printer tidak ditemukan.');
      }
      await device.claimInterface(chosenIface);
      await device.transferOut(chosenEp, bytes);
    } finally {
      await device.close().catch(() => {});
    }
    return;
  }

  if (cfg.mode === 'webbluetooth') {
    if (!nav.bluetooth) throw new Error('Web Bluetooth API tidak didukung browser ini.');
    if (!cachedBtDevice) {
      cachedBtDevice = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_PRINTER_SERVICES,
      });
    }
    if (!cachedBtDevice.gatt) throw new Error('GATT Bluetooth tidak tersedia pada perangkat ini.');
    const server = cachedBtDevice.gatt.connected
      ? cachedBtDevice.gatt
      : await cachedBtDevice.gatt.connect();
    let writableChar: BluetoothCharacteristicLike | null = null;
    for (const svcUuid of BLE_PRINTER_SERVICES) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        const chars = await svc.getCharacteristics();
        const found = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        if (found) {
          writableChar = found;
          break;
        }
      } catch {
        // try next common printer service UUID
      }
    }
    if (!writableChar) {
      throw new Error('Characteristic tulis ESC/POS Bluetooth tidak ditemukan.');
    }
    const chunkSize = 80;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.slice(i, i + chunkSize);
      if (writableChar.properties.writeWithoutResponse && writableChar.writeValueWithoutResponse) {
        await writableChar.writeValueWithoutResponse(slice);
      } else {
        await writableChar.writeValue(slice);
      }
    }
    return;
  }

  throw new Error('Mode printer langsung belum dipilih.');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReceiptPrintHtml(receipt: ReceiptData, cfg: PrinterConfig): string {
  const isThermal = cfg.paperSize === '58mm' || cfg.paperSize === '80mm';
  const pageCssSize =
    cfg.paperSize === '58mm'
      ? '58mm auto'
      : cfg.paperSize === '80mm'
      ? '80mm auto'
      : cfg.paperSize === 'a5'
      ? 'A5 portrait'
      : 'A4 portrait';
  const bodyWidth =
    cfg.paperSize === '58mm'
      ? '54mm'
      : cfg.paperSize === '80mm'
      ? '74mm'
      : cfg.paperSize === 'a5'
      ? '138mm'
      : '185mm';
  const fontPx =
    cfg.fontSize === 'small'
      ? isThermal ? 9.5 : 11
      : cfg.fontSize === 'large'
      ? isThermal ? 12.5 : 14
      : isThermal ? 11 : 12.5;
  const cur = receipt.currency || 'Rp';
  const title = escapeHtml(cfg.headerTitle.trim() || receipt.businessName || 'SabaLink');
  const address = cfg.headerAddress.trim() ? escapeHtml(cfg.headerAddress.trim()) : '';
  const phone = cfg.headerPhone.trim() ? escapeHtml(cfg.headerPhone.trim()) : '';
  const footer = escapeHtml(cfg.footerMessage.trim()).replace(/\n/g, '<br/>');
  const copyCount = Math.min(5, Math.max(1, cfg.copies || 1));

  const renderSingle = (copyIdx: number) => {
    const rows: string[] = [];
    rows.push(`<div class="row"><span>No. Struk</span><span class="mono bold">${escapeHtml(receipt.receiptNumber)}</span></div>`);
    rows.push(`<div class="row"><span>Tanggal</span><span>${escapeHtml(formatDateId(receipt.paidAt))}</span></div>`);
    rows.push(`<div class="row"><span>Pelanggan</span><span class="bold">${escapeHtml(receipt.customerLabel)}</span></div>`);
    if (receipt.customerUsername && receipt.customerUsername !== receipt.customerLabel) {
      rows.push(`<div class="row"><span>Username</span><span class="mono">${escapeHtml(receipt.customerUsername)}</span></div>`);
    }
    if (receipt.packageName) {
      rows.push(`<div class="row"><span>Paket</span><span>${escapeHtml(receipt.packageName)}</span></div>`);
    }
    rows.push(`<div class="row"><span>Metode</span><span class="upper">${escapeHtml(receipt.paymentMethod)}</span></div>`);
    if (cfg.showCashier && receipt.cashierName) {
      rows.push(`<div class="row"><span>Kasir</span><span>${escapeHtml(receipt.cashierName)}</span></div>`);
    }
    if (cfg.showJournalRef && receipt.journalEntryNumber) {
      rows.push(`<div class="row"><span>Ref Jurnal</span><span class="mono">${escapeHtml(receipt.journalEntryNumber)}</span></div>`);
    }

    const amounts: string[] = [];
    if (cfg.showDiscountBreakdown && (receipt.discountAmount || 0) > 0) {
      const gross = receipt.grossAmount || receipt.amountPaid + (receipt.discountAmount || 0);
      amounts.push(`<div class="row"><span>Subtotal</span><span class="mono">${escapeHtml(formatCurrency(gross, cur))}</span></div>`);
      amounts.push(`<div class="row"><span>Diskon</span><span class="mono">-${escapeHtml(formatCurrency(receipt.discountAmount || 0, cur))}</span></div>`);
    }
    if (cfg.showCreditBalance && (receipt.creditUsed || 0) > 0) {
      amounts.push(`<div class="row"><span>Pakai Saldo</span><span class="mono">${escapeHtml(formatCurrency(receipt.creditUsed || 0, cur))}</span></div>`);
    }
    if (cfg.showCreditBalance && (receipt.creditAdded || 0) > 0) {
      amounts.push(`<div class="row"><span>Masuk Saldo</span><span class="mono">+${escapeHtml(formatCurrency(receipt.creditAdded || 0, cur))}</span></div>`);
    }
    amounts.push(
      `<div class="row total"><span>TOTAL BAYAR</span><span class="mono">${escapeHtml(formatCurrency(receipt.amountPaid, cur))}</span></div>`,
    );
    if (cfg.showCreditBalance && receipt.newCreditBalance !== undefined) {
      amounts.push(`<div class="row"><span>Saldo Akhir</span><span class="mono">${escapeHtml(formatCurrency(receipt.newCreditBalance, cur))}</span></div>`);
    }

    return `
      <div class="receipt ${copyIdx > 0 ? 'page-break' : ''}">
        <div class="center">
          <div class="brand">${title}</div>
          ${address ? `<div class="muted">${address}</div>` : ''}
          ${phone ? `<div class="muted">WA/Telp: ${phone}</div>` : ''}
          <div class="doc-title">${receipt.isTest ? '*** TEST PRINT ***' : 'BUKTI PEMBAYARAN'}</div>
          ${copyCount > 1 ? `<div class="muted">(Salinan ${copyIdx + 1}/${copyCount})</div>` : ''}
        </div>
        <div class="hr-double"></div>
        ${rows.join('')}
        <div class="hr"></div>
        ${amounts.join('')}
        ${receipt.unisolated ? `<div class="badge">Status: Isolir pelanggan dibuka otomatis</div>` : ''}
        ${cfg.showNotes && receipt.notes?.trim() ? `<div class="hr"></div><div class="note">Catatan: ${escapeHtml(receipt.notes.trim())}</div>` : ''}
        <div class="hr-double"></div>
        ${footer ? `<div class="center footer">${footer}</div>` : ''}
      </div>
    `;
  };

  const pages = Array.from({ length: copyCount }, (_, i) => renderSingle(i)).join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Struk ${escapeHtml(receipt.receiptNumber)}</title>
  <style>
    @page { size: ${pageCssSize}; margin: ${cfg.marginMm}mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: ${isThermal ? "'Courier New', Courier, monospace" : "system-ui, -apple-system, sans-serif"};
      font-size: ${fontPx}px;
      line-height: 1.38;
    }
    .receipt {
      width: ${bodyWidth};
      max-width: 100%;
      margin: 0 auto;
      padding: ${isThermal ? '2mm 1mm' : '8mm'};
    }
    .page-break { page-break-before: always; margin-top: 4mm; }
    .center { text-align: center; }
    .brand { font-size: ${isThermal ? fontPx + 2.5 : fontPx + 6}px; font-weight: 800; letter-spacing: 0.3px; text-transform: uppercase; }
    .doc-title { font-weight: 700; margin-top: 3px; font-size: ${fontPx}px; }
    .muted { font-size: ${Math.max(8.5, fontPx - 1.5)}px; color: #222; }
    .hr { border-top: 1px dashed #000; margin: 5px 0; }
    .hr-double { border-top: 2px solid #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; margin: 2px 0; }
    .row > span:first-child { color: #222; flex-shrink: 0; }
    .row > span:last-child { text-align: right; word-break: break-word; }
    .total { font-size: ${fontPx + 2}px; font-weight: 800; margin-top: 4px; padding-top: 3px; }
    .bold { font-weight: 700; }
    .upper { text-transform: uppercase; }
    .mono { font-family: 'Courier New', Courier, monospace; }
    .badge { margin-top: 5px; border: 1px solid #000; padding: 2px 4px; text-align: center; font-weight: 700; font-size: ${Math.max(8.5, fontPx - 1)}px; }
    .note { font-size: ${Math.max(8.5, fontPx - 1)}px; word-break: break-word; }
    .footer { font-size: ${Math.max(8.5, fontPx - 1)}px; margin-top: 4px; }
  </style>
</head>
<body>${pages}</body>
</html>`;
}

export function printReceiptViaBrowser(receipt: ReceiptData, cfg: PrinterConfig): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const html = buildReceiptPrintHtml(receipt, cfg);
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const cleanup = () => {
        window.setTimeout(() => {
          try {
            document.body.removeChild(iframe);
          } catch {
            // already removed
          }
        }, 1200);
      };

      const doc = iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        cleanup();
        reject(new Error('Gagal membuat jendela cetak browser.'));
        return;
      }

      doc.open();
      doc.write(html);
      doc.close();

      window.setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          cleanup();
          resolve();
        } catch (err) {
          cleanup();
          reject(err instanceof Error ? err : new Error('Gagal membuka dialog cetak.'));
        }
      }, 150);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Gagal menyiapkan struk cetak.'));
    }
  });
}

export async function printReceipt(receipt: ReceiptData, cfg: PrinterConfig): Promise<void> {
  if (cfg.mode === 'browser') {
    await printReceiptViaBrowser(receipt, cfg);
  } else {
    await printReceiptDirect(receipt, cfg);
  }
}

export function printerModeLabel(mode: PrinterMode): string {
  switch (mode) {
    case 'webserial':
      return 'Web Serial (COM/USB/BT)';
    case 'webusb':
      return 'WebUSB (Direct Thermal)';
    case 'webbluetooth':
      return 'Web Bluetooth (BLE)';
    default:
      return 'Browser Print (OS)';
  }
}

export type PrinterCategory = 'wireless' | 'wired';
export type PrinterConnectionType =
  | 'wifi_tcp'
  | 'webbluetooth'
  | 'lan_tcp'
  | 'webusb'
  | 'webserial'
  | 'browser';
export type PrinterStatus = 'online' | 'paired' | 'offline' | 'unverified';

export interface PrinterEntityDto {
  id: number;
  tenant_id: number;
  name: string;
  location: string | null;
  connection_category: PrinterCategory;
  connection_type: PrinterConnectionType;
  host: string | null;
  port: number;
  baud_rate: number;
  device_meta_json: string | null;
  paper_size: PaperSize;
  font_size: ReceiptFontSize;
  margin_mm: number;
  copies: number;
  feed_lines: number;
  auto_cut: boolean;
  auto_open_after_payment: boolean;
  auto_print_after_payment: boolean;
  show_cashier: boolean;
  show_notes: boolean;
  show_discount_breakdown: boolean;
  show_credit_balance: boolean;
  show_journal_ref: boolean;
  header_title: string;
  header_address: string;
  header_phone: string;
  footer_message: string;
  is_default: boolean;
  is_active: boolean;
  last_status: PrinterStatus;
  last_latency_ms: number | null;
  last_error: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrinterFormPayload {
  name: string;
  location: string | null;
  connection_category: PrinterCategory;
  connection_type: PrinterConnectionType;
  host: string | null;
  port: number;
  baud_rate: number;
  device_meta_json: string | null;
  paper_size: PaperSize;
  font_size: ReceiptFontSize;
  margin_mm: number;
  copies: number;
  feed_lines: number;
  auto_cut: boolean;
  auto_open_after_payment: boolean;
  auto_print_after_payment: boolean;
  show_cashier: boolean;
  show_notes: boolean;
  show_discount_breakdown: boolean;
  show_credit_balance: boolean;
  show_journal_ref: boolean;
  header_title: string;
  header_address: string;
  header_phone: string;
  footer_message: string;
  is_default: boolean;
  is_active: boolean;
}

export interface BrowserPrinterSyncReport {
  printer_id: number;
  last_status: PrinterStatus;
  device_meta_json?: string | null;
  last_error?: string | null;
}

export interface PrinterPrintResult {
  ok: boolean;
  printer: PrinterEntityDto;
  latency_ms: number | null;
  bytes_sent: number;
}

export function isTcpConnectionType(ct: PrinterConnectionType): boolean {
  return ct === 'wifi_tcp' || ct === 'lan_tcp';
}

export function connectionTypeLabel(ct: PrinterConnectionType): string {
  switch (ct) {
    case 'wifi_tcp':
      return 'WiFi TCP (9100)';
    case 'webbluetooth':
      return 'Bluetooth (BLE)';
    case 'lan_tcp':
      return 'LAN TCP (9100)';
    case 'webusb':
      return 'WebUSB';
    case 'webserial':
      return 'WebSerial / COM';
    default:
      return 'Browser / OS';
  }
}

export function connectionCategoryLabel(cat: PrinterCategory): string {
  return cat === 'wireless' ? 'Wireless' : 'Wired';
}

export function parseDeviceMeta(raw: string | null | undefined): PairedDeviceMeta | null {
  if (!raw || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as PairedDeviceMeta;
  } catch {
    return null;
  }
}

export function printerEntityToConfig(p: PrinterEntityDto): PrinterConfig {
  const mode: PrinterMode =
    p.connection_type === 'webbluetooth'
      ? 'webbluetooth'
      : p.connection_type === 'webusb'
      ? 'webusb'
      : p.connection_type === 'webserial'
      ? 'webserial'
      : 'browser';
  return {
    mode,
    paperSize: p.paper_size || '58mm',
    fontSize: p.font_size || 'normal',
    marginMm: p.margin_mm ?? 2,
    copies: p.copies ?? 1,
    baudRate: p.baud_rate || 9600,
    feedLines: p.feed_lines ?? 3,
    autoCut: Boolean(p.auto_cut),
    autoOpenAfterPayment: Boolean(p.auto_open_after_payment),
    autoPrintAfterPayment: Boolean(p.auto_print_after_payment),
    showCashier: Boolean(p.show_cashier),
    showNotes: Boolean(p.show_notes),
    showDiscountBreakdown: Boolean(p.show_discount_breakdown),
    showCreditBalance: Boolean(p.show_credit_balance),
    showJournalRef: Boolean(p.show_journal_ref),
    headerTitle: p.header_title || '',
    headerAddress: p.header_address || '',
    headerPhone: p.header_phone || '',
    footerMessage: p.footer_message || DEFAULT_PRINTER_CONFIG.footerMessage,
    pairedDevice: parseDeviceMeta(p.device_meta_json),
  };
}

export function syncDefaultPrinterToLocal(printers: PrinterEntityDto[]): void {
  const def = printers.find((p) => p.is_default && p.is_active) || printers.find((p) => p.is_active);
  if (def && !isTcpConnectionType(def.connection_type)) {
    savePrinterConfig(printerEntityToConfig(def));
  }
}

export async function pairDeviceForConnectionType(
  ct: PrinterConnectionType,
): Promise<PairedDeviceMeta> {
  if (ct === 'webbluetooth') return pairWebBluetoothPrinter();
  if (ct === 'webusb') return pairWebUsbPrinter();
  if (ct === 'webserial') return pairWebSerialPrinter();
  throw new Error('Tipe koneksi ini tidak memerlukan pairing perangkat browser.');
}

export async function collectBrowserPrinterReports(
  printers: PrinterEntityDto[],
): Promise<BrowserPrinterSyncReport[]> {
  const reports: BrowserPrinterSyncReport[] = [];
  const authCache: Partial<Record<PrinterMode, PairedDeviceMeta[]>> = {};

  const getAuth = async (mode: PrinterMode): Promise<PairedDeviceMeta[]> => {
    if (!authCache[mode]) {
      try {
        authCache[mode] = await listAuthorizedPrinters(mode);
      } catch {
        authCache[mode] = [];
      }
    }
    return authCache[mode] || [];
  };

  for (const p of printers) {
    if (isTcpConnectionType(p.connection_type)) continue;
    if (p.connection_type === 'browser') {
      reports.push({
        printer_id: p.id,
        last_status: 'online',
        device_meta_json: p.device_meta_json,
        last_error: null,
      });
      continue;
    }
    const mode: PrinterMode = p.connection_type as PrinterMode;
    const saved = parseDeviceMeta(p.device_meta_json);
    const list = await getAuth(mode);
    const matched = list.find((d) => {
      if (!saved) return false;
      if (saved.bluetoothId && d.bluetoothId) return saved.bluetoothId === d.bluetoothId;
      if (saved.vendorId != null && saved.productId != null) {
        return d.vendorId === saved.vendorId && d.productId === saved.productId;
      }
      return d.name === saved.name;
    });
    if (matched) {
      reports.push({
        printer_id: p.id,
        last_status: 'paired',
        device_meta_json: JSON.stringify(matched),
        last_error: null,
      });
    } else if (saved) {
      reports.push({
        printer_id: p.id,
        last_status: 'paired',
        device_meta_json: p.device_meta_json,
        last_error: null,
      });
    } else {
      reports.push({
        printer_id: p.id,
        last_status: 'unverified',
        device_meta_json: null,
        last_error: 'Perlu pairing perangkat di browser kasir ini',
      });
    }
  }
  return reports;
}

export function receiptDataToEscPosPayload(receipt: ReceiptData) {
  return {
    receipt_number: receipt.receiptNumber,
    business_name: receipt.businessName,
    customer_label: receipt.customerLabel,
    customer_username: receipt.customerUsername || null,
    package_name: receipt.packageName || null,
    paid_at: formatDateId(receipt.paidAt),
    payment_method: receipt.paymentMethod,
    cashier_name: receipt.cashierName,
    amount_paid: receipt.amountPaid,
    gross_amount: receipt.grossAmount ?? null,
    discount_amount: receipt.discountAmount ?? null,
    credit_used: receipt.creditUsed ?? null,
    credit_added: receipt.creditAdded ?? null,
    new_credit_balance: receipt.newCreditBalance ?? null,
    journal_entry_number: receipt.journalEntryNumber || null,
    unisolated: receipt.unisolated ?? false,
    notes: receipt.notes || null,
    currency: receipt.currency || 'Rp',
    is_test: receipt.isTest ?? false,
  };
}
