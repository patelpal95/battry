import { PaymentDirection, PaymentMethod, Prisma, SaleChannel } from '@prisma/client';
import { Router } from 'express';
import { USER_ROLES } from '@batterypro/shared';
import { prisma } from '../lib/prisma';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import {
  HttpError,
  addMonths,
  asyncHandler,
  buildInvoiceUnitBarcodes,
  buildRequestOrigin,
  generateBarcodeDataUrl,
  generateDocNumber,
  generatePermanentQrId,
} from '../utils/codes';

const operationsRouter = Router();

function getDealerCustomerScope(dealerId: string): Prisma.CustomerWhereInput {
  return {
    OR: [
      { createdByDealerId: dealerId },
      { sales: { some: { dealerId } } },
    ],
  };
}

function getShopCustomerScope(): Prisma.CustomerWhereInput {
  return {
    OR: [
      { createdByDealerId: null },
      { sales: { some: { dealerId: null } } },
    ],
  };
}

function buildCustomerCountInclude(dealerId?: string) {
  return dealerId
    ? {
        select: {
          sales: { where: { dealerId } },
          warranties: { where: { sale: { dealerId } } },
        },
      }
    : {
        select: {
          sales: { where: { dealerId: null } },
          warranties: { where: { sale: { dealerId: null } } },
        },
      };
}

function buildCustomerSearchWhere(q: string, dealerId?: string): Prisma.CustomerWhereInput | undefined {
  if (!q) return undefined;
  return {
    OR: [
      { fullName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      {
        warranties: {
          some: {
            sale: dealerId ? { dealerId } : { dealerId: null },
            batteryUnit: {
              OR: [
                { barcode: { contains: q, mode: 'insensitive' } },
                { serialNumber: { contains: q, mode: 'insensitive' } },
              ],
            },
          },
        },
      },
    ],
  };
}

async function upsertCustomerForActor(
  db: Prisma.TransactionClient | typeof prisma,
  user: NonNullable<AuthenticatedRequest['user']>,
  rawInput: Record<string, unknown>,
  rejectUnownedDealerConflict: boolean,
) {
  const fullName = String(rawInput.fullName ?? '').trim();
  const phone = String(rawInput.phone ?? '').trim();
  if (!fullName || !phone) {
    throw new HttpError(400, 'Customer fullName and phone are required');
  }

  const email = rawInput.email ? String(rawInput.email).trim() : undefined;
  const address = rawInput.address ? String(rawInput.address).trim() : undefined;
  const vehicleNumber = rawInput.vehicleNumber
    ? String(rawInput.vehicleNumber).trim().toUpperCase()
    : undefined;
  const dealerId = user.role === USER_ROLES.DEALER ? user.dealerId ?? undefined : undefined;

  if (user.role === USER_ROLES.DEALER && !dealerId) {
    throw new HttpError(403, 'Dealer account is not linked to a dealer record');
  }

  if (dealerId) {
    const existing = await db.customer.findUnique({
      where: { phone },
      include: { sales: { select: { dealerId: true } } },
    });

    if (existing) {
      const ownsCustomer =
        existing.createdByDealerId === dealerId ||
        existing.sales.some((s) => s.dealerId === dealerId);
      if (!ownsCustomer) {
        if (rejectUnownedDealerConflict) {
          throw new HttpError(
            409,
            'This phone number already belongs to another shop or dealer customer record.',
          );
        }
        return existing;
      }

      return db.customer.update({
        where: { id: existing.id },
        data: {
          fullName,
          ...(email !== undefined ? { email } : {}),
          ...(address !== undefined ? { address } : {}),
          ...(vehicleNumber !== undefined ? { vehicleNumber } : {}),
        },
        include: { _count: buildCustomerCountInclude(dealerId) },
      });
    }

    return db.customer.create({
      data: {
        fullName,
        phone,
        email: email ?? null,
        address: address ?? null,
        vehicleNumber: vehicleNumber ?? null,
        createdByDealerId: dealerId,
      },
      include: { _count: buildCustomerCountInclude(dealerId) },
    });
  }

  return db.customer.upsert({
    where: { phone },
    update: {
      fullName,
      ...(email !== undefined ? { email } : {}),
      ...(address !== undefined ? { address } : {}),
      ...(vehicleNumber !== undefined ? { vehicleNumber } : {}),
    },
    create: {
      fullName,
      phone,
      email: email ?? null,
      address: address ?? null,
      vehicleNumber: vehicleNumber ?? null,
    },
    include: { _count: buildCustomerCountInclude() },
  });
}

function parsePaymentMethod(raw: unknown, fallback: PaymentMethod = 'CREDIT'): PaymentMethod {
  const upper = String(raw ?? fallback).toUpperCase();
  return ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CREDIT'].includes(upper)
    ? (upper as PaymentMethod)
    : fallback;
}

// Live Shop / Dealer Available Cash & Balance Summary
operationsRouter.get(
  '/shop-balance',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === USER_ROLES.DEALER) {
      if (!user.dealerId) {
        res.json({
          success: true,
          data: {
            role: user.role,
            totalInflow: 0,
            totalOutflow: 0,
            availableBalance: 0,
            outstandingPayable: 0,
            creditLimit: 0,
          },
        });
        return;
      }

      const [dealer, inflowAgg, outflowAgg] = await Promise.all([
        prisma.dealer.findUnique({ where: { id: user.dealerId } }),
        prisma.payment.aggregate({
          where: {
            direction: 'CUSTOMER_PAYMENT',
            sale: { dealerId: user.dealerId },
          },
          _sum: { amount: true },
        }),
        prisma.payment.aggregate({
          where: {
            direction: 'DEALER_PAYMENT',
            dealerId: user.dealerId,
          },
          _sum: { amount: true },
        }),
      ]);

      const totalInflow = Number(inflowAgg._sum.amount ?? 0);
      const totalOutflow = Number(outflowAgg._sum.amount ?? 0);
      const availableBalance = Number((totalInflow - totalOutflow).toFixed(2));

      res.json({
        success: true,
        data: {
          role: user.role,
          totalInflow,
          totalOutflow,
          availableBalance,
          outstandingPayable: Number(dealer?.outstandingBalance ?? 0),
          creditLimit: Number(dealer?.creditLimit ?? 0),
        },
      });
      return;
    }

    const [shopCustInflow, dealerInflow, supplierOutflow, supAgg, dealerAgg] = await Promise.all([
      prisma.payment.aggregate({
        where: {
          direction: 'CUSTOMER_PAYMENT',
          OR: [{ saleId: null }, { sale: { dealerId: null } }],
        },
        _sum: { amount: true },
      }),
      prisma.payment.aggregate({
        where: { direction: 'DEALER_PAYMENT' },
        _sum: { amount: true },
      }),
      prisma.payment.aggregate({
        where: { direction: 'SUPPLIER_PAYMENT' },
        _sum: { amount: true },
      }),
      prisma.supplier.aggregate({ _sum: { outstandingPayable: true } }),
      prisma.dealer.aggregate({ _sum: { outstandingBalance: true } }),
    ]);

    const totalInflow =
      Number(shopCustInflow._sum.amount ?? 0) + Number(dealerInflow._sum.amount ?? 0);
    const totalOutflow = Number(supplierOutflow._sum.amount ?? 0);
    const availableBalance = Number((totalInflow - totalOutflow).toFixed(2));

    res.json({
      success: true,
      data: {
        role: user.role,
        totalInflow,
        totalOutflow,
        availableBalance,
        outstandingPayable: Number(supAgg._sum.outstandingPayable ?? 0),
        dealerReceivableDue: Number(dealerAgg._sum.outstandingBalance ?? 0),
      },
    });
  }),
);

// Suppliers
operationsRouter.get(
  '/suppliers',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN, USER_ROLES.STAFF),
  asyncHandler(async (_req, res) => {
    const suppliers = await prisma.supplier.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { purchases: true } } },
    });
    res.json({ success: true, data: suppliers });
  }),
);

operationsRouter.post(
  '/suppliers',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const phone = String(req.body?.phone ?? '').trim();

    if (!name || !code || !phone) {
      throw new HttpError(400, 'Supplier name, code, and phone are required');
    }

    const supplier = await prisma.supplier.create({
      data: {
        name,
        code,
        phone,
        email: req.body?.email ? String(req.body.email).trim() : null,
        address: req.body?.address ? String(req.body.address).trim() : null,
        gstNumber: req.body?.gstNumber ? String(req.body.gstNumber).trim().toUpperCase() : null,
      },
    });
    res.status(201).json({ success: true, data: supplier });
  }),
);

