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

    if (user.role === USER_ROLES.DEALER && !user.dealerId) {
      res.json({
        success: true,
        data: {
          role: user.role,
          dealer: null,
          kpis: {
            dealerStockQty: 0,
            availableUnitsCount: 0,
            recentSalesCount: 0,
            recentSalesAmount: 0,
            outstandingBalance: 0,
            customerCreditDue: 0,
          },
          dealerStocks: [],
          recentSales: [],
          creditReminders: [],
        },
      });
      return;
    }

    if (user.role === USER_ROLES.DEALER && user.dealerId) {
      const [dealer, stockRows, sales, unitsWithDealer, dealerCreditInvoices] = await Promise.all([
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
        prisma.invoice.findMany({
          where: {
            sale: {
              dealerId: user.dealerId,
              paymentStatus: { in: ['PARTIAL', 'UNPAID'] },
            },
          },
          orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }],
          take: 10,
          include: { sale: { include: { customer: true } } },
        }),
      ]);

      const totalStockQty = stockRows.reduce((sum, row) => sum + row.quantity, 0);
      const totalSalesAmount = sales.reduce((sum, s) => sum + Number(s.totalAmount), 0);
      const nowMs = Date.now();
      const creditReminders = dealerCreditInvoices
        .map((inv) => {
          const balanceDue = Math.max(0, Number(inv.sale.totalAmount) - Number(inv.sale.paidAmount));
          const dueAt = inv.dueDate ?? inv.issuedAt;
          const diffDays = Math.ceil((dueAt.getTime() - nowMs) / (1000 * 60 * 60 * 24));
          return {
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            saleId: inv.saleId,
            customer: inv.sale.customer,
            totalAmount: Number(inv.sale.totalAmount),
            paidAmount: Number(inv.sale.paidAmount),
            balanceDue,
            dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
            reminderStatus: diffDays <= 0 ? 'OVERDUE' : diffDays <= 3 ? 'DUE_SOON' : 'OPEN',
            daysLeft: diffDays,
          };
        })
        .filter((r) => r.balanceDue > 0.01);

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
            customerCreditDue: creditReminders.reduce((sum, r) => sum + r.balanceDue, 0),
          },
          dealerStocks: stockRows,
          recentSales: sales,
          creditReminders,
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
      purchasesAgg,
      dealersAgg,
      suppliersAgg,
      recentSales,
      unitCounts,
      shopCreditInvoices,
    ] = await Promise.all([
      prisma.batteryProduct.findMany({
        where: { isActive: true },
        include: { company: true },
      }),
      prisma.dealerStock.aggregate({ _sum: { quantity: true } }),
      prisma.warranty.count({ where: { status: 'ACTIVE', sale: { dealerId: null } } }),
      prisma.warrantyClaim.count({
        where: { status: { in: ['PENDING', 'APPROVED'] }, warranty: { sale: { dealerId: null } } },
      }),
      prisma.sale.aggregate({
        where: { dealerId: null },
        _sum: { totalAmount: true, paidAmount: true },
        _count: true,
      }),
      prisma.purchase.aggregate({ _sum: { totalAmount: true, paidAmount: true }, _count: true }),
      prisma.dealer.aggregate({ _sum: { outstandingBalance: true }, _count: true }),
      prisma.supplier.aggregate({ _sum: { outstandingPayable: true } }),
      prisma.sale.findMany({
        where: { dealerId: null },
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
      prisma.invoice.findMany({
        where: {
          sale: { dealerId: null, paymentStatus: { in: ['PARTIAL', 'UNPAID'] } },
        },
        orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }],
        take: 15,
        include: { sale: { include: { customer: true } } },
      }),
    ]);

    const totalShopStock = products.reduce((sum, p) => sum + p.shopStockQty, 0);
    const lowStockProducts = products.filter((p) => p.shopStockQty <= p.lowStockThreshold);
    const grossSales = Number(salesAgg._sum.totalAmount ?? 0);
    const totalPurchases = Number(purchasesAgg._sum.totalAmount ?? 0);
    const totalRevenue = Number((grossSales - totalPurchases).toFixed(2));
    const customerCreditDue = Number((grossSales - Number(salesAgg._sum.paidAmount ?? 0)).toFixed(2));
    const nowMs = Date.now();
    const creditReminders = shopCreditInvoices
      .map((inv) => {
        const balanceDue = Math.max(0, Number(inv.sale.totalAmount) - Number(inv.sale.paidAmount));
        const dueAt = inv.dueDate ?? inv.issuedAt;
        const diffDays = Math.ceil((dueAt.getTime() - nowMs) / (1000 * 60 * 60 * 24));
        return {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          saleId: inv.saleId,
          customer: inv.sale.customer,
          totalAmount: Number(inv.sale.totalAmount),
          paidAmount: Number(inv.sale.paidAmount),
          balanceDue,
          dueDate: inv.dueDate ? inv.dueDate.toISOString() : null,
          reminderStatus: diffDays <= 0 ? 'OVERDUE' : diffDays <= 3 ? 'DUE_SOON' : 'OPEN',
          daysLeft: diffDays,
        };
      })
      .filter((r) => r.balanceDue > 0.01);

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
          totalPurchasesCount: purchasesAgg._count,
          grossSales,
          totalPurchases,
          totalRevenue,
          totalCollected: Number(salesAgg._sum.paidAmount ?? 0),
          customerCreditDue,
          dealerReceivables: Number(dealersAgg._sum.outstandingBalance ?? 0),
          supplierPayables: Number(suppliersAgg._sum.outstandingPayable ?? 0),
          totalDealers: dealersAgg._count,
        },
        unitStatusBreakdown: unitCounts.map((u) => ({ status: u.status, count: u._count })),
        lowStockProducts,
        recentSales,
        creditReminders,
      },
    });
  }),
);

export { dashboardRouter };
