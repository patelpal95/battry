import crypto from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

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
