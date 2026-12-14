import 'dotenv/config';
import { PrismaClient, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

async function ensureExpiredWarrantyDemo() {
  const existingExpired = await prisma.batteryUnit.findUnique({
    where: { serialNumber: 'EXD55-2026-EXP1' },
  });
  if (existingExpired) return;

  const product = await prisma.batteryProduct.findFirst({ where: { sku: 'EXD-MRED55L' } });
  const customer = await prisma.customer.findFirst();
  const staff = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!product || !customer || !staff) return;

  const oldSaleDate = new Date();
  oldSaleDate.setMonth(oldSaleDate.getMonth() - 30);
  const expiredEndDate = addMonths(oldSaleDate, 24);

  const sale = await prisma.sale.create({
    data: {
      invoiceNumber: 'INV-2024-0099',
      saleChannel: 'SHOP_RETAIL',
      customerId: customer.id,
      soldByUserId: staff.id,
      subtotal: 5200,
      discount: 0,
      taxAmount: 0,
      totalAmount: 5200,
      paidAmount: 5200,
      paymentStatus: 'PAID',
      soldAt: oldSaleDate,
      items: {
        create: [{ productId: product.id, quantity: 1, unitPrice: 5200, lineTotal: 5200 }],
      },
      invoice: {
        create: {
          invoiceNumber: 'INV-2024-0099',
          issuedAt: oldSaleDate,
          notes: 'Historical 24-month warranty (now expired)',
        },
      },
    },
    include: { items: true },
  });

  const expiredUnit = await prisma.batteryUnit.create({
    data: {
      serialNumber: 'EXD55-2026-EXP1',
      qrCodeId: 'BPRO-QR-EXD55-EXP1',
      productId: product.id,
      warrantyMonths: 24,
      status: 'SOLD_TO_CUSTOMER',
      locationType: 'CUSTOMER',
      saleItemId: sale.items[0].id,
      soldAt: oldSaleDate,
    },
  });

  await prisma.warranty.create({
    data: {
      warrantyNumber: 'WRN-2024-0099',
      batteryUnitId: expiredUnit.id,
      customerId: customer.id,
      productId: product.id,
      saleId: sale.id,
      startDate: oldSaleDate,
      endDate: expiredEndDate,
      durationMonths: 24,
      status: 'EXPIRED',
    },
  });
}

