import { Router } from 'express';
import QRCode from 'qrcode';
import { USER_ROLES } from '@batterypro/shared';
import { prisma } from '../lib/prisma';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { HttpError, asyncHandler } from '../utils/codes';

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
    if (req.user!.role === USER_ROLES.DEALER && req.user!.dealerId) {
      where.dealerId = req.user!.dealerId;
    }
    if (status) where.status = status;
    if (productId) where.productId = productId;
    if (search) {
      where.OR = [
        { serialNumber: { contains: search, mode: 'insensitive' } },
        { qrCodeId: { contains: search, mode: 'insensitive' } },
      ];
    }

    const units = await prisma.batteryUnit.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        product: { include: { company: true } },
        dealer: { select: { id: true, name: true, code: true } },
        warranty: true,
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

    if (
      req.user!.role === USER_ROLES.DEALER &&
      unit.dealerId !== req.user!.dealerId &&
      unit.locationType !== 'CUSTOMER'
    ) {
      throw new HttpError(403, 'You can only inspect units assigned to your dealer stock');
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

// Inventory Overview (Shop + Per-Dealer)
catalogRouter.get(
  '/inventory',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    if (req.user!.role === USER_ROLES.DEALER && req.user!.dealerId) {
      const dealerStocks = await prisma.dealerStock.findMany({
        where: { dealerId: req.user!.dealerId },
        include: { product: { include: { company: true } } },
        orderBy: { product: { name: 'asc' } },
      });
      res.json({
        success: true,
        data: {
          shopInventory: [],
          dealerInventory: dealerStocks,
        },
      });
      return;
    }

    const [shopInventory, dealerInventory] = await Promise.all([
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
    ]);

    res.json({
      success: true,
      data: {
        shopInventory,
        dealerInventory,
      },
    });
  }),
);

export { catalogRouter };
