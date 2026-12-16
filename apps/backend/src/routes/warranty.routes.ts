import { ClaimStatus, Prisma, type Warranty } from '@prisma/client';
import { Router } from 'express';
import { USER_ROLES } from '@batterypro/shared';
import { prisma } from '../lib/prisma';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { HttpError, addMonths, asyncHandler, generateDocNumber, resolveUnitIdByCode } from '../utils/codes';

const warrantyRouter = Router();

function resolveDealerOwnerWarranty(unit: {
  dealerWarrantyStartDate: Date | null;
  dealerWarrantyEndDate: Date | null;
  dealerWarrantyMonths: number | null;
  transferredToDealerAt: Date | null;
  warrantyMonths: number | null;
  product: { warrantyMonths: number };
}) {
  const startDate = unit.dealerWarrantyStartDate ?? unit.transferredToDealerAt;
  if (!startDate) return null;
  const durationMonths =
    unit.dealerWarrantyMonths ?? unit.warrantyMonths ?? unit.product.warrantyMonths;
  const endDate = unit.dealerWarrantyEndDate ?? addMonths(startDate, durationMonths);
  const now = new Date();
  const daysDiff = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  return {
    startDate,
    endDate,
    durationMonths,
    daysRemaining: Math.max(0, daysDiff),
    monthsRemaining: Math.max(0, Number((daysDiff / 30.4375).toFixed(1))),
    monthsOverdue: daysDiff < 0 ? Number((Math.abs(daysDiff) / 30.4375).toFixed(1)) : 0,
    isActive: endDate >= now,
  };
}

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
    dealerId?: string | null;
  },
) {
  const repUnit = await tx.batteryUnit.findFirst({
    where: {
      OR: [
        { serialNumber: { equals: params.replacementSerial, mode: 'insensitive' } },
        { barcode: { equals: params.replacementSerial, mode: 'insensitive' } },
        { qrCodeId: { equals: params.replacementSerial, mode: 'insensitive' } },
      ],
    },
    include: { product: true },
  });

  if (params.dealerId) {
    if (!repUnit || repUnit.status !== 'WITH_DEALER' || repUnit.dealerId !== params.dealerId) {
      throw new HttpError(400, 'Replacement battery unit must exist in your dealer stock');
    }
    const dealerStock = await tx.dealerStock.findUnique({
      where: { dealerId_productId: { dealerId: params.dealerId, productId: repUnit.productId } },
    });
    if (!dealerStock || dealerStock.quantity < 1) {
      throw new HttpError(400, 'Insufficient dealer stock for replacement unit');
    }
    await tx.dealerStock.update({
      where: { dealerId_productId: { dealerId: params.dealerId, productId: repUnit.productId } },
      data: { quantity: { decrement: 1 } },
    });
  } else {
    if (!repUnit || repUnit.status !== 'IN_SHOP_STOCK') {
      throw new HttpError(400, 'Replacement battery unit must exist in shop stock');
    }
    if (repUnit.product.shopStockQty < 1) {
      throw new HttpError(400, 'Insufficient shop stock for replacement unit');
    }
    await tx.batteryProduct.update({
      where: { id: repUnit.productId },
      data: { shopStockQty: { decrement: 1 } },
    });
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
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where: Record<string, unknown> = {};
    if (req.user!.role === USER_ROLES.DEALER && req.user!.dealerId) {
      where.sale = { dealerId: req.user!.dealerId };
    } else {
      where.sale = { dealerId: null };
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
    const resolvedUnitId = await resolveUnitIdByCode(prisma, q);

    const unit = resolvedUnitId
      ? await prisma.batteryUnit.findUnique({
          where: { id: resolvedUnitId },
          include: {
            product: { include: { company: true } },
            dealer: { select: { id: true, name: true, code: true } },
            transferItem: {
              include: {
                transfer: { select: { transferNumber: true, transferredAt: true } },
              },
            },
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
        })
      : null;

    if (!unit) {
      throw new HttpError(404, `No battery found for Barcode or Serial Number "${q}"`);
    }

    const rawDealerWarranty =
      req.user!.role !== USER_ROLES.DEALER || unit.dealerId === req.user!.dealerId
        ? resolveDealerOwnerWarranty(unit)
        : null;
    const dealerWarranty = rawDealerWarranty
      ? {
          ...rawDealerWarranty,
          dealerName: unit.dealer?.name ?? null,
          dealerCode: unit.dealer?.code ?? null,
          transferNumber: unit.transferItem?.transfer?.transferNumber ?? null,
          transferredAt: unit.transferItem?.transfer?.transferredAt ?? null,
        }
      : null;

    const w = unit.warranty;
    if (!w) {
      const noCustomerDecision = dealerWarranty
        ? dealerWarranty.isActive
          ? {
              canProvideWarranty: true,
              decisionCode: 'DEALER_WARRANTY_ACTIVE',
              message: `OWNER → DEALER WARRANTY IS ACTIVE (${dealerWarranty.durationMonths} Months, valid until ${dealerWarranty.endDate.toDateString()}). Dealer → Customer retail warranty starts separately when Dealer sells to a customer.`,
            }
          : {
              canProvideWarranty: false,
              decisionCode: 'DEALER_WARRANTY_EXPIRED',
              message: `OWNER → DEALER WARRANTY EXPIRED on ${dealerWarranty.endDate.toDateString()}. Dealer has not sold this battery to a retail customer.`,
            }
        : {
            canProvideWarranty: false,
            decisionCode: 'IN_SHOP_STOCK',
            message:
              'Battery is still in Main Shop Stock. Warranty starts when sold to a Dealer or retail Customer.',
          };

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
          dealerWarranty,
          customer: null,
          sale: null,
          warranty: null,
          decision: noCustomerDecision,
        },
      });
      return;
    }

    const isCurrentlyValid = w.status === 'ACTIVE' && w.endDate >= now;
    const daysDiff = Math.ceil((w.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    const monthsRemaining = Math.max(0, Number((daysDiff / 30.4375).toFixed(1)));
    const monthsOverdue = daysDiff < 0 ? Number((Math.abs(daysDiff) / 30.4375).toFixed(1)) : 0;

    const replacedClaim = w.claims.find((c) => c.status === 'REPLACED' && c.replacementUnit);
    const hideOtherStoreCustomer =
      (req.user!.role === USER_ROLES.DEALER && w.sale.dealerId !== req.user!.dealerId) ||
      (req.user!.role !== USER_ROLES.DEALER && w.sale.dealerId !== null);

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
        dealerWarranty,
        customer: hideOtherStoreCustomer ? null : w.customer,
        sale: hideOtherStoreCustomer
          ? null
          : {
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
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { warranty: { sale: { dealerId: req.user!.dealerId } } }
        : { warranty: { sale: { dealerId: null } } };

    const claims = await prisma.warrantyClaim.findMany({
      where,
      orderBy: { claimedAt: 'desc' },
      take: 50,
      include: {
        warranty: true,
        batteryUnit: { include: { product: { include: { company: true } } } },
        replacementUnit: { select: { id: true, serialNumber: true, qrCodeId: true } },
        dealerClaim: { select: { id: true, claimNumber: true, status: true } },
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
      include: { warranty: { include: { sale: { select: { dealerId: true } } } } },
    });

    if (!unit || !unit.warranty) {
      throw new HttpError(404, 'No retail warranty found for this battery unit');
    }

    if (req.user!.role === USER_ROLES.DEALER) {
      if (!req.user!.dealerId || unit.warranty.sale.dealerId !== req.user!.dealerId) {
        throw new HttpError(403, 'Dealers can only submit claims for batteries sold by their own dealer account');
      }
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
        if (
          req.user!.role !== USER_ROLES.ADMIN &&
          req.user!.role !== USER_ROLES.STAFF &&
          req.user!.role !== USER_ROLES.DEALER
        ) {
          throw new HttpError(403, 'Not authorized to issue a replacement battery');
        }
        const { repUnit } = await issueReplacementBatteryInTx(tx, {
          replacementSerial,
          oldUnitId: unit.id,
          oldUnitSerial: unit.serialNumber,
          originalWarranty: unit.warranty!,
          dealerId: req.user!.role === USER_ROLES.DEALER ? req.user!.dealerId : null,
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
  requireRole(USER_ROLES.ADMIN, USER_ROLES.STAFF, USER_ROLES.DEALER),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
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
        include: {
          warranty: { include: { sale: { select: { dealerId: true } } } },
          batteryUnit: true,
        },
      });
      if (!claim) {
        throw new HttpError(404, 'Warranty claim not found');
      }
      if (
        req.user!.role === USER_ROLES.DEALER &&
        (!req.user!.dealerId || claim.warranty.sale.dealerId !== req.user!.dealerId)
      ) {
        throw new HttpError(403, 'Access denied to this warranty claim');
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
          dealerId: req.user!.role === USER_ROLES.DEALER ? req.user!.dealerId : null,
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

// Dealer -> Owner / Company Warranty Claims (separate from Customer -> Dealer retail warranty!)
warrantyRouter.get(
  '/dealer-claims/check/:query',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const q = String(req.params.query).trim();
    if (!q) {
      throw new HttpError(400, 'Battery barcode or serial number is required');
    }

    const resolvedUnitId = await resolveUnitIdByCode(prisma, q);
    const unit = resolvedUnitId
      ? await prisma.batteryUnit.findUnique({
          where: { id: resolvedUnitId },
          include: {
            product: { include: { company: true } },
            dealer: { select: { id: true, name: true, code: true, phone: true } },
            transferItem: {
              include: {
                transfer: { select: { id: true, transferNumber: true, transferredAt: true } },
              },
            },
            warranty: {
              select: {
                warrantyNumber: true,
                status: true,
                startDate: true,
                endDate: true,
                durationMonths: true,
                sale: { select: { dealerId: true, invoiceNumber: true, soldAt: true } },
              },
            },
          },
        })
      : null;

    if (!unit) {
      throw new HttpError(404, `No battery found for "${q}"`);
    }

    const unitDealerId = unit.dealerId ?? unit.warranty?.sale?.dealerId ?? null;
    if (req.user!.role === USER_ROLES.DEALER && unitDealerId !== req.user!.dealerId) {
      throw new HttpError(403, 'You can only check Owner warranty on batteries transferred to your dealer account');
    }

    const ownerWarranty = resolveDealerOwnerWarranty(unit);
    res.json({
      success: true,
      data: {
        unit: {
          serialNumber: unit.serialNumber,
          barcode: unit.barcode || unit.serialNumber,
          qrCodeId: unit.qrCodeId,
          status: unit.status,
          product: unit.product,
        },
        dealer: unit.dealer,
        transfer: unit.transferItem?.transfer ?? null,
        ownerWarranty,
        customerWarranty: unit.warranty
          ? {
              warrantyNumber: unit.warranty.warrantyNumber,
              status: unit.warranty.status,
              startDate: unit.warranty.startDate,
              endDate: unit.warranty.endDate,
              durationMonths: unit.warranty.durationMonths,
              invoiceNumber: unit.warranty.sale.invoiceNumber,
            }
          : null,
        decision: !ownerWarranty
          ? {
              canApproveAndReplace: false,
              message:
                'NOT TRANSFERRED TO DEALER — No Owner-to-Dealer warranty exists for this battery. Claim cannot be approved.',
            }
          : ownerWarranty.isActive
            ? {
                canApproveAndReplace: true,
                message: `OWNER → DEALER WARRANTY IS ACTIVE (${ownerWarranty.durationMonths} Months from ${ownerWarranty.startDate.toDateString()}, ${ownerWarranty.monthsRemaining} Months remaining until ${ownerWarranty.endDate.toDateString()}) — Replacement allowed.`,
              }
            : {
                canApproveAndReplace: false,
                message: `OWNER → DEALER WARRANTY EXPIRED on ${ownerWarranty.endDate.toDateString()} (${ownerWarranty.monthsOverdue} Months ago). Warranty will NOT be approved for Dealer.`,
              },
      },
    });
  }),
);

warrantyRouter.get(
  '/dealer-claims',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where: Prisma.DealerWarrantyClaimWhereInput =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { dealerId: req.user!.dealerId }
        : {};

    const rows = await prisma.dealerWarrantyClaim.findMany({
      where,
      orderBy: { claimedAt: 'desc' },
      take: 100,
      include: {
        dealer: { select: { id: true, name: true, code: true, phone: true } },
        batteryUnit: {
          include: {
            product: { include: { company: true } },
            transferItem: {
              include: {
                transfer: { select: { id: true, transferNumber: true, transferredAt: true } },
              },
            },
          },
        },
        replacementUnit: {
          select: {
            id: true,
            serialNumber: true,
            barcode: true,
            qrCodeId: true,
            dealerWarrantyEndDate: true,
          },
        },
        customerClaim: {
          select: { id: true, claimNumber: true, claimedAt: true, issueDescription: true },
        },
        submittedByUser: { select: { id: true, fullName: true } },
        reviewedByUser: { select: { id: true, fullName: true } },
      },
    });

    res.json({
      success: true,
      data: rows.map((row) => ({
        ...row,
        ownerWarranty: resolveDealerOwnerWarranty(row.batteryUnit),
      })),
    });
  }),
);

warrantyRouter.post(
  '/dealer-claims',
  authenticateToken,
  requireRole(USER_ROLES.DEALER, USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const serialOrQr = String(req.body?.serialOrQr ?? '').trim();
    const issueDescription = String(req.body?.issueDescription ?? '').trim();
    const customerClaimId = req.body?.customerClaimId
      ? String(req.body.customerClaimId).trim()
      : null;

    if (!serialOrQr || !issueDescription) {
      throw new HttpError(400, 'Battery barcode/serial and issue description are required');
    }

    const unit = await prisma.batteryUnit.findFirst({
      where: {
        OR: [
          { serialNumber: { equals: serialOrQr, mode: 'insensitive' } },
          { barcode: { equals: serialOrQr, mode: 'insensitive' } },
          { qrCodeId: { equals: serialOrQr, mode: 'insensitive' } },
        ],
      },
      include: {
        product: { include: { company: true } },
        warranty: { include: { sale: { select: { dealerId: true } } } },
        dealerClaims: { where: { status: { in: ['PENDING', 'APPROVED', 'REPLACED'] } } },
      },
    });

    if (!unit) {
      throw new HttpError(404, `No battery unit found for "${serialOrQr}"`);
    }

    const dealerId =
      user.role === USER_ROLES.DEALER
        ? user.dealerId
        : (req.body?.dealerId ? String(req.body.dealerId).trim() : null) ??
          unit.dealerId ??
          unit.warranty?.sale?.dealerId ??
          null;

    if (!dealerId) {
      throw new HttpError(400, 'This battery is not linked to a dealer account');
    }

    if (
      user.role === USER_ROLES.DEALER &&
      unit.dealerId !== dealerId &&
      unit.warranty?.sale?.dealerId !== dealerId
    ) {
      throw new HttpError(403, 'You can only claim warranty on batteries transferred to your dealer account');
    }

    const ownerWarranty = resolveDealerOwnerWarranty(unit);
    if (!ownerWarranty) {
      throw new HttpError(
        400,
        'No Owner-to-Dealer transfer warranty record found for this battery.',
      );
    }
    if (!ownerWarranty.isActive) {
      throw new HttpError(
        400,
        `Owner-to-Dealer warranty (${ownerWarranty.durationMonths} Months) expired on ${ownerWarranty.endDate.toDateString()}. Cannot claim from Owner.`,
      );
    }

    if (unit.dealerClaims.length > 0) {
      throw new HttpError(
        409,
        `An active/resolved Owner warranty claim (${unit.dealerClaims[0].claimNumber}) already exists for this battery.`,
      );
    }

    const created = await prisma.dealerWarrantyClaim.create({
      data: {
        claimNumber: generateDocNumber('DCLM'),
        dealerId,
        batteryUnitId: unit.id,
        customerClaimId,
        submittedByUserId: user.userId,
        issueDescription,
        status: 'PENDING',
      },
      include: {
        dealer: { select: { id: true, name: true, code: true, phone: true } },
        batteryUnit: { include: { product: { include: { company: true } } } },
        customerClaim: { select: { id: true, claimNumber: true } },
      },
    });

    res.status(201).json({
      success: true,
      data: {
        ...created,
        ownerWarranty,
      },
    });
  }),
);

warrantyRouter.patch(
  '/dealer-claims/:id',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const claimId = String(req.params.id);
    const status = String(req.body?.status ?? '').toUpperCase() as ClaimStatus;
    const resolutionNotes = req.body?.resolutionNotes ? String(req.body.resolutionNotes).trim() : null;
    const replacementSerial = req.body?.replacementSerial
      ? String(req.body.replacementSerial).trim()
      : null;

    if (!['APPROVED', 'REPLACED', 'REJECTED'].includes(status)) {
      throw new HttpError(400, 'Status must be APPROVED, REPLACED, or REJECTED');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const claim = await tx.dealerWarrantyClaim.findUnique({
        where: { id: claimId },
        include: {
          batteryUnit: { include: { product: true } },
        },
      });
      if (!claim) {
        throw new HttpError(404, 'Dealer warranty claim not found');
      }
      if (claim.status === 'REPLACED' || claim.status === 'REJECTED') {
        throw new HttpError(400, `Claim ${claim.claimNumber} is already ${claim.status}`);
      }

      const ownerWarranty = resolveDealerOwnerWarranty(claim.batteryUnit);
      if ((status === 'APPROVED' || status === 'REPLACED') && (!ownerWarranty || !ownerWarranty.isActive)) {
        throw new HttpError(
          400,
          'Owner-to-Dealer warranty is expired or missing. Cannot approve/replace.',
        );
      }

      let replacementUnitId: string | null = null;
      if (status === 'REPLACED') {
        if (!replacementSerial) {
          throw new HttpError(400, 'Select a replacement battery from Shop Stock');
        }
        const repUnit = await tx.batteryUnit.findFirst({
          where: {
            OR: [
              { serialNumber: { equals: replacementSerial, mode: 'insensitive' } },
              { barcode: { equals: replacementSerial, mode: 'insensitive' } },
              { qrCodeId: { equals: replacementSerial, mode: 'insensitive' } },
            ],
          },
          include: { product: true },
        });
        if (!repUnit || repUnit.status !== 'IN_SHOP_STOCK' || repUnit.locationType !== 'SHOP') {
          throw new HttpError(400, 'Replacement battery unit must be available in Shop Stock');
        }
        if (repUnit.product.shopStockQty < 1) {
          throw new HttpError(400, `Insufficient shop stock for ${repUnit.product.name}`);
        }

        const now = new Date();
        // Return defective battery to Owner/Company as scrapped & deduct shop stock for replacement
        await tx.batteryUnit.update({
          where: { id: claim.batteryUnitId },
          data: { status: 'SCRAPPED', locationType: 'SHOP', dealerId: null },
        });
        await tx.batteryProduct.update({
          where: { id: repUnit.productId },
          data: { shopStockQty: { decrement: 1 } },
        });
        await tx.batteryUnit.update({
          where: { id: repUnit.id },
          data: {
            status: 'WITH_DEALER',
            locationType: 'DEALER',
            dealerId: claim.dealerId,
            barcode: repUnit.barcode || repUnit.serialNumber,
            transferredToDealerAt: now,
            dealerWarrantyMonths: ownerWarranty!.durationMonths,
            dealerWarrantyStartDate: ownerWarranty!.startDate,
            dealerWarrantyEndDate: ownerWarranty!.endDate,
          },
        });
        await tx.dealerStock.upsert({
          where: { dealerId_productId: { dealerId: claim.dealerId, productId: repUnit.productId } },
          update: { quantity: { increment: 1 } },
          create: { dealerId: claim.dealerId, productId: repUnit.productId, quantity: 1 },
        });
        replacementUnitId = repUnit.id;
      }

      return tx.dealerWarrantyClaim.update({
        where: { id: claimId },
        data: {
          status,
          resolutionNotes,
          replacementUnitId,
          reviewedByUserId: req.user!.userId,
          resolvedAt: new Date(),
        },
        include: {
          dealer: { select: { id: true, name: true, code: true, phone: true } },
          batteryUnit: { include: { product: { include: { company: true } } } },
          replacementUnit: {
            select: {
              id: true,
              serialNumber: true,
              barcode: true,
              qrCodeId: true,
              dealerWarrantyEndDate: true,
            },
          },
          customerClaim: { select: { id: true, claimNumber: true } },
        },
      });
    });

    res.json({ success: true, data: updated });
  }),
);

export { warrantyRouter };
