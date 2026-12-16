import { Router } from 'express';
import QRCode from 'qrcode';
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
  buildRequestOrigin,
  generateBarcodeDataUrl,
  generatePermanentQrId,
  resolveUnitIdByCode,
} from '../utils/codes';

const catalogRouter = Router();

// Battery Companies
catalogRouter.get(
  '/companies',
  authenticateToken,
  asyncHandler(async (_req, res) => {
    const companies = await prisma.batteryCompany.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { products: true } } },
    });
    res.json({ success: true, data: companies });
  }),
);

catalogRouter.post(
  '/companies',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    if (!name || !code) {
      throw new HttpError(400, 'Company name and code are required');
    }

    const company = await prisma.batteryCompany.create({
      data: {
        name,
        code,
        country: req.body?.country ? String(req.body.country).trim() : null,
        supportPhone: req.body?.supportPhone ? String(req.body.supportPhone).trim() : null,
        website: req.body?.website ? String(req.body.website).trim() : null,
      },
    });
    res.status(201).json({ success: true, data: company });
  }),
);

// Battery Products
catalogRouter.get(
  '/products',
  authenticateToken,
  asyncHandler(async (_req, res) => {
    const products = await prisma.batteryProduct.findMany({
      orderBy: { name: 'asc' },
      include: {
        company: true,
        _count: { select: { units: true } },
      },
    });
    res.json({ success: true, data: products });
  }),
);

catalogRouter.post(
  '/products',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const companyId = String(req.body?.companyId ?? '');
    const name = String(req.body?.name ?? '').trim();
    const sku = String(req.body?.sku ?? '').trim().toUpperCase();
    const modelCode = String(req.body?.modelCode ?? '').trim().toUpperCase();
    const capacityAh = Number(req.body?.capacityAh);
    const voltage = Number(req.body?.voltage ?? 12);
    const warrantyMonths = Number(req.body?.warrantyMonths ?? 36);
    const purchasePrice = Number(req.body?.purchasePrice);
    const wholesalePrice = Number(req.body?.wholesalePrice);
    const retailPrice = Number(req.body?.retailPrice);
    const lowStockThreshold = Number(req.body?.lowStockThreshold ?? 5);

    if (!companyId || !name || !sku || !modelCode || Number.isNaN(capacityAh) || warrantyMonths <= 0) {
      throw new HttpError(400, 'Valid companyId, name, sku, modelCode, capacityAh, and warrantyMonths are required');
    }

    if ([purchasePrice, wholesalePrice, retailPrice].some((v) => Number.isNaN(v) || v < 0)) {
      throw new HttpError(400, 'Valid non-negative prices are required');
    }

    const product = await prisma.batteryProduct.create({
      data: {
        companyId,
        name,
        sku,
        modelCode,
        capacityAh,
        voltage,
        warrantyMonths,
        purchasePrice,
        wholesalePrice,
        retailPrice,
        lowStockThreshold,
      },
      include: { company: true },
    });
    res.status(201).json({ success: true, data: product });
  }),
);

catalogRouter.patch(
  '/products/:id',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const data: Record<string, unknown> = {};
    if (req.body?.warrantyMonths !== undefined) data.warrantyMonths = Number(req.body.warrantyMonths);
    if (req.body?.retailPrice !== undefined) data.retailPrice = Number(req.body.retailPrice);
    if (req.body?.wholesalePrice !== undefined) data.wholesalePrice = Number(req.body.wholesalePrice);
    if (req.body?.purchasePrice !== undefined) data.purchasePrice = Number(req.body.purchasePrice);
    if (req.body?.lowStockThreshold !== undefined) data.lowStockThreshold = Number(req.body.lowStockThreshold);

    const updated = await prisma.batteryProduct.update({
      where: { id: String(req.params.id) },
      data,
      include: { company: true },
    });
    res.json({ success: true, data: updated });
  }),
);

