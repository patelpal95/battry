import crypto from 'crypto';
import bwipjs from 'bwip-js';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import QRCode from 'qrcode';

export function buildRequestOrigin(req: Request): string {
  const host = req.get('host') || 'localhost:4000';
  const protocol = req.protocol || 'http';
  return `${protocol}://${host}`;
}

export async function generateBarcodeDataUrl(code: string): Promise<string> {
  const clean = code.trim() || 'BATTERYPRO';
  const png = await bwipjs.toBuffer({
    bcid: 'code128',
    text: clean,
    scale: 3,
    height: 12,
    includetext: true,
    textxalign: 'center',
    backgroundcolor: 'FFFFFF',
  });
  return `data:image/png;base64,${png.toString('base64')}`;
}

export interface InvoiceUnitBarcode {
  serialNumber: string;
  barcode: string;
  barcodeDataUrl: string;
  barcodePhotoUrl: string | null;
  productName: string;
  warrantyNumber: string | null;
  warrantyStatus: string | null;
  durationMonths: number | null;
  endDate: string | null;
}

export async function buildInvoiceUnitBarcodes(sale: {
  items: Array<{
    product: { name: string };
    units: Array<{
      id: string;
      serialNumber: string;
      barcode?: string | null;
      barcodePhotoUrl?: string | null;
    }>;
  }>;
  warranties: Array<{
    batteryUnitId: string;
    warrantyNumber: string;
    status: string;
    durationMonths: number;
    endDate: Date;
  }>;
}): Promise<InvoiceUnitBarcode[]> {
  const warrantyByUnitId = new Map(sale.warranties.map((w) => [w.batteryUnitId, w]));
  const result: InvoiceUnitBarcode[] = [];

  for (const item of sale.items) {
    for (const unit of item.units) {
      const barcode = (unit.barcode || unit.serialNumber).trim();
      const warranty = warrantyByUnitId.get(unit.id);
      const barcodeDataUrl = await generateBarcodeDataUrl(barcode);
      result.push({
        serialNumber: unit.serialNumber,
        barcode,
        barcodeDataUrl,
        barcodePhotoUrl: unit.barcodePhotoUrl ?? null,
        productName: item.product.name,
        warrantyNumber: warranty?.warrantyNumber ?? null,
        warrantyStatus: warranty?.status ?? null,
        durationMonths: warranty?.durationMonths ?? null,
        endDate: warranty ? warranty.endDate.toISOString() : null,
      });
    }
  }

  return result;
}

export async function generateQrDataUrl(content: string): Promise<string> {
  return QRCode.toDataURL(content, {
    width: 320,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
}

export async function buildBillQrPayload(
  req: Request,
  invoiceNumber: string,
): Promise<{ billQrUrl: string; billQrDataUrl: string }> {
  const billQrUrl = `${buildRequestOrigin(req)}/invoice/${encodeURIComponent(invoiceNumber)}`;
  const billQrDataUrl = await generateQrDataUrl(billQrUrl);
  return { billQrUrl, billQrDataUrl };
}

export function generateDocNumber(prefix: string): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomInt(1000, 99999);
  return `${prefix}-${year}-${suffix}`;
}

export function generatePermanentQrId(serialNumber: string): string {
  const cleanSerial = serialNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `BPRO-QR-${cleanSerial}-${token}`;
}

export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

export class HttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}