// Purchases (Creates unique serial units + permanent QR IDs & increments shop stock)
operationsRouter.get(
  '/purchases',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN, USER_ROLES.STAFF),
  asyncHandler(async (_req, res) => {
    const purchases = await prisma.purchase.findMany({
      orderBy: { purchasedAt: 'desc' },
      take: 50,
      include: {
        supplier: true,
        createdBy: { select: { id: true, fullName: true } },
        payments: true,
        items: {
          include: {
            product: { include: { company: true } },
            units: { select: { id: true, serialNumber: true, qrCodeId: true, status: true, warrantyMonths: true } },
          },
        },
      },
    });
    res.json({ success: true, data: purchases });
  }),
);

operationsRouter.post(
  '/purchases',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const supplierId = String(req.body?.supplierId ?? '');
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const paidAmount = Math.max(0, Number(req.body?.paidAmount ?? 0));
    const rawMethod = String(req.body?.paymentMethod ?? 'BANK_TRANSFER').toUpperCase();
    const paymentMethod: PaymentMethod = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CREDIT'].includes(rawMethod)
      ? (rawMethod as PaymentMethod)
      : 'BANK_TRANSFER';
    const paymentReference = req.body?.paymentReference
      ? String(req.body.paymentReference).trim()
      : null;
    const purchasedAt = req.body?.purchasedAt ? new Date(String(req.body.purchasedAt)) : new Date();
    const notes = req.body?.notes ? String(req.body.notes).trim() : null;

    if (Number.isNaN(purchasedAt.getTime())) {
      throw new HttpError(400, 'Invalid purchasedAt date');
    }

    if (!supplierId || items.length === 0) {
      throw new HttpError(400, 'supplierId and at least one purchase item are required');
    }

    const created = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
      if (!supplier) {
        throw new HttpError(404, 'Supplier not found');
      }

      let totalAmount = 0;
      const preparedItems: Array<{
        productId: string;
        quantity: number;
        warrantyMonths: number;
        unitCost: number;
        lineTotal: number;
        serialNumbers: string[];
        barcodes: string[];
      }> = [];

      const seenSerials = new Set<string>();

      for (const rawItem of items) {
        const productId = String(rawItem?.productId ?? '');
        let serialNumbers: string[] = Array.isArray(rawItem?.serialNumbers)
          ? rawItem.serialNumbers.map((s: unknown) => String(s).trim().toUpperCase()).filter(Boolean)
          : [];
        const requestedQty = Number(rawItem?.quantity ?? 0);

        if (!productId || (serialNumbers.length === 0 && (!Number.isInteger(requestedQty) || requestedQty <= 0))) {
          throw new HttpError(
            400,
            'Each purchase item requires productId and either serialNumbers[] or positive quantity',
          );
        }

        if (requestedQty > 500 || serialNumbers.length > 500) {
          throw new HttpError(400, 'Maximum 500 batteries per purchase item');
        }

        const product = await tx.batteryProduct.findUnique({ where: { id: productId } });
        if (!product) {
          throw new HttpError(404, `Battery product not found: ${productId}`);
        }

        // Auto-generate unique serials if user purchased by quantity without typing serials
        if (serialNumbers.length === 0) {
          const prefix = (product.sku || 'BPRO')
            .replace(/[^A-Za-z0-9]/g, '')
            .slice(0, 6)
            .toUpperCase();
          const batchStamp = `${Date.now().toString().slice(-5)}${Math.floor(10 + Math.random() * 89)}`;
          serialNumbers = Array.from(
            { length: requestedQty },
            (_, idx) => `${prefix}-${batchStamp}-${String(idx + 1).padStart(2, '0')}`,
          );
        }

        for (const sn of serialNumbers) {
          if (seenSerials.has(sn)) {
            throw new HttpError(400, `Duplicate serial number in request: ${sn}`);
          }
          seenSerials.add(sn);
        }

        const unitCost =
          rawItem?.unitCost !== undefined ? Number(rawItem.unitCost) : Number(product.purchasePrice);
        if (Number.isNaN(unitCost) || unitCost < 0) {
          throw new HttpError(400, 'Invalid unitCost');
        }

        const rawWarranty =
          rawItem?.warrantyMonths !== undefined
            ? Number(rawItem.warrantyMonths)
            : req.body?.warrantyMonths !== undefined
              ? Number(req.body.warrantyMonths)
              : product.warrantyMonths;
        if (!Number.isInteger(rawWarranty) || rawWarranty <= 0 || rawWarranty > 120) {
          throw new HttpError(400, 'Warranty time limit must be between 1 and 120 months');
        }

        const quantity = serialNumbers.length;
        const lineTotal = unitCost * quantity;
        totalAmount += lineTotal;

        const rawBarcodes: string[] = Array.isArray(rawItem?.barcodes)
          ? rawItem.barcodes.map((b: unknown) => String(b).trim())
          : [];

        preparedItems.push({
          productId,
          quantity,
          warrantyMonths: rawWarranty,
          unitCost,
          lineTotal,
          serialNumbers,
          barcodes: rawBarcodes,
        });
      }

      const existingSerials = await tx.batteryUnit.findMany({
        where: { serialNumber: { in: Array.from(seenSerials) } },
        select: { serialNumber: true },
      });
      if (existingSerials.length > 0) {
        throw new HttpError(
          409,
          `Serial number(s) already exist: ${existingSerials.map((u) => u.serialNumber).join(', ')}`,
        );
      }

      const suppliedBarcodes = preparedItems.flatMap((p) => p.barcodes).filter(Boolean);
      if (suppliedBarcodes.length > 0) {
        const existingBarcodes = await tx.batteryUnit.findMany({
          where: { barcode: { in: suppliedBarcodes, mode: 'insensitive' } },
          select: { barcode: true },
        });
        if (existingBarcodes.length > 0) {
          throw new HttpError(
            409,
            `Barcode(s) already exist: ${existingBarcodes.map((u) => u.barcode).join(', ')}`,
          );
        }
      }

      const purchase = await tx.purchase.create({
        data: {
          purchaseNumber: generateDocNumber('PUR'),
          supplierId,
          createdById: req.user!.userId,
          totalAmount,
          paidAmount,
          paymentMethod,
          paymentReference,
          purchasedAt,
          notes,
        },
      });

      for (const item of preparedItems) {
        const purchaseItem = await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            productId: item.productId,
            quantity: item.quantity,
            warrantyMonths: item.warrantyMonths,
            unitCost: item.unitCost,
            lineTotal: item.lineTotal,
          },
        });

        for (let idx = 0; idx < item.serialNumbers.length; idx++) {
          const serialNumber = item.serialNumbers[idx];
          const suppliedBarcode = item.barcodes[idx]?.trim() || null;
          await tx.batteryUnit.create({
            data: {
              serialNumber,
              barcode: suppliedBarcode,
              qrCodeId: generatePermanentQrId(serialNumber),
              productId: item.productId,
              warrantyMonths: item.warrantyMonths,
              purchaseItemId: purchaseItem.id,
              status: 'IN_SHOP_STOCK',
              locationType: 'SHOP',
            },
          });
        }

        await tx.batteryProduct.update({
          where: { id: item.productId },
          data: { shopStockQty: { increment: item.quantity } },
        });
      }

      if (paidAmount > 0) {
        await tx.payment.create({
          data: {
            paymentNumber: generateDocNumber('PAY'),
            direction: 'SUPPLIER_PAYMENT',
            amount: paidAmount,
            method: paymentMethod,
            referenceNo: paymentReference,
            notes: `Initial payment for ${purchase.purchaseNumber}`,
            purchaseId: purchase.id,
            supplierId,
            recordedById: req.user!.userId,
            paidAt: purchasedAt,
          },
        });
      }

      const unpaid = Math.max(0, totalAmount - paidAmount);
      if (unpaid > 0) {
        await tx.supplier.update({
          where: { id: supplierId },
          data: { outstandingPayable: { increment: unpaid } },
        });
      }

      return tx.purchase.findUnique({
        where: { id: purchase.id },
        include: {
          supplier: true,
          items: { include: { product: true, units: true } },
        },
      });
    });

    res.status(201).json({ success: true, data: created });
  }),
);

// Dealers & Dealer Stock Transfers (NEVER starts warranty!)
operationsRouter.get(
  '/dealers',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const where =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { id: req.user!.dealerId }
        : {};

    const dealers = await prisma.dealer.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        stocks: { include: { product: { include: { company: true } } } },
        _count: { select: { sales: true, transfers: true } },
      },
    });
    res.json({ success: true, data: dealers });
  }),
);

operationsRouter.post(
  '/dealers',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const phone = String(req.body?.phone ?? '').trim();

    if (!name || !code || !phone) {
      throw new HttpError(400, 'Dealer name, code, and phone are required');
    }

    const dealer = await prisma.dealer.create({
      data: {
        name,
        code,
        phone,
        email: req.body?.email ? String(req.body.email).trim() : null,
        address: req.body?.address ? String(req.body.address).trim() : null,
        creditLimit: Number(req.body?.creditLimit ?? 0),
      },
    });
    res.status(201).json({ success: true, data: dealer });
  }),
);