// Battery Serial Units & QR Codes
catalogRouter.get(
  '/units',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const search = req.query.q ? String(req.query.q).trim() : '';
    const status = req.query.status ? String(req.query.status) : undefined;
    const productId = req.query.productId ? String(req.query.productId) : undefined;

    const where: Record<string, unknown> = {};
    if (req.user!.role === USER_ROLES.DEALER) {
      if (!req.user!.dealerId) {
        res.json({ success: true, data: [] });
        return;
      }
      where.dealerId = req.user!.dealerId;
    }
    if (status) where.status = status;
    if (productId) where.productId = productId;
    if (search) {
      where.OR = [
        { serialNumber: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
        { qrCodeId: { contains: search, mode: 'insensitive' } },
      ];
    }

    const units = await prisma.batteryUnit.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 250,
      select: {
        id: true,
        serialNumber: true,
        barcode: true,
        qrCodeId: true,
        status: true,
        locationType: true,
        dealerId: true,
        warrantyMonths: true,
        dealerWarrantyMonths: true,
        dealerWarrantyStartDate: true,
        dealerWarrantyEndDate: true,
        transferredToDealerAt: true,
        soldAt: true,
        createdAt: true,
        product: { include: { company: true } },
        dealer: { select: { id: true, name: true, code: true } },
        warranty: {
          select: {
            id: true,
            warrantyNumber: true,
            status: true,
            durationMonths: true,
            startDate: true,
            endDate: true,
          },
        },
      },
    });
    res.json({ success: true, data: units });
  }),
);

catalogRouter.get(
  '/units/lookup/:code',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code).trim();
    const unit = await prisma.batteryUnit.findFirst({
      where: {
        OR: [
          { serialNumber: { equals: code, mode: 'insensitive' } },
          { barcode: { equals: code, mode: 'insensitive' } },
          { qrCodeId: { equals: code, mode: 'insensitive' } },
        ],
      },
      include: {
        product: { include: { company: true } },
        dealer: { select: { id: true, name: true, code: true } },
        warranty: { include: { customer: true, claims: true } },
      },
    });

    if (!unit) {
      throw new HttpError(404, `No battery unit found for serial or QR code "${code}"`);
    }

    res.json({ success: true, data: unit });
  }),
);

catalogRouter.get(
  '/units/:code/qr',
  authenticateToken,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code).trim();
    const unit = await prisma.batteryUnit.findFirst({
      where: {
        OR: [{ id: code }, { serialNumber: code }, { qrCodeId: code }],
      },
      include: { product: { include: { company: true } } },
    });

    if (!unit) {
      throw new HttpError(404, 'Battery unit not found');
    }

    const host = req.get('host') || 'localhost:4000';
    const protocol = req.protocol || 'http';
    const publicWarrantyUrl = `${protocol}://${host}/warranty/${encodeURIComponent(unit.qrCodeId)}`;
    const qrDataUrl = await QRCode.toDataURL(publicWarrantyUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });

    res.json({
      success: true,
      data: {
        serialNumber: unit.serialNumber,
        qrCodeId: unit.qrCodeId,
        publicWarrantyUrl,
        qrDataUrl,
        productName: unit.product.name,
        companyName: unit.product.company.name,
      },
    });
  }),
);

