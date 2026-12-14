import { ClaimStatus, Prisma, type Warranty } from '@prisma/client';
import { Router } from 'express';
import { USER_ROLES } from '@batterypro/shared';
import { prisma } from '../lib/prisma';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { HttpError, asyncHandler, generateDocNumber } from '../utils/codes';

const warrantyRouter = Router();

/**
 * Issues a replacement battery from shop stock and carries forward the OLD battery's
 * original startDate, endDate, and durationMonths onto the new battery (never resets).
 */
async function issueReplacementBatteryInTx(
  tx: Prisma.TransactionClient,
  params: {
    replacementSerial: string;
    oldUnitId: string;
    oldUnitSerial: string;
    originalWarranty: Warranty;
  },
) {
  const repUnit = await tx.batteryUnit.findUnique({
    where: { serialNumber: params.replacementSerial },
    include: { product: true },
  });

  if (!repUnit || repUnit.status !== 'IN_SHOP_STOCK') {
    throw new HttpError(400, 'Replacement battery unit must exist in shop stock');
  }
  if (repUnit.product.shopStockQty < 1) {
    throw new HttpError(400, 'Insufficient shop stock for replacement unit');
  }

  await tx.batteryUnit.update({
    where: { id: repUnit.id },
    data: {
      status: 'REPLACED',
      locationType: 'CUSTOMER',
      soldAt: params.originalWarranty.startDate,
      warrantyMonths: params.originalWarranty.durationMonths,
    },
  });

  await tx.batteryProduct.update({
    where: { id: repUnit.productId },
    data: { shopStockQty: { decrement: 1 } },
  });

  await tx.batteryUnit.update({
    where: { id: params.oldUnitId },
    data: { status: 'WARRANTY_CLAIMED' },
  });

  await tx.warranty.update({
    where: { id: params.originalWarranty.id },
    data: { status: 'CLAIMED' },
  });

  // Carry forward the exact original warranty period onto the replacement battery
  const carriedWarranty = await tx.warranty.create({
    data: {
      warrantyNumber: generateDocNumber('WRN'),
      batteryUnitId: repUnit.id,
      customerId: params.originalWarranty.customerId,
      productId: repUnit.productId,
      saleId: params.originalWarranty.saleId,
      startDate: params.originalWarranty.startDate,
      endDate: params.originalWarranty.endDate,
      durationMonths: params.originalWarranty.durationMonths,
      status: 'ACTIVE',
      isReplacementWarranty: true,
      replacedFromSerial: params.oldUnitSerial,
      parentWarrantyId: params.originalWarranty.id,
    },
  });

  return { repUnit, carriedWarranty };
}

warrantyRouter.get(
  '/warranties',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    await prisma.warranty.updateMany({
      where: { status: 'ACTIVE', endDate: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });

    const q = req.query.q ? String(req.query.q).trim() : '';
    const where: Record<string, unknown> = {};
    if (req.user!.role === USER_ROLES.DEALER && req.user!.dealerId) {
      where.sale = { dealerId: req.user!.dealerId };
    }
    if (q) {
      where.OR = [
        { warrantyNumber: { contains: q, mode: 'insensitive' } },
        { batteryUnit: { serialNumber: { contains: q, mode: 'insensitive' } } },
        { batteryUnit: { barcode: { contains: q, mode: 'insensitive' } } },
        { batteryUnit: { qrCodeId: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const warranties = await prisma.warranty.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        batteryUnit: true,
        customer: true,
        product: { include: { company: true } },
        sale: {
          select: {
            id: true,
            invoiceNumber: true,
            saleChannel: true,
            soldAt: true,
            totalAmount: true,
            paidAmount: true,
            paymentStatus: true,
            paymentMethod: true,
            paymentReference: true,
            payments: true,
          },
        },
        _count: { select: { claims: true } },
      },
    });
    res.json({ success: true, data: warranties });
  }),
);