operationsRouter.get(
  '/dealers/:id/transfers',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const dealerId = String(req.params.id);
    if (req.user!.role === USER_ROLES.DEALER && req.user!.dealerId !== dealerId) {
      throw new HttpError(403, 'Access denied to another dealer transfers');
    }

    const transfers = await prisma.dealerTransfer.findMany({
      where: { dealerId },
      orderBy: { transferredAt: 'desc' },
      include: {
        items: {
          include: {
            product: true,
            units: { select: { id: true, serialNumber: true, qrCodeId: true, status: true } },
          },
        },
      },
    });
    res.json({ success: true, data: transfers });
  }),
);

const DEALER_BILL_UNIT_SELECT = {
  id: true,
  serialNumber: true,
  barcode: true,
  qrCodeId: true,
  status: true,
  dealerWarrantyMonths: true,
  dealerWarrantyStartDate: true,
  dealerWarrantyEndDate: true,
} as const;

async function attachBarcodesToDealerTransfer<
  T extends {
    items: Array<{
      units: Array<{ serialNumber: string; barcode?: string | null }>;
    }>;
  },
>(transfer: T): Promise<T> {
  const itemsWithBarcodes = await Promise.all(
    transfer.items.map(async (item) => ({
      ...item,
      units: await Promise.all(
        item.units.map(async (u) => {
          const code = (u.barcode || u.serialNumber).trim();
          return {
            ...u,
            barcode: code,
            barcodeDataUrl: await generateBarcodeDataUrl(code),
          };
        }),
      ),
    })),
  );
  return { ...transfer, items: itemsWithBarcodes };
}

async function executeDealerTransferInTx(
  tx: Prisma.TransactionClient,
  params: {
    dealerId: string;
    createdById: string;
    units: Array<{
      id: string;
      serialNumber: string;
      barcode?: string | null;
      warrantyMonths?: number | null;
      status: string;
      locationType: string;
      productId: string;
      product: {
        id: string;
        name: string;
        shopStockQty: number;
        wholesalePrice: Prisma.Decimal;
        warrantyMonths: number;
      };
    }>;
    notes: string | null;
    unitPriceOverrides?: Map<string, number>;
    paidAmount?: number;
    paymentMethod?: PaymentMethod;
    paymentReference?: string | null;
  },
) {
  const dealer = await tx.dealer.findUnique({ where: { id: params.dealerId } });
  if (!dealer) {
    throw new HttpError(404, 'Dealer not found');
  }

  for (const unit of params.units) {
    if (unit.status !== 'IN_SHOP_STOCK' || unit.locationType !== 'SHOP') {
      throw new HttpError(
        400,
        `Unit ${unit.serialNumber} is not available in shop stock (current status: ${unit.status})`,
      );
    }
  }

  const grouped = new Map<string, typeof params.units>();
  for (const unit of params.units) {
    const list = grouped.get(unit.productId) ?? [];
    list.push(unit);
    grouped.set(unit.productId, list);
  }

  let totalAmount = 0;
  for (const [productId, groupUnits] of grouped.entries()) {
    const product = groupUnits[0].product;
    if (product.shopStockQty < groupUnits.length) {
      throw new HttpError(
        400,
        `Insufficient shop stock for ${product.name}. Available: ${product.shopStockQty}, requested: ${groupUnits.length}`,
      );
    }
    const unitPrice =
      params.unitPriceOverrides?.get(productId) ?? Number(product.wholesalePrice);
    totalAmount += unitPrice * groupUnits.length;
  }

  const rawPaid = Number(params.paidAmount ?? 0);
  const effectivePaid = Number.isNaN(rawPaid)
    ? 0
    : Math.min(totalAmount, Math.max(0, Number(rawPaid.toFixed(2))));
  const effectiveMethod: PaymentMethod =
    effectivePaid === 0 && !params.paymentMethod
      ? 'CREDIT'
      : params.paymentMethod ?? (effectivePaid >= totalAmount ? 'CASH' : 'CREDIT');
  const unpaidCredit = Math.max(0, Number((totalAmount - effectivePaid).toFixed(2)));

  const createdTransfer = await tx.dealerTransfer.create({
    data: {
      transferNumber: generateDocNumber('TRF'),
      dealerId: params.dealerId,
      createdById: params.createdById,
      totalAmount,
      paidAmount: effectivePaid,
      paymentMethod: effectiveMethod,
      paymentReference: params.paymentReference ?? null,
      notes: params.notes,
    },
  });

  const transferDate = new Date();
  for (const [productId, groupUnits] of grouped.entries()) {
    const unitPrice =
      params.unitPriceOverrides?.get(productId) ?? Number(groupUnits[0].product.wholesalePrice);
    const qty = groupUnits.length;

    const transferItem = await tx.dealerTransferItem.create({
      data: {
        transferId: createdTransfer.id,
        productId,
        quantity: qty,
        unitPrice,
        lineTotal: unitPrice * qty,
      },
    });

    for (const u of groupUnits) {
      const dealerWMonths = u.warrantyMonths ?? u.product.warrantyMonths;
      const dealerWEnd = addMonths(transferDate, dealerWMonths);
      await tx.batteryUnit.update({
        where: { id: u.id },
        data: {
          status: 'WITH_DEALER',
          locationType: 'DEALER',
          dealerId: params.dealerId,
          barcode: u.barcode || u.serialNumber,
          transferItemId: transferItem.id,
          transferredToDealerAt: transferDate,
          dealerWarrantyMonths: dealerWMonths,
          dealerWarrantyStartDate: transferDate,
          dealerWarrantyEndDate: dealerWEnd,
        },
      });
    }

    await tx.batteryProduct.update({
      where: { id: productId },
      data: { shopStockQty: { decrement: qty } },
    });

    await tx.dealerStock.upsert({
      where: { dealerId_productId: { dealerId: params.dealerId, productId } },
      update: { quantity: { increment: qty } },
      create: { dealerId: params.dealerId, productId, quantity: qty },
    });
  }

  if (effectivePaid > 0) {
    await tx.payment.create({
      data: {
        paymentNumber: generateDocNumber('PAY'),
        direction: 'DEALER_PAYMENT',
        amount: effectivePaid,
        method: effectiveMethod === 'CREDIT' ? 'CASH' : effectiveMethod,
        referenceNo: params.paymentReference ?? null,
        notes: `Initial payment for Dealer Bill ${createdTransfer.transferNumber}`,
        transferId: createdTransfer.id,
        dealerId: params.dealerId,
        recordedById: params.createdById,
        paidAt: transferDate,
      },
    });
  }

  if (unpaidCredit > 0) {
    await tx.dealer.update({
      where: { id: params.dealerId },
      data: { outstandingBalance: { increment: unpaidCredit } },
    });
  }

  return tx.dealerTransfer.findUnique({
    where: { id: createdTransfer.id },
    include: {
      dealer: true,
      createdBy: { select: { id: true, fullName: true } },
      stockRequest: { select: { id: true, requestNumber: true, requestedAt: true } },
      items: {
        include: {
          product: { include: { company: true } },
          units: {
            select: DEALER_BILL_UNIT_SELECT,
          },
        },
      },
    },
  });
}

operationsRouter.post(
  '/dealers/:id/transfers',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN, USER_ROLES.STAFF),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const dealerId = String(req.params.id);
    const serialNumbers: string[] = Array.isArray(req.body?.serialNumbers)
      ? req.body.serialNumbers.map((s: unknown) => String(s).trim()).filter(Boolean)
      : [];
    const notes = req.body?.notes ? String(req.body.notes).trim() : null;

    if (serialNumbers.length === 0) {
      throw new HttpError(400, 'At least one battery serialNumber is required for transfer');
    }

    const transfer = await prisma.$transaction(async (tx) => {
      const units = await tx.batteryUnit.findMany({
        where: { serialNumber: { in: serialNumbers } },
        include: { product: true },
      });

      if (units.length !== serialNumbers.length) {
        throw new HttpError(404, 'One or more serial numbers were not found');
      }

      return executeDealerTransferInTx(tx, {
        dealerId,
        createdById: req.user!.userId,
        units,
        notes,
        paidAmount: req.body?.paidAmount !== undefined ? Number(req.body.paidAmount) : 0,
        paymentMethod: parsePaymentMethod(req.body?.paymentMethod, 'CREDIT'),
        paymentReference: req.body?.paymentReference
          ? String(req.body.paymentReference).trim()
          : null,
      });
    });

    res.status(201).json({
      success: true,
      data: transfer ? await attachBarcodesToDealerTransfer(transfer) : transfer,
    });
  }),
);

