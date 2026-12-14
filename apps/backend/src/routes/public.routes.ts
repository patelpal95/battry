import { Router } from 'express';
import type { PublicWarrantyLookup } from '@batterypro/shared';
import { prisma } from '../lib/prisma';
import { asyncHandler, buildInvoiceUnitBarcodes, generateBarcodeDataUrl } from '../utils/codes';

const publicRouter = Router();

function maskCustomerName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts
    .map((part) => (part.length <= 2 ? part : `${part[0]}${'*'.repeat(Math.min(4, part.length - 1))}`))
    .join(' ');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function lookupWarrantyData(code: string): Promise<PublicWarrantyLookup | null> {
  const cleanCode = code.trim();
  if (!cleanCode) return null;

  const unit = await prisma.batteryUnit.findFirst({
    where: {
      OR: [
        { qrCodeId: { equals: cleanCode, mode: 'insensitive' } },
        { barcode: { equals: cleanCode, mode: 'insensitive' } },
        { serialNumber: { equals: cleanCode, mode: 'insensitive' } },
        { warranty: { warrantyNumber: { equals: cleanCode, mode: 'insensitive' } } },
        { warranty: { sale: { invoiceNumber: { equals: cleanCode, mode: 'insensitive' } } } },
      ],
    },
    include: {
      product: { include: { company: true } },
      warranty: {
        include: {
          customer: true,
          claims: { orderBy: { claimedAt: 'desc' } },
        },
      },
    },
  });

  if (!unit) return null;

  const now = new Date();
  const w = unit.warranty;
  if (w && w.status === 'ACTIVE' && w.endDate < now) {
    await prisma.warranty.update({
      where: { id: w.id },
      data: { status: 'EXPIRED' },
    });
    w.status = 'EXPIRED';
  }
  const daysRemaining = w
    ? Math.max(0, Math.ceil((w.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
    : 0;
  const isCurrentlyValid = Boolean(w && w.status === 'ACTIVE' && w.endDate >= now);
  const configuredWarrantyMonths = unit.warrantyMonths ?? unit.product.warrantyMonths;

  return {
    found: true,
    serialNumber: unit.serialNumber,
    barcode: unit.barcode || unit.serialNumber,
    barcodePhotoUrl: unit.barcodePhotoUrl ?? null,
    qrCodeId: unit.qrCodeId,
    unitStatus: unit.status,
    locationType: unit.locationType,
    product: {
      name: unit.product.name,
      sku: unit.product.sku,
      modelCode: unit.product.modelCode,
      capacityAh: unit.product.capacityAh,
      voltage: unit.product.voltage,
      warrantyMonths: configuredWarrantyMonths,
      companyName: unit.product.company.name,
    },
    warranty: w
      ? {
          warrantyNumber: w.warrantyNumber,
          status: w.status,
          isCurrentlyValid,
          startDate: w.startDate.toISOString(),
          endDate: w.endDate.toISOString(),
          durationMonths: w.durationMonths,
          daysRemaining,
          customerNameMasked: maskCustomerName(w.customer.fullName),
          soldAt: w.startDate.toISOString(),
          isReplacementWarranty: w.isReplacementWarranty,
          replacedFromSerial: w.replacedFromSerial,
        }
      : null,
    claims:
      w?.claims.map((c) => ({
        claimNumber: c.claimNumber,
        status: c.status,
        claimedAt: c.claimedAt.toISOString(),
        issueDescription: c.issueDescription,
      })) ?? [],
  };
}

// Public JSON Endpoint (No login required)
publicRouter.get(
  '/api/public/warranty/:code',
  asyncHandler(async (req, res) => {
    const data = await lookupWarrantyData(String(req.params.code));
    if (!data) {
      res.status(404).json({
        success: false,
        error: 'No battery found matching that serial number or QR identifier',
      });
      return;
    }

    res.json({ success: true, data });
  }),
);

// Public HTML Webpage for Customer QR Scans (No login required)
publicRouter.get(
  ['/warranty', '/warranty/:code'],
  asyncHandler(async (req, res) => {
    const queryCode =
      typeof req.params.code === 'string'
        ? req.params.code
        : typeof req.query.code === 'string'
          ? req.query.code
          : '';
    const data = queryCode ? await lookupWarrantyData(queryCode) : null;

    const statusBadge = !data
      ? ''
      : data.warranty?.isCurrentlyValid
        ? '<span class="badge valid">WARRANTY ACTIVE</span>'
        : data.warranty
          ? `<span class="badge expired">${escapeHtml(data.warranty.status)}</span>`
          : '<span class="badge pending">NOT YET SOLD TO CUSTOMER</span>';

    const resultSection = !queryCode
      ? '<p class="muted">Enter a battery Serial Number (e.g. <code>EXD55-2026-006</code>) or QR Code ID (e.g. <code>BPRO-QR-EXD55-006</code>) to verify warranty coverage.</p>'
      : !data
        ? `<div class="alert error">No battery record found for <strong>${escapeHtml(queryCode)}</strong>.</div>`
        : `
          <div class="result-head">
            <div>
              <div class="label">Product</div>
              <h2>${escapeHtml(data.product.name)}</h2>
              <div class="muted">${escapeHtml(data.product.companyName)} • ${data.product.capacityAh}Ah / ${data.product.voltage}V</div>
            </div>
            ${statusBadge}
          </div>
          <div class="grid">
            <div class="box"><div class="label">Serial Number</div><div class="val">${escapeHtml(data.serialNumber)}</div></div>
            <div class="box"><div class="label">Battery Barcode</div><div class="val">${escapeHtml(data.barcode || data.serialNumber)}</div></div>
            <div class="box"><div class="label">Unit Location</div><div class="val">${escapeHtml(data.locationType)} (${escapeHtml(data.unitStatus)})</div></div>
            <div class="box"><div class="label">Configured Warranty</div><div class="val">${data.product.warrantyMonths} Months</div></div>
          </div>
          ${
            data.warranty
              ? `<div class="grid">
                  <div class="box"><div class="label">Warranty No.</div><div class="val">${escapeHtml(data.warranty.warrantyNumber)}</div></div>
                  <div class="box"><div class="label">Registered Owner</div><div class="val">${escapeHtml(data.warranty.customerNameMasked)}</div></div>
                  <div class="box"><div class="label">Start Date</div><div class="val">${new Date(data.warranty.startDate).toDateString()}</div></div>
                  <div class="box"><div class="label">Valid Until (${Math.max(0, Number((data.warranty.daysRemaining / 30.4375).toFixed(1)))} Months left)</div><div class="val">${new Date(data.warranty.endDate).toDateString()} (${data.warranty.durationMonths} Months)</div></div>
                </div>
                ${
                  data.warranty.isReplacementWarranty
                    ? `<div class="alert info"><strong>Carried-Forward Replacement Warranty:</strong> Replaced from <code>${escapeHtml(data.warranty.replacedFromSerial || '')}</code>. Continues strictly on the original bill date and original expiry date.</div>`
                    : ''
                }
                ${
                  !data.warranty.isCurrentlyValid
                    ? '<div class="alert error"><strong>Warranty Expired / Ineligible:</strong> This warranty has ended and is no longer eligible for claims.</div>'
                    : '<div class="alert info"><strong>Eligible for Warranty Claim:</strong> Active coverage verified.</div>'
                }`
              : '<div class="alert info">This battery is currently in shop or dealer stock. Warranty activates automatically upon retail sale to the final customer.</div>'
          }
        `;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BatteryPro ERP • Public Warranty Verification</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #F8FAFC; color: #0F172A; margin: 0; padding: 24px; }
    .container { max-width: 720px; margin: 0 auto; }
    .hero { background: #1D4ED8; color: #FFF; padding: 24px; border-radius: 18px; margin-bottom: 18px; }
    .hero h1 { margin: 0 0 6px; font-size: 24px; }
    .hero p { margin: 0; color: #DBEAFE; font-size: 14px; }
    .card { background: #FFF; border: 1px solid #E2E8F0; border-radius: 18px; padding: 20px; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05); }
    form { display: flex; gap: 10px; margin-bottom: 18px; flex-wrap: wrap; }
    input { flex: 1; min-width: 220px; padding: 12px 14px; border: 1px solid #CBD5E1; border-radius: 12px; font-size: 14px; }
    button { background: #1D4ED8; color: #FFF; border: none; border-radius: 12px; padding: 12px 18px; font-weight: 700; cursor: pointer; }
    .result-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
    .result-head h2 { margin: 4px 0; font-size: 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 12px; }
    .box { background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 12px; padding: 12px; }
    .label { font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748B; }
    .val { font-size: 14px; font-weight: 700; color: #1E3A8A; margin-top: 4px; }
    .muted { color: #475569; font-size: 14px; }
    .badge { padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; }
    .badge.valid { background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; }
    .badge.expired { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }
    .badge.pending { background: #FFFBEB; color: #B45309; border: 1px solid #FDE68A; }
    .alert { padding: 12px 14px; border-radius: 12px; margin-top: 12px; font-size: 14px; }
    .alert.error { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }
    .alert.info { background: #EFF6FF; color: #1E40AF; border: 1px solid #BFDBFE; }
  </style>
</head>
<body>
  <div class="container">
    <div class="hero">
      <h1>BatteryPro ERP • Warranty Verification</h1>
      <p>Public QR &amp; Serial Number Lookup (No Login Required)</p>
    </div>
    <div class="card">
      <form method="GET" action="/warranty">
        <input type="text" name="code" value="${escapeHtml(queryCode)}" placeholder="Enter Serial Number or QR ID (e.g. EXD55-2026-006)" />
        <button type="submit">Verify Warranty</button>
      </form>
      ${resultSection}
    </div>
  </div>
</body>
</html>`);
  }),
);

// Printable Retail Bill / Invoice Receipt Webpage
publicRouter.get(
  '/invoice/:invoiceNumber',
  asyncHandler(async (req, res) => {
    const invoiceNumber = String(req.params.invoiceNumber).trim();
    const invoice = await prisma.invoice.findFirst({
      where: { invoiceNumber: { equals: invoiceNumber, mode: 'insensitive' } },
      include: {
        sale: {
          include: {
            customer: true,
            dealer: true,
            soldByUser: { select: { fullName: true, role: true } },
            items: { include: { product: { include: { company: true } }, units: true } },
            payments: { orderBy: { paidAt: 'desc' } },
            warranties: { include: { batteryUnit: true } },
          },
        },
      },
    });

    if (!invoice) {
      res.status(404).send('<h2>Invoice not found</h2>');
      return;
    }

    const s = invoice.sale;
    const balanceDue = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
    const unitBarcodes = await buildInvoiceUnitBarcodes(s);
    const barcodeCardsHtml = unitBarcodes
      .map(
        (b) => `
          <div class="barcode-card">
            <img src="${b.barcodeDataUrl}" alt="Barcode ${escapeHtml(b.barcode)}" />
            ${b.barcodePhotoUrl ? `<img class="bc-photo" src="${b.barcodePhotoUrl}" alt="Captured Barcode Photo for ${escapeHtml(b.barcode)}" />` : ''}
            <div class="bc-meta">
              <div class="bc-title">${escapeHtml(b.productName)} <span class="bc-pill">BARCODE ${escapeHtml(b.warrantyStatus || 'ACTIVE')}</span></div>
              <div><strong>Barcode:</strong> <code>${escapeHtml(b.barcode)}</code> • <strong>Serial:</strong> <code>${escapeHtml(b.serialNumber)}</code></div>
              <div><strong>Buyer:</strong> ${escapeHtml(s.customer.fullName)} (${escapeHtml(s.customer.phone)})</div>
              ${b.warrantyNumber ? `<div><strong>Warranty:</strong> ${escapeHtml(b.warrantyNumber)} (${b.durationMonths} Months, valid until ${b.endDate ? new Date(b.endDate).toDateString() : ''})</div>` : ''}
            </div>
          </div>
        `,
      )
      .join('');
    const itemRows = s.items
      .map((item) => {
        return `<tr>
          <td><strong>${escapeHtml(item.product.name)}</strong><br/><small>${escapeHtml(item.product.company.name)} • ${item.product.capacityAh}Ah</small></td>
          <td style="text-align:center">${item.quantity}</td>
          <td style="text-align:right">₹${Number(item.unitPrice).toFixed(2)}</td>
          <td style="text-align:right"><strong>₹${Number(item.lineTotal).toFixed(2)}</strong></td>
        </tr>`;
      })
      .join('');

    const paymentRows = s.payments
      .map(
        (p) => `<tr>
          <td>${escapeHtml(p.paymentNumber)}</td>
          <td>${new Date(p.paidAt).toDateString()}</td>
          <td>${escapeHtml(p.method)}</td>
          <td>${escapeHtml(p.referenceNo || '—')}</td>
          <td style="text-align:right"><strong>₹${Number(p.amount).toFixed(2)}</strong></td>
        </tr>`,
      )
      .join('');

    const warrantyRows = s.warranties
      .map(
        (w) => `<li><strong>${escapeHtml(w.warrantyNumber)}</strong> (${escapeHtml(w.batteryUnit.serialNumber)}) — ${w.durationMonths} months • Valid until ${new Date(w.endDate).toDateString()}</li>`,
      )
      .join('');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bill ${escapeHtml(invoice.invoiceNumber)} • BatteryPro ERP</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #F1F5F9; color: #0F172A; margin: 0; padding: 24px; }
    .sheet { max-width: 820px; margin: 0 auto; background: #FFF; border-radius: 18px; border: 1px solid #E2E8F0; overflow: hidden; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08); }
    .head { background: #1D4ED8; color: #FFF; padding: 24px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
    .head h1 { margin: 0; font-size: 22px; }
    .head p { margin: 4px 0 0; color: #DBEAFE; font-size: 13px; }
    .print-btn { background: #FFF; color: #1D4ED8; border: none; border-radius: 10px; padding: 10px 16px; font-weight: 700; cursor: pointer; }
    .body { padding: 24px; }
    .meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; padding: 12px; }
    .lbl { font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase; }
    .val { font-size: 14px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th { background: #EFF6FF; color: #1E40AF; text-align: left; font-size: 12px; padding: 10px; border-bottom: 2px solid #BFDBFE; }
    td { padding: 10px; border-bottom: 1px solid #E2E8F0; font-size: 13px; vertical-align: top; }
    .totals { margin-top: 18px; margin-left: auto; max-width: 320px; background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 12px; padding: 14px; }
    .barcode-section { background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 14px; padding: 14px; margin-top: 18px; }
    .barcode-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .barcode-section h3 { margin: 0; font-size: 14px; color: #1E3A8A; text-transform: uppercase; letter-spacing: 0.4px; }
    .toggle-bc-btn { background: #1D4ED8; color: #FFF; border: none; border-radius: 10px; padding: 8px 14px; font-weight: 700; font-size: 13px; cursor: pointer; }
    .barcode-list { display: none; margin-top: 10px; }
    .barcode-list.open { display: block; }
    .barcode-card { display: flex; gap: 16px; align-items: center; background: #FFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 12px; margin-top: 8px; flex-wrap: wrap; }
    .barcode-card img { max-width: 240px; height: auto; background: #FFF; padding: 4px; }
    .barcode-card img.bc-photo { width: 88px; height: 88px; object-fit: cover; border-radius: 10px; border: 1px solid #CBD5E1; padding: 0; }
    .bc-meta { flex: 1; min-width: 220px; font-size: 13px; color: #334155; line-height: 1.5; }
    .bc-title { font-weight: 800; color: #0F172A; font-size: 14px; margin-bottom: 4px; }
    .bc-pill { display: inline-block; background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 700; margin-left: 6px; }
    .trow { display: flex; justify-content: space-between; margin: 6px 0; font-size: 13px; }
    .trow.grand { font-size: 16px; font-weight: 800; color: #1E3A8A; border-top: 1px solid #BFDBFE; padding-top: 8px; }
    @media print { .print-btn, .toggle-bc-btn { display: none; } body { background: #FFF; padding: 0; } .sheet { box-shadow: none; border: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <h1>BatteryPro ERP • Tax / Retail Bill</h1>
        <p>Invoice ${escapeHtml(invoice.invoiceNumber)} • Date: ${new Date(s.soldAt).toDateString()}</p>
      </div>
      <button class="print-btn" onclick="window.print()">Print / Save PDF Bill</button>
    </div>
    <div class="body">
      <div class="meta">
        <div class="box">
          <div class="lbl">Billed To (Customer Record)</div>
          <div class="val">${escapeHtml(s.customer.fullName)}</div>
          <div>Phone: ${escapeHtml(s.customer.phone)}</div>
          ${s.customer.vehicleNumber ? `<div>Vehicle No: ${escapeHtml(s.customer.vehicleNumber)}</div>` : ''}
          ${s.customer.address ? `<div>Address: ${escapeHtml(s.customer.address)}</div>` : ''}
          <div style="font-size:11px;color:#64748B;margin-top:4px">Customer ID: ${escapeHtml(s.customer.id)}</div>
        </div>
        <div class="box">
          <div class="lbl">Channel &amp; Payment Status</div>
          <div class="val">${escapeHtml(s.saleChannel)} • ${escapeHtml(s.paymentStatus)}</div>
          <div>Method: ${escapeHtml(s.paymentMethod)}${s.paymentReference ? ` (${escapeHtml(s.paymentReference)})` : ''}</div>
          <div style="font-size:12px;color:#475569;margin-top:4px">Bill Date: ${new Date(s.soldAt).toDateString()}</div>
          ${balanceDue > 0 && invoice.dueDate ? `<div style="font-size:12px;color:#B45309;font-weight:700;margin-top:3px">Credit Reminder Due: ${new Date(invoice.dueDate).toDateString()}</div>` : ''}
        </div>
      </div>

      <h3>Battery Items</h3>
      <table>
        <thead><tr><th>Battery Product</th><th style="text-align:center">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr></thead>
        <tbody>${itemRows}</tbody>
      </table>

      <div class="totals">
        <div class="trow"><span>Subtotal</span><span>₹${Number(s.subtotal).toFixed(2)}</span></div>
        <div class="trow"><span>Discount</span><span>-₹${Number(s.discount).toFixed(2)}</span></div>
        <div class="trow"><span>Tax / GST</span><span>₹${Number(s.taxAmount).toFixed(2)}</span></div>
        <div class="trow grand"><span>Total Bill</span><span>₹${Number(s.totalAmount).toFixed(2)}</span></div>
        <div class="trow"><span>Paid</span><span>₹${Number(s.paidAmount).toFixed(2)}</span></div>
        <div class="trow"><span>${balanceDue > 0 ? 'Credit / Balance Due (Baki)' : 'Balance Due'}</span><span style="color:${balanceDue > 0 ? '#B91C1C' : '#047857'}"><strong>₹${balanceDue.toFixed(2)}</strong></span></div>
      </div>

      ${paymentRows ? `<h3>Payment History</h3><table><thead><tr><th>Payment #</th><th>Date</th><th>Method</th><th>Reference</th><th style="text-align:right">Amount</th></tr></thead><tbody>${paymentRows}</tbody></table>` : ''}

      <div class="barcode-section">
        <div class="barcode-head">
          <h3>Battery Barcodes &amp; Serials (${unitBarcodes.length})</h3>
          <button type="button" class="toggle-bc-btn" id="toggleBcBtn" onclick="var el=document.getElementById('bcList');var open=el.classList.toggle('open');this.textContent=open?'Hide Barcodes':'View Barcodes (${unitBarcodes.length})';">View Barcodes (${unitBarcodes.length})</button>
        </div>
        <div id="bcList" class="barcode-list">
          ${barcodeCardsHtml}
          ${warrantyRows ? `<h4 style="margin:12px 0 6px">Activated Warranties</h4><ul>${warrantyRows}</ul>` : ''}
        </div>
      </div>
    </div>
  </div>
</body>
</html>`);
  }),
);

// Printable Manufacturer Battery Barcode Sticker Sheet
publicRouter.get(
  '/barcodes/print',
  asyncHandler(async (req, res) => {
    const rawCodes = typeof req.query.codes === 'string' ? req.query.codes : '';
    const codes = rawCodes
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 50);
    const title = typeof req.query.title === 'string' && req.query.title.trim() ? req.query.title.trim() : 'Battery Barcode Sticker';
    const brand = typeof req.query.brand === 'string' && req.query.brand.trim() ? req.query.brand.trim() : 'BatteryPro Mfg';
    const warranty = typeof req.query.warranty === 'string' && req.query.warranty.trim() ? req.query.warranty.trim() : '';

    if (codes.length === 0) {
      res.status(400).send('<h3>No barcode codes provided</h3>');
      return;
    }

    const stickers = await Promise.all(
      codes.map(async (code) => ({
        code,
        dataUrl: await generateBarcodeDataUrl(code),
      })),
    );

    const cardsHtml = stickers
      .map(
        (s) => `
          <div class="sticker">
            <div class="brand">${escapeHtml(brand)}${warranty ? ` • ${escapeHtml(warranty)}m Warranty` : ''}</div>
            <div class="model">${escapeHtml(title)}</div>
            <img src="${s.dataUrl}" alt="Barcode ${escapeHtml(s.code)}" />
          </div>
        `,
      )
      .join('');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Barcode Stickers (${codes.length}) • BatteryPro ERP</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #F1F5F9; color: #0F172A; margin: 0; padding: 20px; }
    .toolbar { max-width: 960px; margin: 0 auto 16px; display: flex; justify-content: space-between; align-items: center; background: #1D4ED8; color: #FFF; padding: 14px 18px; border-radius: 14px; }
    .toolbar h2 { margin: 0; font-size: 18px; }
    .btn { background: #FFF; color: #1D4ED8; border: none; border-radius: 10px; padding: 10px 16px; font-weight: 700; cursor: pointer; }
    .grid { max-width: 960px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
    .sticker { background: #FFF; border: 1.5px dashed #94A3B8; border-radius: 12px; padding: 12px; text-align: center; page-break-inside: avoid; }
    .brand { font-size: 11px; font-weight: 800; color: #1D4ED8; text-transform: uppercase; }
    .model { font-size: 13px; font-weight: 700; margin: 3px 0 8px; color: #0F172A; }
    .sticker img { max-width: 100%; height: auto; }
    @media print { .toolbar { display: none; } body { background: #FFF; padding: 8px; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <h2>Battery Barcode Labels (${codes.length} Stickers)</h2>
    <button class="btn" onclick="window.print()">Print Barcode Stickers</button>
  </div>
  <div class="grid">${cardsHtml}</div>
</body>
</html>`);
  }),
);

export { publicRouter };