// Warranty Recovery Check (Staff / Admin / Dealer checks Customer, Date, Payment, and Active/Expired Decision)
warrantyRouter.get(
  '/warranties/recovery/:query',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const q = String(req.params.query).trim();
    if (!q) {
      throw new HttpError(400, 'Battery Barcode or Serial Number is required');
    }

    const now = new Date();
    await prisma.warranty.updateMany({
      where: { status: 'ACTIVE', endDate: { lt: now } },
      data: { status: 'EXPIRED' },
    });

    const unit = await prisma.batteryUnit.findFirst({
      where: {
        OR: [
          { serialNumber: { equals: q, mode: 'insensitive' } },
          { barcode: { equals: q, mode: 'insensitive' } },
          { qrCodeId: { equals: q, mode: 'insensitive' } },
        ],
      },
      orderBy: { soldAt: 'desc' },
      include: {
        product: { include: { company: true } },
        warranty: {
          include: {
            customer: true,
            sale: {
              include: {
                invoice: { select: { id: true } },
                payments: { orderBy: { paidAt: 'desc' } },
                items: {
                  include: {
                    product: { include: { company: true } },
                    units: { select: { id: true, serialNumber: true, barcode: true } },
                  },
                },
              },
            },
            claims: {
              orderBy: { claimedAt: 'desc' },
              include: { replacementUnit: { select: { serialNumber: true, qrCodeId: true } } },
            },
          },
        },
      },
    });

    if (!unit) {
      throw new HttpError(404, `No battery found for Barcode or Serial Number "${q}"`);
    }

    const w = unit.warranty;
    if (!w) {
      res.json({
        success: true,
        data: {
          unit: {
            serialNumber: unit.serialNumber,
            barcode: unit.barcode || unit.serialNumber,
            barcodePhotoUrl: unit.barcodePhotoUrl ?? null,
            qrCodeId: unit.qrCodeId,
            status: unit.status,
            locationType: unit.locationType,
            product: unit.product,
          },
          customer: null,
          sale: null,
          warranty: null,
          decision: {
            canProvideWarranty: false,
            decisionCode: 'NOT_SOLD',
            message: 'Battery is still in shop or dealer stock. Warranty starts only after customer purchase.',
          },
        },
      });
      return;
    }

    const isCurrentlyValid = w.status === 'ACTIVE' && w.endDate >= now;
    const daysDiff = Math.ceil((w.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    const monthsRemaining = Math.max(0, Number((daysDiff / 30.4375).toFixed(1)));
    const monthsOverdue = daysDiff < 0 ? Number((Math.abs(daysDiff) / 30.4375).toFixed(1)) : 0;

    const replacedClaim = w.claims.find((c) => c.status === 'REPLACED' && c.replacementUnit);

    res.json({
      success: true,
      data: {
        unit: {
          serialNumber: unit.serialNumber,
          barcode: unit.barcode || unit.serialNumber,
          barcodePhotoUrl: unit.barcodePhotoUrl ?? null,
          qrCodeId: unit.qrCodeId,
          status: unit.status,
          locationType: unit.locationType,
          product: unit.product,
        },
        customer: w.customer,
        sale: {
          id: w.sale.id,
          invoiceId: w.sale.invoice?.id ?? null,
          invoiceNumber: w.sale.invoiceNumber,
          saleChannel: w.sale.saleChannel,
          soldAt: w.sale.soldAt,
          subtotal: Number(w.sale.subtotal),
          discount: Number(w.sale.discount),
          taxAmount: Number(w.sale.taxAmount),
          totalAmount: Number(w.sale.totalAmount),
          paidAmount: Number(w.sale.paidAmount),
          balanceDue: Math.max(0, Number(w.sale.totalAmount) - Number(w.sale.paidAmount)),
          paymentStatus: w.sale.paymentStatus,
          paymentMethod: w.sale.paymentMethod,
          paymentReference: w.sale.paymentReference,
          payments: w.sale.payments,
          totalBatteriesInBill: w.sale.items.reduce((sum, item) => sum + item.quantity, 0),
          items: w.sale.items.map((item) => ({
            id: item.id,
            productName: item.product.name,
            companyName: item.product.company.name,
            quantity: item.quantity,
            unitPrice: Number(item.unitPrice),
            lineTotal: Number(item.lineTotal),
            barcodes: item.units.map((u) => u.barcode || u.serialNumber),
          })),
        },
        warranty: {
          warrantyNumber: w.warrantyNumber,
          status: w.status,
          startDate: w.startDate,
          endDate: w.endDate,
          durationMonths: w.durationMonths,
          daysRemaining: Math.max(0, daysDiff),
          daysOverdue: daysDiff < 0 ? Math.abs(daysDiff) : 0,
          monthsRemaining,
          monthsOverdue,
          isCurrentlyValid,
          isReplacementWarranty: w.isReplacementWarranty,
          replacedFromSerial: w.replacedFromSerial,
          claims: w.claims,
        },
        decision: isCurrentlyValid
          ? {
              canProvideWarranty: true,
              decisionCode: 'PROVIDE_WARRANTY',
              message: w.isReplacementWarranty
                ? `WARRANTY IS ACTIVE (CARRIED FORWARD from ${w.replacedFromSerial}) — Original ${w.durationMonths} Months limit • ${monthsRemaining} Months remaining (valid until ${w.endDate.toDateString()}).`
                : `WARRANTY IS ACTIVE — ${w.durationMonths} Months limit • ${monthsRemaining} Months remaining (valid until ${w.endDate.toDateString()}).`,
            }
          : {
              canProvideWarranty: false,
              decisionCode: 'WARRANTY_EXPIRED',
              message:
                w.status === 'CLAIMED' && replacedClaim?.replacementUnit
                  ? `REPLACED ALREADY — Old battery was replaced with ${replacedClaim.replacementUnit.serialNumber}. Original warranty continues on ${replacedClaim.replacementUnit.serialNumber} until ${w.endDate.toDateString()}.`
                  : w.status === 'CLAIMED' || w.status === 'VOID'
                    ? `WARRANTY IS NOT ACTIVE (${w.status}) — ${w.durationMonths} Months limit already used. Replacement battery cannot be given.`
                    : `WARRANTY IS NOT ACTIVE (EXPIRED) — ${w.durationMonths} Months limit ended on ${w.endDate.toDateString()} (${monthsOverdue} Months ago). Replacement battery cannot be given.`,
            },
      },
    });
  }),
);