// Dealer Stock Purchase Requests -> Owner Approval -> Auto Transfer & Dealer Bill
operationsRouter.get(
  '/dealer-stock-requests',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === USER_ROLES.DEALER && !user.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : '';
    const where: Prisma.DealerStockRequestWhereInput = {};
    if (user.role === USER_ROLES.DEALER && user.dealerId) {
      where.dealerId = user.dealerId;
    }
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(statusFilter)) {
      where.status = statusFilter as 'PENDING' | 'APPROVED' | 'REJECTED';
    }

    const requests = await prisma.dealerStockRequest.findMany({
      where,
      orderBy: { requestedAt: 'desc' },
      take: 100,
      include: {
        dealer: { select: { id: true, name: true, code: true, phone: true } },
        requestedBy: { select: { id: true, fullName: true } },
        reviewedBy: { select: { id: true, fullName: true } },
        items: {
          include: {
            product: { include: { company: true } },
          },
        },
        transfer: {
          include: {
            dealer: { select: { id: true, name: true, code: true, phone: true } },
            items: {
              include: {
                product: { include: { company: true } },
                units: {
                  select: DEALER_BILL_UNIT_SELECT,
                },
              },
            },
          },
        },
      },
    });

    const enrichedRequests = await Promise.all(
      requests.map(async (reqRow) => ({
        ...reqRow,
        transfer: reqRow.transfer ? await attachBarcodesToDealerTransfer(reqRow.transfer) : null,
      })),
    );

    res.json({ success: true, data: enrichedRequests });
  }),
);

operationsRouter.post(
  '/dealer-stock-requests',
  authenticateToken,
  requireRole(USER_ROLES.DEALER, USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const dealerId =
      user.role === USER_ROLES.DEALER
        ? user.dealerId
        : req.body?.dealerId
          ? String(req.body.dealerId).trim()
          : '';
    if (!dealerId) {
      throw new HttpError(400, 'Dealer account is required to place a stock request');
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      throw new HttpError(400, 'Select at least one battery model and quantity to request');
    }

    const qtyByProduct = new Map<string, number>();
    for (const raw of rawItems) {
      const productId = String(raw?.productId ?? '').trim();
      const quantity = Number(raw?.quantity ?? 0);
      if (!productId || !Number.isInteger(quantity) || quantity <= 0) {
        throw new HttpError(400, 'Every requested battery must have a positive whole quantity');
      }
      qtyByProduct.set(productId, (qtyByProduct.get(productId) ?? 0) + quantity);
    }

    const productIds = Array.from(qtyByProduct.keys());
    const products = await prisma.batteryProduct.findMany({
      where: { id: { in: productIds } },
    });
    if (products.length !== productIds.length) {
      throw new HttpError(404, 'One or more requested battery models were not found');
    }
    const productMap = new Map(products.map((p) => [p.id, p]));
    const notes = req.body?.notes ? String(req.body.notes).trim() : null;
    const paymentMethod = parsePaymentMethod(req.body?.paymentMethod, 'CREDIT');
    const rawProposedPaid = Number(req.body?.proposedPaidAmount ?? 0);
    if (Number.isNaN(rawProposedPaid) || rawProposedPaid < 0) {
      throw new HttpError(400, 'Proposed paid amount cannot be negative');
    }

    const created = await prisma.dealerStockRequest.create({
      data: {
        requestNumber: generateDocNumber('REQ'),
        dealerId,
        requestedById: user.userId,
        paymentMethod,
        proposedPaidAmount: paymentMethod === 'CREDIT' && req.body?.proposedPaidAmount === undefined ? 0 : rawProposedPaid,
        notes,
        items: {
          create: productIds.map((productId) => {
            const prod = productMap.get(productId)!;
            const quantity = qtyByProduct.get(productId)!;
            const unitPrice = Number(prod.wholesalePrice);
            return {
              productId,
              requestedQuantity: quantity,
              quantity,
              unitPrice,
              lineTotal: unitPrice * quantity,
            };
          }),
        },
      },
      include: {
        dealer: { select: { id: true, name: true, code: true, phone: true } },
        items: { include: { product: { include: { company: true } } } },
      },
    });

    res.status(201).json({ success: true, data: created });
  }),
);

operationsRouter.patch(
  '/dealer-stock-requests/:id/approve',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const requestId = String(req.params.id);
    const reviewNotes = req.body?.reviewNotes ? String(req.body.reviewNotes).trim() : null;
    const rawOverrides = Array.isArray(req.body?.items) ? req.body.items : null;
    const hasPaidOverride = req.body?.paidAmount !== undefined && String(req.body.paidAmount).trim() !== '';
    const paidOverride = hasPaidOverride ? Number(req.body.paidAmount) : undefined;
    if (paidOverride !== undefined && (Number.isNaN(paidOverride) || paidOverride < 0)) {
      throw new HttpError(400, 'Paid amount cannot be negative');
    }
    const methodOverride = req.body?.paymentMethod
      ? parsePaymentMethod(req.body.paymentMethod)
      : undefined;
    const paymentReference = req.body?.paymentReference
      ? String(req.body.paymentReference).trim()
      : null;

    const overridesByKey = new Map<string, { quantity?: number; unitPrice?: number }>();
    if (rawOverrides) {
      for (const raw of rawOverrides) {
        const key = String(raw?.itemId || raw?.productId || '').trim();
        if (!key) continue;
        const parsedQty =
          raw?.quantity !== undefined ? Number(raw.quantity) : undefined;
        if (
          parsedQty !== undefined &&
          (!Number.isInteger(parsedQty) || parsedQty < 0)
        ) {
          throw new HttpError(400, 'Approved quantity must be 0 or a positive whole number');
        }
        const parsedPrice =
          raw?.unitPrice !== undefined ? Number(raw.unitPrice) : undefined;
        if (parsedPrice !== undefined && (Number.isNaN(parsedPrice) || parsedPrice < 0)) {
          throw new HttpError(400, 'Unit price must be zero or positive');
        }
        overridesByKey.set(key, { quantity: parsedQty, unitPrice: parsedPrice });
      }
    }

    const approved = await prisma.$transaction(async (tx) => {
      const stockReq = await tx.dealerStockRequest.findUnique({
        where: { id: requestId },
        include: {
          dealer: true,
          items: { include: { product: true } },
        },
      });
      if (!stockReq) {
        throw new HttpError(404, 'Dealer stock request not found');
      }
      if (stockReq.status !== 'PENDING') {
        throw new HttpError(400, `Stock request ${stockReq.requestNumber} is already ${stockReq.status}`);
      }

      const allocatedUnits = [];
      const unitPriceOverrides = new Map<string, number>();

      for (const item of stockReq.items) {
        const override = overridesByKey.get(item.id) ?? overridesByKey.get(item.productId);
        const approvedQty = override?.quantity !== undefined ? override.quantity : item.quantity;
        const finalUnitPrice =
          override?.unitPrice !== undefined ? override.unitPrice : Number(item.unitPrice);
        const requestedQty = item.requestedQuantity ?? item.quantity;

        if (approvedQty > item.product.shopStockQty) {
          throw new HttpError(
            400,
            `Insufficient shop stock for ${item.product.name}. Shop has ${item.product.shopStockQty}, tried to approve ${approvedQty}.`,
          );
        }

        await tx.dealerStockRequestItem.update({
          where: { id: item.id },
          data: {
            requestedQuantity: requestedQty,
            quantity: approvedQty,
            unitPrice: finalUnitPrice,
            lineTotal: finalUnitPrice * approvedQty,
          },
        });

        if (approvedQty > 0) {
          unitPriceOverrides.set(item.productId, finalUnitPrice);
          const units = await tx.batteryUnit.findMany({
            where: {
              productId: item.productId,
              status: 'IN_SHOP_STOCK',
              locationType: 'SHOP',
            },
            orderBy: { createdAt: 'asc' },
            take: approvedQty,
            include: { product: true },
          });
          if (units.length < approvedQty) {
            throw new HttpError(
              400,
              `Only ${units.length} available unit(s) in shop stock for ${item.product.name} (approved ${approvedQty}).`,
            );
          }
          allocatedUnits.push(...units);
        }
      }

      if (allocatedUnits.length === 0) {
        throw new HttpError(
          400,
          'At least 1 battery must be approved to generate a bill. Use Reject if sending 0 units.',
        );
      }

      const transfer = await executeDealerTransferInTx(tx, {
        dealerId: stockReq.dealerId,
        createdById: req.user!.userId,
        units: allocatedUnits,
        notes: reviewNotes || stockReq.notes || `Approved request ${stockReq.requestNumber}`,
        unitPriceOverrides,
        paidAmount:
          paidOverride !== undefined ? paidOverride : Number(stockReq.proposedPaidAmount ?? 0),
        paymentMethod: methodOverride ?? stockReq.paymentMethod,
        paymentReference,
      });

      const updatedReq = await tx.dealerStockRequest.update({
        where: { id: stockReq.id },
        data: {
          status: 'APPROVED',
          reviewedById: req.user!.userId,
          reviewedAt: new Date(),
          reviewNotes,
          transferId: transfer!.id,
        },
        include: {
          dealer: { select: { id: true, name: true, code: true, phone: true } },
          reviewedBy: { select: { id: true, fullName: true } },
          items: { include: { product: { include: { company: true } } } },
          transfer: {
            include: {
              dealer: true,
              items: {
                include: {
                  product: { include: { company: true } },
                  units: { select: DEALER_BILL_UNIT_SELECT },
                },
              },
            },
          },
        },
      });

      return updatedReq;
    });

    res.json({
      success: true,
      data: {
        ...approved,
        transfer: approved.transfer ? await attachBarcodesToDealerTransfer(approved.transfer) : null,
      },
    });
  }),
);