catalogRouter.get(
  '/units/:code/barcode',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code).trim();
    const resolvedUnitId = await resolveUnitIdByCode(prisma, code);
    const unit = resolvedUnitId
      ? await prisma.batteryUnit.findUnique({
          where: { id: resolvedUnitId },
          include: {
            product: { include: { company: true } },
            dealer: { select: { id: true, name: true, code: true } },
            warranty: {
              select: {
                warrantyNumber: true,
                status: true,
                durationMonths: true,
                startDate: true,
                endDate: true,
                claims: {
                  where: { status: 'REPLACED' },
                  orderBy: { claimedAt: 'desc' },
                  take: 1,
                  select: {
                    replacementUnit: { select: { serialNumber: true, barcode: true } },
                  },
                },
              },
            },
          },
        })
      : null;

    if (!unit) {
      throw new HttpError(404, 'Battery unit not found');
    }

    const now = new Date();
    const isDealer = req.user!.role === USER_ROLES.DEALER;
    const belongsToDealer = isDealer ? unit.dealerId === req.user!.dealerId : true;
    // Dealers cannot print standalone barcode stickers (especially Owner/sold batteries)
    const canPrint = !isDealer;

    const isWarrantyActive = Boolean(
      unit.warranty && unit.warranty.status === 'ACTIVE' && unit.warranty.endDate >= now,
    );
    const warrantyStatus = unit.warranty
      ? isWarrantyActive
        ? 'ACTIVE'
        : unit.warranty.status === 'CLAIMED'
          ? 'CLAIMED'
          : 'EXPIRED'
      : 'NOT_SOLD';

    const barcode = unit.barcode || unit.serialNumber;
    const barcodeDataUrl =
      canPrint || belongsToDealer ? await generateBarcodeDataUrl(barcode) : null;
    const origin = buildRequestOrigin(req);
    const publicWarrantyUrl = `${origin}/warranty/${encodeURIComponent(barcode)}`;
    const printUrl = canPrint
      ? `${origin}/barcodes/print?codes=${encodeURIComponent(barcode)}&title=${encodeURIComponent(unit.product.name)}&brand=${encodeURIComponent(unit.product.company.name)}&warranty=${encodeURIComponent(String(unit.warrantyMonths ?? unit.product.warrantyMonths))}`
      : null;

    const replacedWithSerial =
      unit.warranty?.claims?.[0]?.replacementUnit?.barcode ||
      unit.warranty?.claims?.[0]?.replacementUnit?.serialNumber ||
      null;

    const dealerWarrantyStart = unit.dealerWarrantyStartDate ?? unit.transferredToDealerAt;
    const dealerWarrantyMonths =
      unit.dealerWarrantyMonths ?? unit.warrantyMonths ?? unit.product.warrantyMonths;
    const dealerWarrantyEnd = dealerWarrantyStart
      ? unit.dealerWarrantyEndDate ?? addMonths(dealerWarrantyStart, dealerWarrantyMonths)
      : null;
    const showDealerWarranty =
      Boolean(dealerWarrantyStart && dealerWarrantyEnd) &&
      (!isDealer || unit.dealerId === req.user!.dealerId);
    const dealerWarranty =
      showDealerWarranty && dealerWarrantyStart && dealerWarrantyEnd
        ? {
            isActive: dealerWarrantyEnd >= now,
            durationMonths: dealerWarrantyMonths,
            startDate: dealerWarrantyStart,
            endDate: dealerWarrantyEnd,
            dealerName: unit.dealer?.name ?? null,
            dealerCode: unit.dealer?.code ?? null,
          }
        : null;

    res.json({
      success: true,
      data: {
        serialNumber: unit.serialNumber,
        barcode,
        qrCodeId: unit.qrCodeId,
        status: unit.status,
        locationType: unit.locationType,
        belongsToDealer,
        isSoldByOwner: unit.status === 'SOLD_TO_CUSTOMER' && !unit.dealerId,
        canPrint,
        barcodeDataUrl,
        publicWarrantyUrl,
        printUrl,
        productName: unit.product.name,
        companyName: unit.product.company.name,
        capacityAh: unit.product.capacityAh,
        voltage: unit.product.voltage,
        warrantyMonths: unit.warrantyMonths ?? unit.product.warrantyMonths,
        warrantyStatus,
        isWarrantyActive,
        replacedWithSerial,
        warrantyNumber: unit.warranty?.warrantyNumber ?? null,
        warrantyDurationMonths: unit.warranty?.durationMonths ?? null,
        warrantyStartDate: unit.warranty?.startDate ?? null,
        warrantyEndDate: unit.warranty?.endDate ?? null,
        dealerWarranty,
      },
    });
  }),
);