async function ensureAdminSecurityConfigured() {
  const adminUsers = await prisma.user.findMany({ where: { role: UserRole.ADMIN } });
  const defaultAdminPass = process.env.ADMIN_SEED_PASSWORD || 'BproAdmin#2026!';
  const defaultAdminPin = process.env.ADMIN_SEED_PIN || '958420';
  const [passHash, pinHash] = await Promise.all([
    bcrypt.hash(defaultAdminPass, 10),
    bcrypt.hash(defaultAdminPin, 10),
  ]);

  for (const admin of adminUsers) {
    if (!admin.adminPinHash) {
      await prisma.user.update({
        where: { id: admin.id },
        data: {
          passwordHash: passHash,
          adminPinHash: pinHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
    }
  }
}

async function main() {
  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    await ensureExpiredWarrantyDemo();
    await ensureAdminSecurityConfigured();
    console.log('Database already seeded (verified expired demo & admin security).');
    return;
  }

  console.log('Seeding BatteryPro ERP database...');

  const defaultAdminPass = process.env.ADMIN_SEED_PASSWORD || 'BproAdmin#2026!';
  const defaultAdminPin = process.env.ADMIN_SEED_PIN || '958420';

  const [adminHash, adminPinHash, staffHash, dealerHash] = await Promise.all([
    bcrypt.hash(defaultAdminPass, 10),
    bcrypt.hash(defaultAdminPin, 10),
    bcrypt.hash('Staff@123', 10),
    bcrypt.hash('Dealer@123', 10),
  ]);

  const dealerAlpha = await prisma.dealer.create({
    data: {
      name: 'Apex Auto & Inverter Hub',
      code: 'DLR-APEX',
      phone: '+91-9876501122',
      email: 'dealer@batterypro.com',
      address: '42 Industrial Estate, Ring Road',
      creditLimit: 250000,
      outstandingBalance: 18500,
    },
  });

  const dealerMetro = await prisma.dealer.create({
    data: {
      name: 'Metro Power Solutions',
      code: 'DLR-METRO',
      phone: '+91-9876503344',
      email: 'metro@powerdealers.in',
      address: '18 Station Market, Central Zone',
      creditLimit: 150000,
      outstandingBalance: 0,
    },
  });

  const adminUser = await prisma.user.create({
    data: {
      fullName: 'Vikram Mehta (Owner)',
      email: 'admin@batterypro.com',
      phone: '+91-9800000001',
      passwordHash: adminHash,
      adminPinHash,
      role: UserRole.ADMIN,
    },
  });

  const staffUser = await prisma.user.create({
    data: {
      fullName: 'Rohan Sharma (Counter Staff)',
      email: 'staff@batterypro.com',
      phone: '+91-9800000002',
      passwordHash: staffHash,
      role: UserRole.STAFF,
    },
  });

  const dealerUser = await prisma.user.create({
    data: {
      fullName: 'Apex Dealer Portal',
      email: 'dealer@batterypro.com',
      phone: '+91-9876501122',
      passwordHash: dealerHash,
      role: UserRole.DEALER,
      dealerId: dealerAlpha.id,
    },
  });

  const [exide, amaron, luminous] = await Promise.all([
    prisma.batteryCompany.create({
      data: {
        name: 'Exide Industries',
        code: 'EXD',
        country: 'India',
        supportPhone: '1800-103-5454',
        website: 'https://www.exideindustries.com',
      },
    }),
    prisma.batteryCompany.create({
      data: {
        name: 'Amaron Quanta',
        code: 'AMR',
        country: 'India',
        supportPhone: '1800-425-4848',
        website: 'https://www.amaron.in',
      },
    }),
    prisma.batteryCompany.create({
      data: {
        name: 'Luminous Power',
        code: 'LUM',
        country: 'India',
        supportPhone: '1800-103-3039',
        website: 'https://www.luminousindia.com',
      },
    }),
  ]);

  const [prodCar, prodBike, prodInverter] = await Promise.all([
    prisma.batteryProduct.create({
      data: {
        companyId: exide.id,
        name: 'Exide Mileage MRED55L',
        sku: 'EXD-MRED55L',
        modelCode: 'MRED55L-55AH',
        capacityAh: 55,
        voltage: 12,
        warrantyMonths: 48,
        purchasePrice: 4200,
        wholesalePrice: 4850,
        retailPrice: 5600,
        lowStockThreshold: 4,
        shopStockQty: 4,
      },
    }),
    prisma.batteryProduct.create({
      data: {
        companyId: amaron.id,
        name: 'Amaron Pro Rider AP-BTZ5L',
        sku: 'AMR-BTZ5L',
        modelCode: 'AP-BTZ5L-5AH',
        capacityAh: 5,
        voltage: 12,
        warrantyMonths: 24,
        purchasePrice: 950,
        wholesalePrice: 1150,
        retailPrice: 1450,
        lowStockThreshold: 5,
        shopStockQty: 3,
      },
    }),
    prisma.batteryProduct.create({
      data: {
        companyId: luminous.id,
        name: 'Luminous Red Charge RC18000',
        sku: 'LUM-RC18000',
        modelCode: 'RC18000-150AH',
        capacityAh: 150,
        voltage: 12,
        warrantyMonths: 36,
        purchasePrice: 10500,
        wholesalePrice: 11800,
        retailPrice: 13500,
        lowStockThreshold: 3,
        shopStockQty: 2,
      },
    }),
  ]);

  const supplier = await prisma.supplier.create({
    data: {
      name: 'National Battery Distributors Pvt Ltd',
      code: 'SUP-NBD',
      phone: '+91-9811122334',
      email: 'orders@nbdpower.com',
      address: 'Plot 88, Logistics Park',
      gstNumber: '27AAACN1234F1Z5',
      outstandingPayable: 12000,
    },
  });

  const purchase = await prisma.purchase.create({
    data: {
      purchaseNumber: 'PUR-2026-0001',
      supplierId: supplier.id,
      createdById: adminUser.id,
      totalAmount: 55250,
      paidAmount: 43250,
      notes: 'Opening stock purchase across car, two-wheeler, and inverter batteries',
      items: {
        create: [
          { productId: prodCar.id, quantity: 6, unitCost: 4200, lineTotal: 25200 },
          { productId: prodBike.id, quantity: 5, unitCost: 950, lineTotal: 4750 },
          { productId: prodInverter.id, quantity: 3, unitCost: 10500, lineTotal: 31500 },
        ],
      },
    },
    include: { items: true },
  });

  const purCarItem = purchase.items.find((i) => i.productId === prodCar.id)!;
  const purBikeItem = purchase.items.find((i) => i.productId === prodBike.id)!;
  const purInvItem = purchase.items.find((i) => i.productId === prodInverter.id)!;

  // Create shop units + dealer units + sold units
  const carUnits = await Promise.all(
    [1, 2, 3, 4, 5, 6].map((n) =>
      prisma.batteryUnit.create({
        data: {
          serialNumber: `EXD55-2026-00${n}`,
          qrCodeId: `BPRO-QR-EXD55-00${n}`,
          productId: prodCar.id,
          purchaseItemId: purCarItem.id,
          status: 'IN_SHOP_STOCK',
          locationType: 'SHOP',
        },
      }),
    ),
  );

  const bikeUnits = await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      prisma.batteryUnit.create({
        data: {
          serialNumber: `AMR05-2026-00${n}`,
          qrCodeId: `BPRO-QR-AMR05-00${n}`,
          productId: prodBike.id,
          purchaseItemId: purBikeItem.id,
          status: 'IN_SHOP_STOCK',
          locationType: 'SHOP',
        },
      }),
    ),
  );

  const invUnits = await Promise.all(
    [1, 2, 3].map((n) =>
      prisma.batteryUnit.create({
        data: {
          serialNumber: `LUM150-2026-00${n}`,
          qrCodeId: `BPRO-QR-LUM150-00${n}`,
          productId: prodInverter.id,
          purchaseItemId: purInvItem.id,
          status: 'IN_SHOP_STOCK',
          locationType: 'SHOP',
        },
      }),
    ),
  );

  // Transfer 1 car battery & 1 bike battery & 1 inverter battery to Apex Dealer (NO warranty started!)
  const transfer = await prisma.dealerTransfer.create({
    data: {
      transferNumber: 'TRF-2026-0001',
      dealerId: dealerAlpha.id,
      createdById: adminUser.id,
      totalAmount: 17800,
      notes: 'Stock dispatch to Apex Auto & Inverter Hub (warranty stays inactive until retail sale)',
      items: {
        create: [
          { productId: prodCar.id, quantity: 1, unitPrice: 4850, lineTotal: 4850 },
          { productId: prodBike.id, quantity: 1, unitPrice: 1150, lineTotal: 1150 },
          { productId: prodInverter.id, quantity: 1, unitPrice: 11800, lineTotal: 11800 },
        ],
      },
    },
    include: { items: true },
  });

  const trfCar = transfer.items.find((i) => i.productId === prodCar.id)!;
  const trfBike = transfer.items.find((i) => i.productId === prodBike.id)!;
  const trfInv = transfer.items.find((i) => i.productId === prodInverter.id)!;

  await Promise.all([
    prisma.batteryUnit.update({
      where: { id: carUnits[4].id },
      data: {
        status: 'WITH_DEALER',
        locationType: 'DEALER',
        dealerId: dealerAlpha.id,
        transferItemId: trfCar.id,
        transferredToDealerAt: new Date(),
      },
    }),
    prisma.batteryUnit.update({
      where: { id: bikeUnits[3].id },
      data: {
        status: 'WITH_DEALER',
        locationType: 'DEALER',
        dealerId: dealerAlpha.id,
        transferItemId: trfBike.id,
        transferredToDealerAt: new Date(),
      },
    }),
    prisma.batteryUnit.update({
      where: { id: invUnits[2].id },
      data: {
        status: 'WITH_DEALER',
        locationType: 'DEALER',
        dealerId: dealerAlpha.id,
        transferItemId: trfInv.id,
        transferredToDealerAt: new Date(),
      },
    }),
    prisma.dealerStock.create({
      data: { dealerId: dealerAlpha.id, productId: prodCar.id, quantity: 1 },
    }),
    prisma.dealerStock.create({
      data: { dealerId: dealerAlpha.id, productId: prodBike.id, quantity: 1 },
    }),
    prisma.dealerStock.create({
      data: { dealerId: dealerAlpha.id, productId: prodInverter.id, quantity: 1 },
    }),
  ]);

  // Customer retail sales (Warranty starts NOW!)
  const customer1 = await prisma.customer.create({
    data: {
      fullName: 'Ananya Patel',
      phone: '+91-9898011223',
      email: 'ananya.patel@example.com',
      address: '14 Lakeview Apartments',
      vehicleNumber: 'MH-12-AB-4589',
    },
  });

  const customer2 = await prisma.customer.create({
    data: {
      fullName: 'Suresh Kulkarni',
      phone: '+91-9898044556',
      address: '72 Shivaji Nagar',
      vehicleNumber: 'MH-14-XY-9901',
    },
  });

  const saleDate1 = new Date();
  saleDate1.setDate(saleDate1.getDate() - 15);

  const sale1 = await prisma.sale.create({
    data: {
      invoiceNumber: 'INV-2026-0001',
      saleChannel: 'SHOP_RETAIL',
      customerId: customer1.id,
      soldByUserId: staffUser.id,
      subtotal: 5600,
      discount: 0,
      taxAmount: 0,
      totalAmount: 5600,
      paidAmount: 5600,
      paymentStatus: 'PAID',
      soldAt: saleDate1,
      items: {
        create: [{ productId: prodCar.id, quantity: 1, unitPrice: 5600, lineTotal: 5600 }],
      },
      invoice: {
        create: {
          invoiceNumber: 'INV-2026-0001',
          issuedAt: saleDate1,
          notes: '48-month manufacturer warranty activated upon retail delivery',
        },
      },
    },
    include: { items: true },
  });

  await prisma.batteryUnit.update({
    where: { id: carUnits[5].id },
    data: {
      status: 'SOLD_TO_CUSTOMER',
      locationType: 'CUSTOMER',
      saleItemId: sale1.items[0].id,
      soldAt: saleDate1,
    },
  });

  const warranty1 = await prisma.warranty.create({
    data: {
      warrantyNumber: 'WRN-2026-0001',
      batteryUnitId: carUnits[5].id,
      customerId: customer1.id,
      productId: prodCar.id,
      saleId: sale1.id,
      startDate: saleDate1,
      endDate: addMonths(saleDate1, prodCar.warrantyMonths),
      durationMonths: prodCar.warrantyMonths,
      status: 'ACTIVE',
    },
  });

  // Second retail sale (2-wheeler battery) + open warranty claim for demo
  const saleDate2 = new Date();
  saleDate2.setDate(saleDate2.getDate() - 40);

  const sale2 = await prisma.sale.create({
    data: {
      invoiceNumber: 'INV-2026-0002',
      saleChannel: 'SHOP_RETAIL',
      customerId: customer2.id,
      soldByUserId: dealerUser.id,
      subtotal: 1450,
      discount: 50,
      taxAmount: 0,
      totalAmount: 1400,
      paidAmount: 1400,
      paymentStatus: 'PAID',
      soldAt: saleDate2,
      items: {
        create: [{ productId: prodBike.id, quantity: 1, unitPrice: 1450, lineTotal: 1450 }],
      },
      invoice: {
        create: {
          invoiceNumber: 'INV-2026-0002',
          issuedAt: saleDate2,
        },
      },
    },
    include: { items: true },
  });

  await prisma.batteryUnit.update({
    where: { id: bikeUnits[4].id },
    data: {
      status: 'SOLD_TO_CUSTOMER',
      locationType: 'CUSTOMER',
      saleItemId: sale2.items[0].id,
      soldAt: saleDate2,
    },
  });

  const warranty2 = await prisma.warranty.create({
    data: {
      warrantyNumber: 'WRN-2026-0002',
      batteryUnitId: bikeUnits[4].id,
      customerId: customer2.id,
      productId: prodBike.id,
      saleId: sale2.id,
      startDate: saleDate2,
      endDate: addMonths(saleDate2, prodBike.warrantyMonths),
      durationMonths: prodBike.warrantyMonths,
      status: 'ACTIVE',
    },
  });

  await prisma.warrantyClaim.create({
    data: {
      claimNumber: 'CLM-2026-0001',
      warrantyId: warranty2.id,
      batteryUnitId: bikeUnits[4].id,
      customerId: customer2.id,
      reportedByUserId: staffUser.id,
      issueDescription: 'Low cranking voltage after overnight parking; pending load bench test.',
      status: 'PENDING',
    },
  });

  await Promise.all([
    prisma.payment.create({
      data: {
        paymentNumber: 'PAY-2026-0001',
        direction: 'CUSTOMER_PAYMENT',
        amount: 5600,
        method: 'UPI',
        referenceNo: 'UPI-9941200881',
        saleId: sale1.id,
        recordedById: staffUser.id,
      },
    }),
    prisma.payment.create({
      data: {
        paymentNumber: 'PAY-2026-0002',
        direction: 'DEALER_PAYMENT',
        amount: 10000,
        method: 'BANK_TRANSFER',
        referenceNo: 'NEFT-44512001',
        notes: 'Partial settlement against Apex dealer balance',
        dealerId: dealerAlpha.id,
        recordedById: adminUser.id,
      },
    }),
    prisma.payment.create({
      data: {
        paymentNumber: 'PAY-2026-0003',
        direction: 'SUPPLIER_PAYMENT',
        amount: 43250,
        method: 'BANK_TRANSFER',
        referenceNo: 'RTGS-7712009',
        notes: 'Initial payment for PUR-2026-0001',
        supplierId: supplier.id,
        recordedById: adminUser.id,
      },
    }),
  ]);

  void dealerMetro;
  void warranty1;
  await ensureExpiredWarrantyDemo();
  console.log('BatteryPro ERP seed completed.');
}

main()
  .catch((error) => {
    console.error('Seed error:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