operationsRouter.patch(
  '/dealer-stock-requests/:id/reject',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const requestId = String(req.params.id);
    const reviewNotes = req.body?.reviewNotes ? String(req.body.reviewNotes).trim() : null;

    const existing = await prisma.dealerStockRequest.findUnique({ where: { id: requestId } });
    if (!existing) {
      throw new HttpError(404, 'Dealer stock request not found');
    }
    if (existing.status !== 'PENDING') {
      throw new HttpError(400, `Stock request ${existing.requestNumber} is already ${existing.status}`);
    }

    const updated = await prisma.dealerStockRequest.update({
      where: { id: requestId },
      data: {
        status: 'REJECTED',
        reviewedById: req.user!.userId,
        reviewedAt: new Date(),
        reviewNotes,
      },
      include: {
        dealer: { select: { id: true, name: true, code: true, phone: true } },
        items: { include: { product: { include: { company: true } } } },
      },
    });

    res.json({ success: true, data: updated });
  }),
);

// Dealer Stock Transfer Bills (separate from retail Customer Invoices)
operationsRouter.get(
  '/dealer-bills',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { dealerId: req.user!.dealerId }
        : {};

    const bills = await prisma.dealerTransfer.findMany({
      where,
      orderBy: { transferredAt: 'desc' },
      take: 100,
      include: {
        dealer: { select: { id: true, name: true, code: true, phone: true, address: true, outstandingBalance: true } },
        createdBy: { select: { id: true, fullName: true } },
        stockRequest: { select: { id: true, requestNumber: true, requestedAt: true } },
        items: {
          include: {
            product: { include: { company: true } },
            units: {
              select: DEALER_BILL_UNIT_SELECT,
            },
          },
        },
      },
    });

    const enrichedBills = await Promise.all(
      bills.map((bill) => attachBarcodesToDealerTransfer(bill)),
    );

    res.json({ success: true, data: enrichedBills });
  }),
);

// Customers
operationsRouter.get(
  '/customers',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const q = req.query.q ? String(req.query.q).trim() : '';

    if (user.role === USER_ROLES.DEALER && !user.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }

    const scopedDealerId = user.role === USER_ROLES.DEALER ? user.dealerId! : undefined;
    const searchWhere = buildCustomerSearchWhere(q, scopedDealerId);
    const scopeWhere = scopedDealerId
      ? getDealerCustomerScope(scopedDealerId)
      : getShopCustomerScope();
    const where: Prisma.CustomerWhereInput = searchWhere
      ? { AND: [scopeWhere, searchWhere] }
      : scopeWhere;

    const customers = await prisma.customer.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        _count: buildCustomerCountInclude(scopedDealerId),
        warranties: {
          where: scopedDealerId ? { sale: { dealerId: scopedDealerId } } : { sale: { dealerId: null } },
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            product: { select: { name: true } },
            sale: { select: { invoiceNumber: true, soldAt: true } },
            batteryUnit: {
              select: {
                serialNumber: true,
                barcode: true,
                barcodePhotoUrl: true,
              },
            },
          },
        },
      },
    });
    res.json({ success: true, data: customers });
  }),
);

operationsRouter.post(
  '/customers',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const customer = await upsertCustomerForActor(
      prisma,
      req.user!,
      (req.body ?? {}) as Record<string, unknown>,
      true,
    );
    res.status(201).json({ success: true, data: customer });
  }),
);

// Sales & Invoices (Deducts shop or dealer stock with negative-stock guard + STARTS warranty!)
operationsRouter.get(
  '/sales',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where: Prisma.SaleWhereInput =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { dealerId: req.user!.dealerId }
        : { dealerId: null };

    const sales = await prisma.sale.findMany({
      where,
      orderBy: { soldAt: 'desc' },
      take: 50,
      include: {
        customer: true,
        dealer: { select: { id: true, name: true, code: true } },
        soldByUser: { select: { id: true, fullName: true, role: true } },
        items: {
          include: {
            product: { include: { company: true } },
            units: {
              select: {
                id: true,
                serialNumber: true,
                barcode: true,
                barcodePhotoUrl: true,
                qrCodeId: true,
              },
            },
          },
        },
        warranties: true,
        invoice: true,
        payments: true,
      },
    });
    res.json({ success: true, data: sales });
  }),
);