// Manufacturer Battery Barcode Generator (Batch Generate Stickers + Optional Add to Live Stock)
catalogRouter.post(
  '/barcodes/generate',
  authenticateToken,
  requireRole(USER_ROLES.ADMIN),
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const productId = req.body?.productId ? String(req.body.productId).trim() : '';
    const rawPrefix = req.body?.prefix ? String(req.body.prefix).trim() : '';
    const saveToStock = Boolean(req.body?.saveToStock);
    const customCodes: string[] = Array.isArray(req.body?.customCodes)
      ? req.body.customCodes.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean)
      : [];
    const quantity = customCodes.length > 0 ? customCodes.length : Math.floor(Number(req.body?.quantity ?? 5));

    if (quantity <= 0 || quantity > 50) {
      throw new HttpError(400, 'Barcode quantity must be between 1 and 50');
    }

    let product = productId
      ? await prisma.batteryProduct.findUnique({
          where: { id: productId },
          include: { company: true },
        })
      : null;

    if (productId && !product) {
      throw new HttpError(404, 'Selected battery product not found');
    }
    if (saveToStock && !product) {
      throw new HttpError(400, 'Select a battery product model to save generated barcodes into stock');
    }
    if (saveToStock && req.user!.role !== USER_ROLES.ADMIN) {
      throw new HttpError(403, 'Only Admin can add manufactured barcodes directly into live stock');
    }

    const companyName = product?.company.name ?? (String(req.body?.brandName ?? 'BatteryPro Mfg').trim() || 'BatteryPro Mfg');
    const productName = product?.name ?? (String(req.body?.productName ?? 'Manufactured Battery').trim() || 'Manufactured Battery');
    const warrantyMonths = Number(req.body?.warrantyMonths || product?.warrantyMonths || 36);
    const capacityAh = product?.capacityAh ?? 0;
    const voltage = product?.voltage ?? 12;

    const cleanPrefix = (
      rawPrefix ||
      (product ? `${product.company.code}${product.sku}` : 'MFG-BAT')
    )
      .replace(/[^A-Za-z0-9-]/g, '')
      .toUpperCase()
      .slice(0, 10) || 'MFG';

    const stamp = `${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
    const codes =
      customCodes.length > 0
        ? Array.from(new Set(customCodes))
        : Array.from(
            { length: quantity },
            (_, idx) => `${cleanPrefix}-${stamp}-${String(idx + 1).padStart(2, '0')}`,
          );

    if (saveToStock && product) {
      await prisma.$transaction(async (tx) => {
        const existing = await tx.batteryUnit.findMany({
          where: {
            OR: [
              { serialNumber: { in: codes, mode: 'insensitive' } },
              { barcode: { in: codes, mode: 'insensitive' } },
            ],
          },
          select: { serialNumber: true, barcode: true },
        });
        if (existing.length > 0) {
          throw new HttpError(
            409,
            `Barcode/Serial already exists: ${existing.map((e) => e.barcode || e.serialNumber).join(', ')}`,
          );
        }

        for (const code of codes) {
          await tx.batteryUnit.create({
            data: {
              serialNumber: code,
              barcode: code,
              qrCodeId: generatePermanentQrId(code),
              productId: product!.id,
              warrantyMonths,
              status: 'IN_SHOP_STOCK',
              locationType: 'SHOP',
            },
          });
        }

        await tx.batteryProduct.update({
          where: { id: product!.id },
          data: { shopStockQty: { increment: codes.length } },
        });
      });
    }

    const labels = await Promise.all(
      codes.map(async (code) => ({
        code,
        serialNumber: code,
        barcode: code,
        barcodeDataUrl: await generateBarcodeDataUrl(code),
        productName,
        companyName,
        capacityAh,
        voltage,
        warrantyMonths,
      })),
    );

    const origin = buildRequestOrigin(req);
    const printUrl = `${origin}/barcodes/print?codes=${encodeURIComponent(codes.join(','))}&title=${encodeURIComponent(productName)}&brand=${encodeURIComponent(companyName)}&warranty=${encodeURIComponent(String(warrantyMonths))}`;

    res.status(201).json({
      success: true,
      data: {
        labels,
        savedToStockCount: saveToStock ? codes.length : 0,
        printUrl,
      },
    });
  }),
);

// Inventory Overview (Live Shop + Per-Dealer + Movements)
catalogRouter.get(
  '/inventory',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && !req.user!.dealerId) {
      res.json({
        success: true,
        data: {
          shopInventory: [],
          dealerInventory: [],
          summary: {
            totalShopUnits: 0,
            totalDealerUnits: 0,
            totalSoldUnits: 0,
            lowStockCount: 0,
            stockPurchaseValue: 0,
            stockRetailValue: 0,
          },
          recentMovements: [],
        },
      });
      return;
    }

    if (req.user!.role === USER_ROLES.DEALER && req.user!.dealerId) {
      const dealerId = req.user!.dealerId;
      const [dealerStocks, dealerSoldCount, dealerSaleItems] = await Promise.all([
        prisma.dealerStock.findMany({
          where: { dealerId },
          include: { product: { include: { company: true } } },
          orderBy: { product: { name: 'asc' } },
        }),
        prisma.batteryUnit.count({
          where: { status: 'SOLD_TO_CUSTOMER', saleItem: { sale: { dealerId } } },
        }),
        prisma.saleItem.findMany({
          where: { sale: { dealerId } },
          orderBy: { sale: { soldAt: 'desc' } },
          take: 15,
          include: {
            product: { select: { name: true } },
            sale: {
              select: {
                invoiceNumber: true,
                soldAt: true,
                customer: { select: { fullName: true } },
              },
            },
          },
        }),
      ]);

      const totalDealerUnits = dealerStocks.reduce((sum, row) => sum + row.quantity, 0);
      const stockRetailValue = dealerStocks.reduce(
        (sum, row) => sum + row.quantity * Number(row.product.retailPrice),
        0,
      );

      res.json({
        success: true,
        data: {
          shopInventory: [],
          dealerInventory: dealerStocks,
          summary: {
            totalShopUnits: 0,
            totalDealerUnits,
            totalSoldUnits: dealerSoldCount,
            lowStockCount: dealerStocks.filter((d) => d.quantity <= 2).length,
            stockPurchaseValue: 0,
            stockRetailValue,
          },
          recentMovements: dealerSaleItems.map((item) => ({
            id: `sale-${item.id}`,
            type: 'SALE_OUT',
            qtyChange: -item.quantity,
            productName: item.product.name,
            docNumber: item.sale.invoiceNumber,
            partyName: item.sale.customer.fullName,
            date: item.sale.soldAt.toISOString(),
          })),
        },
      });
      return;
    }

    const [
      shopInventory,
      dealerInventory,
      unitCounts,
      recentPurchases,
      recentSales,
      recentTransfers,
    ] = await Promise.all([
      prisma.batteryProduct.findMany({
        where: { isActive: true },
        include: { company: true },
        orderBy: { name: 'asc' },
      }),
      prisma.dealerStock.findMany({
        include: {
          dealer: { select: { id: true, name: true, code: true } },
          product: { include: { company: true } },
        },
        orderBy: [{ dealer: { name: 'asc' } }, { product: { name: 'asc' } }],
      }),
      prisma.batteryUnit.groupBy({
        by: ['productId', 'status'],
        _count: { _all: true },
      }),
      prisma.purchaseItem.findMany({
        orderBy: { purchase: { purchasedAt: 'desc' } },
        take: 10,
        include: {
          product: { select: { name: true } },
          purchase: {
            select: {
              purchaseNumber: true,
              purchasedAt: true,
              supplier: { select: { name: true } },
            },
          },
        },
      }),
      prisma.saleItem.findMany({
        orderBy: { sale: { soldAt: 'desc' } },
        take: 10,
        include: {
          product: { select: { name: true } },
          sale: {
            select: {
              invoiceNumber: true,
              soldAt: true,
              customer: { select: { fullName: true } },
            },
          },
        },
      }),
      prisma.dealerTransferItem.findMany({
        orderBy: { transfer: { transferredAt: 'desc' } },
        take: 10,
        include: {
          product: { select: { name: true } },
          transfer: {
            select: {
              transferNumber: true,
              transferredAt: true,
              dealer: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    const statusByProduct = new Map<
      string,
      { shopCount: number; dealerCount: number; soldCount: number }
    >();
    let totalSoldUnits = 0;
    for (const row of unitCounts) {
      const entry = statusByProduct.get(row.productId) ?? {
        shopCount: 0,
        dealerCount: 0,
        soldCount: 0,
      };
      if (row.status === 'IN_SHOP_STOCK') entry.shopCount += row._count._all;
      if (row.status === 'WITH_DEALER') entry.dealerCount += row._count._all;
      if (row.status === 'SOLD_TO_CUSTOMER') {
        entry.soldCount += row._count._all;
        totalSoldUnits += row._count._all;
      }
      statusByProduct.set(row.productId, entry);
    }

    const enrichedShopInventory = shopInventory.map((p) => {
      const counts = statusByProduct.get(p.id) ?? { shopCount: 0, dealerCount: 0, soldCount: 0 };
      return {
        ...p,
        dealerStockQty: counts.dealerCount,
        soldQty: counts.soldCount,
      };
    });

    const totalShopUnits = shopInventory.reduce((sum, p) => sum + p.shopStockQty, 0);
    const totalDealerUnits = dealerInventory.reduce((sum, d) => sum + d.quantity, 0);
    const lowStockCount = shopInventory.filter((p) => p.shopStockQty <= p.lowStockThreshold).length;
    const stockPurchaseValue = shopInventory.reduce(
      (sum, p) => sum + p.shopStockQty * Number(p.purchasePrice),
      0,
    );
    const stockRetailValue = shopInventory.reduce(
      (sum, p) => sum + p.shopStockQty * Number(p.retailPrice),
      0,
    );

    const recentMovements = [
      ...recentPurchases.map((item) => ({
        id: `pur-${item.id}`,
        type: 'PURCHASE_IN' as const,
        qtyChange: item.quantity,
        productName: item.product.name,
        docNumber: item.purchase.purchaseNumber,
        partyName: item.purchase.supplier.name,
        date: item.purchase.purchasedAt.toISOString(),
      })),
      ...recentSales.map((item) => ({
        id: `sale-${item.id}`,
        type: 'SALE_OUT' as const,
        qtyChange: -item.quantity,
        productName: item.product.name,
        docNumber: item.sale.invoiceNumber,
        partyName: item.sale.customer.fullName,
        date: item.sale.soldAt.toISOString(),
      })),
      ...recentTransfers.map((item) => ({
        id: `trf-${item.id}`,
        type: 'DEALER_TRANSFER' as const,
        qtyChange: -item.quantity,
        productName: item.product.name,
        docNumber: item.transfer.transferNumber,
        partyName: item.transfer.dealer.name,
        date: item.transfer.transferredAt.toISOString(),
      })),
    ]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 20);

    res.json({
      success: true,
      data: {
        shopInventory: enrichedShopInventory,
        dealerInventory,
        summary: {
          totalShopUnits,
          totalDealerUnits,
          totalSoldUnits,
          lowStockCount,
          stockPurchaseValue,
          stockRetailValue,
        },
        recentMovements,
      },
    });
  }),
);

export { catalogRouter };