warrantyRouter.get(
  '/claims',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const where =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { warranty: { sale: { dealerId: req.user!.dealerId } } }
        : {};

    const claims = await prisma.warrantyClaim.findMany({
      where,
      orderBy: { claimedAt: 'desc' },
      take: 50,
      include: {
        warranty: true,
        batteryUnit: { include: { product: { include: { company: true } } } },
        replacementUnit: { select: { id: true, serialNumber: true, qrCodeId: true } },
        customer: true,
      },
    });
    res.json({ success: true, data: claims });
  }),
);

warrantyRouter.post(
  '/claims',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const serialOrQr = String(req.body?.serialOrQr ?? '').trim();
    const issueDescription = String(req.body?.issueDescription ?? '').trim();

    if (!serialOrQr || !issueDescription) {
      throw new HttpError(400, 'serialOrQr and issueDescription are required');
    }

    const unit = await prisma.batteryUnit.findFirst({
      where: {
        OR: [
          { serialNumber: { equals: serialOrQr, mode: 'insensitive' } },
          { barcode: { equals: serialOrQr, mode: 'insensitive' } },
          { qrCodeId: { equals: serialOrQr, mode: 'insensitive' } },
        ],
      },
      include: { warranty: true },
    });

    if (!unit || !unit.warranty) {
      throw new HttpError(404, 'No retail warranty found for this battery unit');
    }

    const now = new Date();
    if (unit.warranty.endDate < now || unit.warranty.status === 'EXPIRED') {
      if (unit.warranty.status === 'ACTIVE') {
        await prisma.warranty.update({
          where: { id: unit.warranty.id },
          data: { status: 'EXPIRED' },
        });
      }
      throw new HttpError(
        400,
        `Warranty ${unit.warranty.warrantyNumber} expired on ${unit.warranty.endDate.toDateString()}. Claims are not allowed after warranty expiration.`,
      );
    }

    if (unit.warranty.status !== 'ACTIVE') {
      throw new HttpError(
        400,
        `Warranty ${unit.warranty.warrantyNumber} is ${unit.warranty.status} and cannot be claimed.`,
      );
    }

    const claim = await prisma.$transaction(async (tx) => {
      const replacementSerial = req.body?.replacementSerial
        ? String(req.body.replacementSerial).trim().toUpperCase()
        : null;

      let replacementUnitId: string | null = null;
      let initialStatus: ClaimStatus = 'PENDING';
      let resolvedAt: Date | null = null;

      if (replacementSerial) {
        if (req.user!.role !== USER_ROLES.ADMIN && req.user!.role !== USER_ROLES.STAFF) {
          throw new HttpError(403, 'Only Shop Admin or Staff can issue a replacement battery');
        }
        const { repUnit } = await issueReplacementBatteryInTx(tx, {
          replacementSerial,
          oldUnitId: unit.id,
          oldUnitSerial: unit.serialNumber,
          originalWarranty: unit.warranty!,
        });

        replacementUnitId = repUnit.id;
        initialStatus = 'REPLACED';
        resolvedAt = new Date();
      }

      return tx.warrantyClaim.create({
        data: {
          claimNumber: generateDocNumber('CLM'),
          warrantyId: unit.warranty!.id,
          batteryUnitId: unit.id,
          customerId: unit.warranty!.customerId,
          reportedByUserId: req.user!.userId,
          issueDescription,
          status: initialStatus,
          replacementUnitId,
          resolvedAt,
          resolutionNotes: replacementSerial
            ? `Replaced with new battery ${replacementSerial}`
            : null,
        },
        include: {
          warranty: true,
          batteryUnit: { include: { product: true } },
          replacementUnit: true,
          customer: true,
        },
      });
    });

    res.status(201).json({ success: true, data: claim });
  }),
);