operationsRouter.post(
  '/sales',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const customerIdInput = req.body?.customerId ? String(req.body.customerId).trim() : '';
    const inlineCustomer =
      req.body?.customer && typeof req.body.customer === 'object' ? req.body.customer : null;
    const serialNumbers: string[] = Array.isArray(req.body?.serialNumbers)
      ? req.body.serialNumbers.map((s: unknown) => String(s).trim()).filter(Boolean)
      : [];
    const rawUnitBarcodes =
      req.body?.unitBarcodes && typeof req.body.unitBarcodes === 'object'
        ? (req.body.unitBarcodes as Record<string, unknown>)
        : {};
    const unitBarcodesMap = new Map<string, string>();
    for (const [key, val] of Object.entries(rawUnitBarcodes)) {
      const cleanBarcode = String(val ?? '').trim();
      if (cleanBarcode) {
        unitBarcodesMap.set(key.trim().toUpperCase(), cleanBarcode);
      }
    }
    const rawUnitPhotos =
      req.body?.unitBarcodePhotos && typeof req.body.unitBarcodePhotos === 'object'
        ? (req.body.unitBarcodePhotos as Record<string, unknown>)
        : {};
    const unitBarcodePhotosMap = new Map<string, string>();
    for (const [key, val] of Object.entries(rawUnitPhotos)) {
      const photo = typeof val === 'string' ? val.trim() : '';
      if (photo && photo.length <= 2_500_000) {
        unitBarcodePhotosMap.set(key.trim().toUpperCase(), photo);
      }
    }
    const discount = Math.max(0, Number(req.body?.discount ?? 0));
    const taxPercent =
      req.body?.taxPercent !== undefined && String(req.body.taxPercent).trim() !== ''
        ? Math.min(100, Math.max(0, Number(req.body.taxPercent)))
        : undefined;
    const taxAmountInput = Math.max(0, Number(req.body?.taxAmount ?? 0));
    const paidAmountInput = req.body?.paidAmount !== undefined ? Number(req.body.paidAmount) : undefined;
    const rawSaleMethod = String(req.body?.paymentMethod ?? 'CASH').toUpperCase();
    const paymentMethod: PaymentMethod = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CREDIT'].includes(
      rawSaleMethod,
    )
      ? (rawSaleMethod as PaymentMethod)
      : 'CASH';
    const paymentReference = req.body?.paymentReference
      ? String(req.body.paymentReference).trim()
      : null;
    const soldAtInput = req.body?.soldAt ? new Date(String(req.body.soldAt)) : new Date();
    const rawDueDate = req.body?.dueDate ? String(req.body.dueDate).trim() : '';
    const dueDateParsed = rawDueDate ? new Date(rawDueDate) : null;
    if (dueDateParsed && Number.isNaN(dueDateParsed.getTime())) {
      throw new HttpError(400, 'Invalid credit reminder due date');
    }
    const notes = req.body?.notes ? String(req.body.notes).trim() : null;
    const ownerWarrantyMonths =
      user.role === USER_ROLES.ADMIN &&
      req.body?.warrantyMonths !== undefined &&
      String(req.body.warrantyMonths).trim() !== ''
        ? Number(req.body.warrantyMonths)
        : undefined;

    if (Number.isNaN(soldAtInput.getTime())) {
      throw new HttpError(400, 'Invalid bill date');
    }

    if (taxPercent !== undefined && Number.isNaN(taxPercent)) {
      throw new HttpError(400, 'Invalid tax percentage');
    }

    if (
      ownerWarrantyMonths !== undefined &&
      (!Number.isInteger(ownerWarrantyMonths) || ownerWarrantyMonths <= 0 || ownerWarrantyMonths > 120)
    ) {
      throw new HttpError(400, 'Warranty time limit must be between 1 and 120 months');
    }

    if ((!customerIdInput && !inlineCustomer) || serialNumbers.length === 0) {
      throw new HttpError(
        400,
        'Customer details (or customerId) and at least one battery serialNumber are required',
      );
    }

    const isDealerSale = user.role === USER_ROLES.DEALER;
    if (isDealerSale && !user.dealerId) {
      throw new HttpError(403, 'Dealer account is not linked to a dealer record');
    }

    const saleChannel: SaleChannel = isDealerSale ? 'DEALER_RETAIL' : 'SHOP_RETAIL';

    const createdSale = await prisma.$transaction(async (tx) => {
      let customer = customerIdInput
        ? await tx.customer.findUnique({ where: { id: customerIdInput } })
        : null;

      if (customer && isDealerSale && user.dealerId) {
        const allowed = await tx.customer.findFirst({
          where: { id: customer.id, ...getDealerCustomerScope(user.dealerId) },
          select: { id: true },
        });
        if (!allowed) {
          throw new HttpError(403, 'You can only bill customers belonging to your dealer account');
        }
      }

      if (!customer && inlineCustomer) {
        customer = await upsertCustomerForActor(
          tx,
          user,
          inlineCustomer as Record<string, unknown>,
          false,
        );
      }

      if (!customer) {
        throw new HttpError(404, 'Customer not found');
      }
      const customerId = customer.id;

      const units = await tx.batteryUnit.findMany({
        where: {
          OR: [
            { serialNumber: { in: serialNumbers, mode: 'insensitive' } },
            { barcode: { in: serialNumbers, mode: 'insensitive' } },
            { qrCodeId: { in: serialNumbers, mode: 'insensitive' } },
          ],
        },
        include: { product: true },
      });

      if (units.length !== serialNumbers.length) {
        throw new HttpError(404, 'One or more battery serial numbers or barcodes were not found');
      }

      for (const unit of units) {
        if (isDealerSale) {
          if (unit.status !== 'WITH_DEALER' || unit.dealerId !== user.dealerId) {
            throw new HttpError(
              403,
              `Barcode "${unit.barcode || unit.serialNumber}" is not assigned to your Dealer Stock (status: ${unit.status}). Only Owner can sell Shop barcodes.`,
            );
          }
        } else if (unit.status !== 'IN_SHOP_STOCK' || unit.locationType !== 'SHOP') {
          throw new HttpError(
            400,
            `Unit ${unit.serialNumber} is not available in shop stock (status: ${unit.status})`,
          );
        }
      }

      const grouped = new Map<string, typeof units>();
      for (const unit of units) {
        const list = grouped.get(unit.productId) ?? [];
        list.push(unit);
        grouped.set(unit.productId, list);
      }

      let subtotal = 0;
      for (const [productId, groupUnits] of grouped.entries()) {
        const product = groupUnits[0].product;
        if (isDealerSale) {
          const dealerStock = await tx.dealerStock.findUnique({
            where: { dealerId_productId: { dealerId: user.dealerId!, productId } },
          });
          if (!dealerStock || dealerStock.quantity < groupUnits.length) {
            throw new HttpError(
              400,
              `Insufficient dealer stock for ${product.name}. Available: ${dealerStock?.quantity ?? 0}`,
            );
          }
        } else if (product.shopStockQty < groupUnits.length) {
          throw new HttpError(
            400,
            `Insufficient shop stock for ${product.name}. Available: ${product.shopStockQty}`,
          );
        }
        subtotal += Number(product.retailPrice) * groupUnits.length;
      }

      if (discount > subtotal) {
        throw new HttpError(
          400,
          `Discount (₹${discount.toFixed(2)}) cannot exceed subtotal (₹${subtotal.toFixed(2)})`,
        );
      }

      const taxableValue = Math.max(0, subtotal - discount);
      const taxAmount =
        taxPercent !== undefined
          ? Number(((taxableValue * taxPercent) / 100).toFixed(2))
          : taxAmountInput;
      const totalAmount = Number((taxableValue + taxAmount).toFixed(2));
      if (
        paidAmountInput !== undefined &&
        (Number.isNaN(paidAmountInput) || paidAmountInput < 0 || paidAmountInput > totalAmount + 0.01)
      ) {
        throw new HttpError(
          400,
          `Paid amount must be between ₹0 and Final Pay (₹${totalAmount.toFixed(2)})`,
        );
      }
      const defaultPaid = paymentMethod === 'CREDIT' ? 0 : totalAmount;
      const paidAmount =
        paidAmountInput !== undefined
          ? Math.min(totalAmount, Math.max(0, paidAmountInput))
          : defaultPaid;
      const paymentStatus =
        paidAmount >= totalAmount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

      const invoiceNumber = generateDocNumber('INV');
      const soldAt = soldAtInput;
      const effectiveDueDate =
        paidAmount < totalAmount
          ? dueDateParsed ?? new Date(soldAt.getTime() + 15 * 24 * 60 * 60 * 1000)
          : null;

      const sale = await tx.sale.create({
        data: {
          invoiceNumber,
          saleChannel,
          customerId,
          dealerId: isDealerSale ? user.dealerId! : null,
          soldByUserId: user.userId,
          subtotal,
          discount,
          taxAmount,
          totalAmount,
          paidAmount,
          paymentStatus,
          paymentMethod,
          paymentReference,
          notes,
          soldAt,
        },
      });

      await tx.invoice.create({
        data: {
          invoiceNumber,
          saleId: sale.id,
          issuedAt: soldAt,
          dueDate: effectiveDueDate,
          notes,
        },
      });

      for (const [productId, groupUnits] of grouped.entries()) {
        const product = groupUnits[0].product;
        const unitPrice = Number(product.retailPrice);
        const qty = groupUnits.length;

        const saleItem = await tx.saleItem.create({
          data: {
            saleId: sale.id,
            productId,
            quantity: qty,
            unitPrice,
            lineTotal: unitPrice * qty,
          },
        });

        for (const unit of groupUnits) {
          const durationMonths = ownerWarrantyMonths ?? unit.warrantyMonths ?? product.warrantyMonths;
          const scannedBarcode =
            unitBarcodesMap.get(unit.serialNumber.toUpperCase()) ??
            (unit.barcode ? unitBarcodesMap.get(unit.barcode.toUpperCase()) : undefined);

          if (isDealerSale) {
            const assignedCode = (unit.barcode ?? unit.serialNumber).toUpperCase();
            if (
              scannedBarcode &&
              scannedBarcode.toUpperCase() !== assignedCode &&
              scannedBarcode.toUpperCase() !== unit.serialNumber.toUpperCase()
            ) {
              throw new HttpError(
                403,
                `Barcode "${scannedBarcode}" is not assigned to your Dealer Stock by Owner. Only sell battery barcodes given to you by Owner.`,
              );
            }
          }

          const finalBarcode = isDealerSale
            ? unit.barcode ?? unit.serialNumber
            : scannedBarcode ?? unit.barcode ?? unit.serialNumber;
          const scannedPhoto =
            unitBarcodePhotosMap.get(unit.serialNumber.toUpperCase()) ??
            (unit.barcode ? unitBarcodePhotosMap.get(unit.barcode.toUpperCase()) : undefined);
          const finalBarcodePhoto = scannedPhoto ?? unit.barcodePhotoUrl ?? null;

          if (scannedBarcode && scannedBarcode !== unit.barcode) {
            const conflictingUnit = await tx.batteryUnit.findFirst({
              where: {
                barcode: { equals: scannedBarcode, mode: 'insensitive' },
                id: { not: unit.id },
              },
              select: { serialNumber: true },
            });
            if (conflictingUnit) {
              throw new HttpError(
                409,
                `Barcode "${scannedBarcode}" is already registered to battery ${conflictingUnit.serialNumber}`,
              );
            }
          }

          await tx.batteryUnit.update({
            where: { id: unit.id },
            data: {
              status: 'SOLD_TO_CUSTOMER',
              locationType: 'CUSTOMER',
              saleItemId: saleItem.id,
              warrantyMonths: durationMonths,
              barcode: finalBarcode,
              barcodePhotoUrl: finalBarcodePhoto,
              soldAt,
            },
          });

          // Retail sale to final customer STARTS warranty using owner/product limit!
          await tx.warranty.create({
            data: {
              warrantyNumber: generateDocNumber('WRN'),
              batteryUnitId: unit.id,
              customerId,
              productId,
              saleId: sale.id,
              startDate: soldAt,
              endDate: addMonths(soldAt, durationMonths),
              durationMonths,
              status: 'ACTIVE',
            },
          });
        }

        if (isDealerSale) {
          await tx.dealerStock.update({
            where: { dealerId_productId: { dealerId: user.dealerId!, productId } },
            data: { quantity: { decrement: qty } },
          });
        } else {
          await tx.batteryProduct.update({
            where: { id: productId },
            data: { shopStockQty: { decrement: qty } },
          });
        }
      }

      if (paidAmount > 0) {
        await tx.payment.create({
          data: {
            paymentNumber: generateDocNumber('PAY'),
            direction: 'CUSTOMER_PAYMENT',
            amount: paidAmount,
            method: paymentMethod,
            referenceNo: paymentReference,
            saleId: sale.id,
            recordedById: user.userId,
            paidAt: soldAt,
          },
        });
      }

      return tx.sale.findUnique({
        where: { id: sale.id },
        include: {
          customer: true,
          dealer: true,
          invoice: true,
          payments: true,
          items: { include: { product: true, units: true } },
          warranties: true,
        },
      });
    });

    const unitBarcodes = createdSale ? await buildInvoiceUnitBarcodes(createdSale) : [];
    const billPublicUrl = createdSale
      ? `${buildRequestOrigin(req)}/invoice/${encodeURIComponent(createdSale.invoiceNumber)}`
      : null;

    res.status(201).json({
      success: true,
      data: createdSale ? { ...createdSale, billPublicUrl, unitBarcodes } : createdSale,
    });
  }),
);

