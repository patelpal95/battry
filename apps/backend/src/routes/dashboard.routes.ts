import { Router } from 'express';
import { USER_ROLES } from '@batterypro/shared';
import { prisma } from '../lib/prisma';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth';
import { asyncHandler } from '../utils/codes';

const dashboardRouter = Router();

dashboardRouter.get(
  '/',
  authenticateToken,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = req.user!;

    if (user.role === USER_ROLES.DEALER && user.dealerId) {
      const [dealer, stockRows, sales, unitsWithDealer] = await Promise.all([
        prisma.dealer.findUnique({ where: { id: user.dealerId } }),
        prisma.dealerStock.findMany({
          where: { dealerId: user.dealerId },
          include: { product: { include: { company: true } } },
        }),
        prisma.sale.findMany({
          where: { dealerId: user.dealerId },
          include: { customer: true, items: { include: { product: true } } },
          orderBy: { soldAt: 'desc' },
          take: 10,
        }),
        prisma.batteryUnit.count({
          where: { dealerId: user.dealerId, status: 'WITH_DEALER' },
        }),
      ]);

      const totalStockQty = stockRows.reduce((sum, row) => sum + row.quantity, 0);
      const totalSalesAmount = sales.reduce((sum, s) => sum + Number(s.totalAmount), 0);

      res.json({
        success: true,
        data: {
          role: user.role,
          dealer,
          kpis: {
            dealerStockQty: totalStockQty,
            availableUnitsCount: unitsWithDealer,
            recentSalesCount: sales.length,
            recentSalesAmount: totalSalesAmount,
            outstandingBalance: Number(dealer?.outstandingBalance ?? 0),
          },
          dealerStocks: stockRows,
          recentSales: sales,
        },
      });
      return;
    }

    const [
      products,
      dealerStocksAgg,
      activeWarranties,
      openClaims,
      salesAgg,
      dealersAgg,
      suppliersAgg,
      recentSales,
      unitCounts,
    ] = await Promise.all([
      prisma.batteryProduct.findMany({
        where: { isActive: true },
        include: { company: true },
      }),
      prisma.dealerStock.aggregate({ _sum: { quantity: true } }),
      prisma.warranty.count({ where: { status: 'ACTIVE' } }),
      prisma.warrantyClaim.count({ where: { status: { in: ['PENDING', 'APPROVED'] } } }),
      prisma.sale.aggregate({ _sum: { totalAmount: true, paidAmount: true }, _count: true }),
      prisma.dealer.aggregate({ _sum: { outstandingBalance: true }, _count: true }),
      prisma.supplier.aggregate({ _sum: { outstandingPayable: true } }),
      prisma.sale.findMany({
        orderBy: { soldAt: 'desc' },
        take: 6,
        include: {
          customer: true,
          dealer: true,
          items: { include: { product: true } },
        },
      }),
      prisma.batteryUnit.groupBy({
        by: ['status'],
        _count: true,
      }),
    ]);

    const totalShopStock = products.reduce((sum, p) => sum + p.shopStockQty, 0);
    const lowStockProducts = products.filter((p) => p.shopStockQty <= p.lowStockThreshold);

    res.json({
      success: true,
      data: {
        role: user.role,
        kpis: {
          totalShopStock,
          totalDealerStock: dealerStocksAgg._sum.quantity ?? 0,
          activeWarranties,
          openClaims,
          totalSalesCount: salesAgg._count,
          totalRevenue: Number(salesAgg._sum.totalAmount ?? 0),
          totalCollected: Number(salesAgg._sum.paidAmount ?? 0),
          dealerReceivables: Number(dealersAgg._sum.outstandingBalance ?? 0),
          supplierPayables: Number(suppliersAgg._sum.outstandingPayable ?? 0),
          totalDealers: dealersAgg._count,
        },
        unitStatusBreakdown: unitCounts.map((u) => ({ status: u.status, count: u._count })),
        lowStockProducts,
        recentSales,
      },
    });
  }),
);

export { dashboardRouter };