warrantyRouter.patch(
  '/claims/:id',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN, USER_ROLES.STAFF),
  asyncHandler(async (req, res) => {
    const claimId = String(req.params.id);
    const status = String(req.body?.status ?? '') as ClaimStatus;
    const resolutionNotes = req.body?.resolutionNotes ? String(req.body.resolutionNotes).trim() : null;
    const replacementSerial = req.body?.replacementSerial
      ? String(req.body.replacementSerial).trim().toUpperCase()
      : null;

    if (!['APPROVED', 'REPLACED', 'REJECTED'].includes(status)) {
      throw new HttpError(400, 'Status must be APPROVED, REPLACED, or REJECTED');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.warrantyClaim.findUnique({
        where: { id: claimId },
        include: { warranty: true, batteryUnit: true },
      });
      if (!claim) {
        throw new HttpError(404, 'Warranty claim not found');
      }

      if (
        (status === 'APPROVED' || status === 'REPLACED') &&
        (claim.warranty.status !== 'ACTIVE' || claim.warranty.endDate < new Date())
      ) {
        if (claim.warranty.status === 'ACTIVE' && claim.warranty.endDate < new Date()) {
          await tx.warranty.update({
            where: { id: claim.warrantyId },
            data: { status: 'EXPIRED' },
          });
        }
        throw new HttpError(
          400,
          `Warranty ${claim.warranty.warrantyNumber} is NOT active (${claim.warranty.status}). Replacement battery cannot be given.`,
        );
      }

      let replacementUnitId: string | null = null;
      if (status === 'REPLACED') {
        if (!replacementSerial) {
          throw new HttpError(400, 'Replacement battery serial number is required');
        }
        const { repUnit } = await issueReplacementBatteryInTx(tx, {
          replacementSerial,
          oldUnitId: claim.batteryUnitId,
          oldUnitSerial: claim.batteryUnit.serialNumber,
          originalWarranty: claim.warranty,
        });
        replacementUnitId = repUnit.id;
      }

      return tx.warrantyClaim.update({
        where: { id: claimId },
        data: {
          status,
          resolutionNotes,
          replacementUnitId,
          resolvedAt: new Date(),
        },
        include: {
          warranty: true,
          batteryUnit: { include: { product: true } },
          replacementUnit: true,
          customer: true,
        },
      });
    });

    res.json({ success: true, data: updated });
  }),
);

export { warrantyRouter };