// Invoices
operationsRouter.get(
  '/invoices',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where: Prisma.InvoiceWhereInput =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { sale: { dealerId: req.user!.dealerId } }
        : { sale: { dealerId: null } };

    const invoices = await prisma.invoice.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      take: 50,
      include: {
        sale: {
          include: {
            customer: true,
            dealer: { select: { id: true, name: true, code: true } },
            soldByUser: { select: { id: true, fullName: true, role: true } },
            items: { include: { product: { include: { company: true } }, units: true } },
            payments: { orderBy: { paidAt: 'desc' } },
            warranties: { include: { batteryUnit: true } },
          },
        },
      },
    });
    res.json({ success: true, data: invoices });
  }),
);

operationsRouter.get(
  '/invoices/:id',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const key = String(req.params.id).trim();
    const invoice = await prisma.invoice.findFirst({
      where: {
        OR: [
          { id: key },
          { invoiceNumber: { equals: key, mode: 'insensitive' } },
          { saleId: key },
          {
            sale: {
              items: {
                some: {
                  units: {
                    some: {
                      OR: [
                        { barcode: { equals: key, mode: 'insensitive' } },
                        { serialNumber: { equals: key, mode: 'insensitive' } },
                        { qrCodeId: { equals: key, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              },
            },
          },
        ],
      },
      include: {
        sale: {
          include: {
            customer: true,
            dealer: { select: { id: true, name: true, code: true, phone: true, address: true } },
            soldByUser: { select: { id: true, fullName: true, role: true } },
            items: { include: { product: { include: { company: true } }, units: true } },
            payments: { orderBy: { paidAt: 'desc' } },
            warranties: { include: { batteryUnit: true } },
          },
        },
      },
    });

    if (!invoice) {
      throw new HttpError(404, 'Invoice not found');
    }
    if (
      req.user!.role === USER_ROLES.DEALER &&
      req.user!.dealerId &&
      invoice.sale.dealerId !== req.user!.dealerId
    ) {
      throw new HttpError(403, 'Access denied to this invoice');
    }
    if (req.user!.role !== USER_ROLES.DEALER && invoice.sale.dealerId !== null) {
      throw new HttpError(
        403,
        'This customer bill belongs to a Dealer retail sale and is private to that Dealer.',
      );
    }

    const unitBarcodes = await buildInvoiceUnitBarcodes(invoice.sale);
    const billPublicUrl = `${buildRequestOrigin(req)}/invoice/${encodeURIComponent(invoice.invoiceNumber)}`;

    res.json({
      success: true,
      data: {
        ...invoice,
        billPublicUrl,
        unitBarcodes,
      },
    });
  }),
);

operationsRouter.get(
  '/invoices/:id/barcodes',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const key = String(req.params.id).trim();
    const invoice = await prisma.invoice.findFirst({
      where: {
        OR: [
          { id: key },
          { invoiceNumber: { equals: key, mode: 'insensitive' } },
          { saleId: key },
        ],
      },
      include: {
        sale: {
          include: {
            customer: true,
            items: { include: { product: true, units: true } },
            warranties: true,
          },
        },
      },
    });

    if (!invoice) {
      throw new HttpError(404, 'Invoice not found');
    }
    if (
      req.user!.role === USER_ROLES.DEALER &&
      req.user!.dealerId &&
      invoice.sale.dealerId !== req.user!.dealerId
    ) {
      throw new HttpError(403, 'Access denied to this invoice');
    }
    if (req.user!.role !== USER_ROLES.DEALER && invoice.sale.dealerId !== null) {
      throw new HttpError(
        403,
        'This customer bill belongs to a Dealer retail sale and is private to that Dealer.',
      );
    }

    const unitBarcodes = await buildInvoiceUnitBarcodes(invoice.sale);
    const billPublicUrl = `${buildRequestOrigin(req)}/invoice/${encodeURIComponent(invoice.invoiceNumber)}`;
    res.json({
      success: true,
      data: {
        invoiceNumber: invoice.invoiceNumber,
        issuedAt: invoice.issuedAt,
        billPublicUrl,
        unitBarcodes,
        customer: invoice.sale.customer,
        totalAmount: invoice.sale.totalAmount,
        paidAmount: invoice.sale.paidAmount,
        paymentStatus: invoice.sale.paymentStatus,
        paymentMethod: invoice.sale.paymentMethod,
      },
    });
  }),
);

// Credit Reminders (Unpaid / Partial Customer Bills) & Due Date Snooze
operationsRouter.get(
  '/credit-reminders',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const dealerFilter: Prisma.SaleWhereInput =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? { dealerId: req.user!.dealerId }
        : { dealerId: null };

    const creditInvoices = await prisma.invoice.findMany({
      where: {
        sale: {
          paymentStatus: { in: ['PARTIAL', 'UNPAID'] },
          ...dealerFilter,
        },
      },
      orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }],
      take: 100,
      include: {
        sale: {
          include: {
            customer: { select: { id: true, fullName: true, phone: true } },
          },
        },
      },
    });

    const nowMs = Date.now();
    const reminders = creditInvoices
      .map((inv) => {
        const balanceDue = Math.max(
          0,
          Number((Number(inv.sale.totalAmount) - Number(inv.sale.paidAmount)).toFixed(2)),
        );
        const dueAt = inv.dueDate ?? inv.issuedAt;
        const diffDays = Math.ceil((dueAt.getTime() - nowMs) / (1000 * 60 * 60 * 24));
        const reminderStatus =
          diffDays <= 0 ? 'OVERDUE' : diffDays <= 3 ? 'DUE_SOON' : 'OPEN';
        return {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          saleId: inv.saleId,
          soldAt: inv.sale.soldAt.toISOString(),
          dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
          totalAmount: Number(inv.sale.totalAmount),
          paidAmount: Number(inv.sale.paidAmount),
          balanceDue,
          paymentStatus: inv.sale.paymentStatus,
          customer: inv.sale.customer,
          reminderStatus,
          daysLeft: diffDays,
        };
      })
      .filter((r) => r.balanceDue > 0.01);

    res.json({ success: true, data: reminders });
  }),
);

operationsRouter.patch(
  '/invoices/:id/due-date',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const key = String(req.params.id).trim();
    const rawDue = req.body?.dueDate ? String(req.body.dueDate).trim() : '';
    const snoozeDays = req.body?.snoozeDays !== undefined ? Number(req.body.snoozeDays) : 0;

    const invoice = await prisma.invoice.findFirst({
      where: { OR: [{ id: key }, { invoiceNumber: { equals: key, mode: 'insensitive' } }, { saleId: key }] },
      include: { sale: true },
    });
    if (!invoice) {
      throw new HttpError(404, 'Invoice not found');
    }
    if (
      req.user!.role === USER_ROLES.DEALER &&
      req.user!.dealerId &&
      invoice.sale.dealerId !== req.user!.dealerId
    ) {
      throw new HttpError(403, 'Access denied to this invoice');
    }
    if (req.user!.role !== USER_ROLES.DEALER && invoice.sale.dealerId !== null) {
      throw new HttpError(
        403,
        'This customer bill belongs to a Dealer retail sale and is private to that Dealer.',
      );
    }

    let nextDueDate: Date;
    if (snoozeDays > 0) {
      const base = invoice.dueDate && invoice.dueDate.getTime() > Date.now() ? invoice.dueDate : new Date();
      nextDueDate = new Date(base.getTime() + snoozeDays * 24 * 60 * 60 * 1000);
    } else if (rawDue) {
      nextDueDate = new Date(rawDue);
      if (Number.isNaN(nextDueDate.getTime())) {
        throw new HttpError(400, 'Invalid due date');
      }
    } else {
      throw new HttpError(400, 'Provide dueDate or positive snoozeDays');
    }

    const updated = await prisma.invoice.update({
      where: { id: invoice.id },
      data: { dueDate: nextDueDate },
    });
    res.json({ success: true, data: updated });
  }),
);

// Payments
operationsRouter.get(
  '/payments',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({ success: true, data: [] });
      return;
    }
    const where: Prisma.PaymentWhereInput =
      req.user!.role === USER_ROLES.DEALER && req.user!.dealerId
        ? {
            OR: [
              { dealerId: req.user!.dealerId },
              { sale: { dealerId: req.user!.dealerId } },
            ],
          }
        : {
            OR: [
              { direction: { in: ['DEALER_PAYMENT', 'SUPPLIER_PAYMENT'] } },
              { direction: 'CUSTOMER_PAYMENT', saleId: null },
              { direction: 'CUSTOMER_PAYMENT', sale: { dealerId: null } },
            ],
          };

    const payments = await prisma.payment.findMany({
      where,
      orderBy: { paidAt: 'desc' },
      take: 50,
      include: {
        sale: { select: { id: true, invoiceNumber: true, totalAmount: true, paidAmount: true } },
        purchase: { select: { id: true, purchaseNumber: true, totalAmount: true } },
        dealer: { select: { id: true, name: true, code: true } },
        supplier: { select: { id: true, name: true, code: true } },
        recordedBy: { select: { id: true, fullName: true } },
      },
    });
    res.json({ success: true, data: payments });
  }),
);

operationsRouter.post(
  '/payments',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const direction = String(req.body?.direction ?? '') as PaymentDirection;
    const amount = Number(req.body?.amount);
    const rawMethod = String(req.body?.method ?? 'CASH').toUpperCase();
    const method: PaymentMethod = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CREDIT'].includes(rawMethod)
      ? (rawMethod as PaymentMethod)
      : 'CASH';
    const referenceNo = req.body?.referenceNo ? String(req.body.referenceNo).trim() : null;
    const notes = req.body?.notes ? String(req.body.notes).trim() : null;
    const saleId = req.body?.saleId ? String(req.body.saleId) : null;
    const purchaseId = req.body?.purchaseId ? String(req.body.purchaseId) : null;
    const dealerId = req.body?.dealerId ? String(req.body.dealerId) : null;
    const supplierId = req.body?.supplierId ? String(req.body.supplierId) : null;
    const paidAt = req.body?.paidAt ? new Date(String(req.body.paidAt)) : new Date();

    if (Number.isNaN(paidAt.getTime())) {
      throw new HttpError(400, 'Invalid payment date');
    }

    if (!['CUSTOMER_PAYMENT', 'DEALER_PAYMENT', 'SUPPLIER_PAYMENT'].includes(direction)) {
      throw new HttpError(400, 'Invalid payment direction');
    }
    if (user.role === USER_ROLES.DEALER && direction !== 'CUSTOMER_PAYMENT') {
      throw new HttpError(403, 'Dealers can only record customer bill payments for their own sales');
    }
    if (Number.isNaN(amount) || amount <= 0) {
      throw new HttpError(400, 'Payment amount must be greater than zero');
    }

    const payment = await prisma.$transaction(async (tx) => {
      if (direction === 'CUSTOMER_PAYMENT') {
        if (!saleId) throw new HttpError(400, 'saleId is required for CUSTOMER_PAYMENT');
        const sale = await tx.sale.findUnique({ where: { id: saleId } });
        if (!sale) throw new HttpError(404, 'Invoice / Sale not found');
        if (user.role === USER_ROLES.DEALER && sale.dealerId !== user.dealerId) {
          throw new HttpError(403, 'You can only collect payments on your own dealer invoices');
        }
        const remaining = Math.max(0, Number(sale.totalAmount) - Number(sale.paidAmount));
        if (remaining <= 0) {
          throw new HttpError(400, `Invoice ${sale.invoiceNumber} is already fully paid`);
        }
        const applied = Math.min(remaining, amount);
        const newPaid = Number(sale.paidAmount) + applied;
        await tx.sale.update({
          where: { id: saleId },
          data: {
            paidAmount: newPaid,
            paymentStatus: newPaid >= Number(sale.totalAmount) ? 'PAID' : 'PARTIAL',
            paymentMethod: method,
            paymentReference: referenceNo ?? sale.paymentReference,
          },
        });
      }

      if (direction === 'DEALER_PAYMENT') {
        if (!dealerId) throw new HttpError(400, 'dealerId is required for DEALER_PAYMENT');
        const dealer = await tx.dealer.findUnique({ where: { id: dealerId } });
        if (!dealer) throw new HttpError(404, 'Dealer not found');
        const newBal = Math.max(0, Number(dealer.outstandingBalance) - amount);
        await tx.dealer.update({
          where: { id: dealerId },
          data: { outstandingBalance: newBal },
        });
      }

      if (direction === 'SUPPLIER_PAYMENT') {
        if (!supplierId) throw new HttpError(400, 'supplierId is required for SUPPLIER_PAYMENT');
        const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
        if (!supplier) throw new HttpError(404, 'Supplier not found');
        const newPayable = Math.max(0, Number(supplier.outstandingPayable) - amount);
        await tx.supplier.update({
          where: { id: supplierId },
          data: { outstandingPayable: newPayable },
        });
        if (purchaseId) {
          const pur = await tx.purchase.findUnique({ where: { id: purchaseId } });
          if (pur) {
            const newPurPaid = Math.min(Number(pur.totalAmount), Number(pur.paidAmount) + amount);
            await tx.purchase.update({
              where: { id: purchaseId },
              data: { paidAmount: newPurPaid, paymentMethod: method },
            });
          }
        }
      }

      return tx.payment.create({
        data: {
          paymentNumber: generateDocNumber('PAY'),
          direction,
          amount,
          method,
          referenceNo,
          notes,
          saleId,
          purchaseId,
          dealerId,
          supplierId,
          recordedById: user.userId,
          paidAt,
        },
        include: {
          dealer: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          sale: { select: { id: true, invoiceNumber: true, totalAmount: true, paidAmount: true } },
          purchase: { select: { id: true, purchaseNumber: true } },
        },
      });
    });

    res.status(201).json({ success: true, data: payment });
  }),
);

// Reports & Analytics
operationsRouter.get(
  '/reports',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN, USER_ROLES.STAFF),
  asyncHandler(async (_req, res) => {
    const [
      salesByChannel,
      salesAgg,
      purchasesAgg,
      products,
      dealers,
      warrantyStats,
      claimStats,
      paymentsByDirection,
    ] = await Promise.all([
      prisma.sale.groupBy({
        by: ['saleChannel'],
        where: { dealerId: null },
        _sum: { totalAmount: true, paidAmount: true },
        _count: true,
      }),
      prisma.sale.aggregate({ where: { dealerId: null }, _sum: { totalAmount: true }, _count: true }),
      prisma.purchase.aggregate({ _sum: { totalAmount: true }, _count: true }),
      prisma.batteryProduct.findMany({
        include: { company: true },
      }),
      prisma.dealer.findMany({
        include: { stocks: true },
      }),
      prisma.warranty.groupBy({
        by: ['status'],
        _count: true,
      }),
      prisma.warrantyClaim.groupBy({
        by: ['status'],
        _count: true,
      }),
      prisma.payment.groupBy({
        by: ['direction'],
        _sum: { amount: true },
        _count: true,
      }),
    ]);

    const shopValuation = products.reduce(
      (sum, p) => sum + p.shopStockQty * Number(p.purchasePrice),
      0,
    );
    const retailPotential = products.reduce(
      (sum, p) => sum + p.shopStockQty * Number(p.retailPrice),
      0,
    );

    const grossSales = Number(salesAgg._sum.totalAmount ?? 0);
    const totalPurchases = Number(purchasesAgg._sum.totalAmount ?? 0);

    res.json({
      success: true,
      data: {
        revenueSummary: {
          grossSales,
          totalPurchases,
          netRevenue: Number((grossSales - totalPurchases).toFixed(2)),
          salesCount: salesAgg._count,
          purchaseCount: purchasesAgg._count,
        },
        salesByChannel: salesByChannel.map((row) => ({
          channel: row.saleChannel,
          count: row._count,
          totalAmount: Number(row._sum.totalAmount ?? 0),
          paidAmount: Number(row._sum.paidAmount ?? 0),
        })),
        stockValuation: {
          shopCostValue: shopValuation,
          shopRetailValue: retailPotential,
          totalShopUnits: products.reduce((sum, p) => sum + p.shopStockQty, 0),
        },
        dealerSummary: dealers.map((d) => ({
          id: d.id,
          name: d.name,
          code: d.code,
          outstandingBalance: Number(d.outstandingBalance),
          stockUnits: d.stocks.reduce((sum, s) => sum + s.quantity, 0),
        })),
        warrantyStats: warrantyStats.map((w) => ({ status: w.status, count: w._count })),
        claimStats: claimStats.map((c) => ({ status: c.status, count: c._count })),
        paymentsByDirection: paymentsByDirection.map((p) => ({
          direction: p.direction,
          count: p._count,
          totalAmount: Number(p._sum.amount ?? 0),
        })),
      },
    });
  }),
);

export { operationsRouter };
