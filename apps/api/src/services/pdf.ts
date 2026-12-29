import fs from 'node:fs';
import { chromium } from 'playwright-core';
import {
  ASSET_CLASS_LABELS,
  BASE_BUILD_LABELS,
  EMIRATE_LABELS,
  FINISH_TIER_LABELS,
  JURISDICTION_LABELS,
  PERMIT_TRIGGER_LABELS,
  TRADE_LABELS,
  formatAed,
  formatDateDubai,
  formatNumber,
  type AssetClass,
  type AuthorityJurisdiction,
  type BaseBuildCondition,
  type Emirate,
  type FinishTier,
  type FitOutTrade,
} from '@qiyas/shared';
import { config } from '../config.js';

export interface ProposalPdfPhoto {
  dataUrl: string;
  role: string;
  caption: string;
  isConceptIllustrative: boolean;
}

export interface ProposalPdfLine {
  id: string;
  zoneName: string;
  trade: string;
  costCode: string;
  title: string;
  technicalSpec: string;
  laymanDescription: string;
  vendorRef: string;
  unit: string;
  netQty: number;
  unitRateExVatAed: number;
  lineSubtotalExVatAed: number;
  lineVatAed: number;
  lineTotalInclVatAed: number;
  vatTreatment: string;
  optionTier: string;
  photos: ProposalPdfPhoto[];
}

export interface ProposalPdfData {
  mode: 'layman' | 'technical';
  tenant: {
    companyName: string;
    tradeLicenseNo: string;
    trn: string;
    address: string;
    phone: string;
    email: string;
  };
  project: {
    code: string;
    title: string;
    clientName: string;
    clientContactName: string;
    locationAddress: string;
    emirate: string;
    jurisdiction: string;
    assetClass: string;
    finishTier: string;
    baseBuild: string;
    areaSqm: number;
    permitTriggers: string[];
  };
  quote: {
    quoteNumber: string;
    revision: number;
    title: string;
    status: string;
    createdAt: string;
    validityDays: number;
    preliminariesAed: number;
    discountAed: number;
    taxableAmountExVatAed: number;
    vatTotalAed: number;
    grandTotalInclVatAed: number;
    laymanIntro: string;
    technicalNotes: string;
    exclusions: string;
    paymentTermsSummary: string;
  };
  lines: ProposalPdfLine[];
  unpairedPhotos: ProposalPdfPhoto[];
  documentHash: string;
}

function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function detectBrowserExecutable(): string | undefined {
  if (config.PDF_BROWSER_PATH && fs.existsSync(config.PDF_BROWSER_PATH)) {
    return config.PDF_BROWSER_PATH;
  }
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function buildLaymanHtml(data: ProposalPdfData): string {
  const byZone = new Map<string, ProposalPdfLine[]>();
  for (const line of data.lines) {
    const arr = byZone.get(line.zoneName) ?? [];
    arr.push(line);
    byZone.set(line.zoneName, arr);
  }

  const zoneSections = Array.from(byZone.entries())
    .map(([zone, items]) => {
      const zoneTotal = items.reduce((s, i) => s + i.lineSubtotalExVatAed, 0);
      const itemCards = items
        .map((item) => {
          const photosHtml = item.photos.length
            ? `<div class="photo-row">${item.photos
                .map(
                  (ph) => `
                  <div class="photo-box">
                    <div class="img-wrap">
                      <img src="${ph.dataUrl}" alt="${esc(ph.caption || ph.role)}" />
                      ${
                        ph.isConceptIllustrative
                          ? '<span class="watermark">Illustrative — Not for Construction</span>'
                          : ''
                      }
                    </div>
                    <div class="photo-cap">${esc(ph.role === 'existing' ? 'Existing condition' : ph.role === 'concept_render' ? 'Concept visual' : 'Proposed option')}${ph.caption ? `: ${esc(ph.caption)}` : ''}</div>
                  </div>`,
                )
                .join('')}</div>`
            : '';
          return `
          <div class="scope-card">
            <div class="scope-head">
              <div>
                <div class="scope-title">${esc(item.title)}</div>
                <div class="scope-desc">${esc(item.laymanDescription || item.technicalSpec || TRADE_LABELS[item.trade as FitOutTrade] || item.trade)}</div>
              </div>
              <div class="scope-price">${formatAed(item.lineSubtotalExVatAed)}</div>
            </div>
            ${photosHtml}
          </div>`;
        })
        .join('');

      return `
      <section class="zone-block">
        <div class="zone-header">
          <h2>${esc(zone)}</h2>
          <span class="zone-total">${formatAed(zoneTotal)} ex. VAT</span>
        </div>
        ${itemCards}
      </section>`;
    })
    .join('');

  const permitsHtml = data.project.permitTriggers.length
    ? `<div class="info-box">
        <h3>Anticipated UAE authority approvals</h3>
        <ul>${data.project.permitTriggers.map((t) => `<li>${esc(PERMIT_TRIGGER_LABELS[t] ?? t)}</li>`).join('')}</ul>
       </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 18mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #162026; margin: 0; font-size: 10pt; line-height: 1.45; }
  .cover { border-top: 5px solid #0F5C5E; padding: 14px 0 18px; margin-bottom: 18px; border-bottom: 1px solid #D4DCE0; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .brand { font-size: 13pt; font-weight: 600; color: #0F5C5E; margin-bottom: 4px; }
  h1 { font-size: 20pt; font-weight: 600; margin: 6px 0 4px; line-height: 1.2; }
  .sub { color: #4C5D66; font-size: 9.5pt; }
  .meta-right { text-align: right; font-size: 9pt; color: #4C5D66; }
  .intro { background: #F4F6F6; border: 1px solid #D4DCE0; border-radius: 6px; padding: 12px 14px; margin-bottom: 18px; }
  .zone-block { margin-bottom: 18px; page-break-inside: avoid; }
  .zone-header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid #0F5C5E; padding-bottom: 4px; margin-bottom: 10px; }
  h2 { font-size: 12.5pt; font-weight: 600; margin: 0; color: #162026; }
  .zone-total { font-size: 10pt; font-weight: 600; color: #0F5C5E; font-variant-numeric: tabular-nums; }
  .scope-card { border: 1px solid #D4DCE0; border-radius: 6px; padding: 10px 12px; margin-bottom: 8px; page-break-inside: avoid; }
  .scope-head { display: flex; justify-content: space-between; gap: 14px; }
  .scope-title { font-weight: 600; font-size: 10.5pt; margin-bottom: 2px; }
  .scope-desc { color: #4C5D66; font-size: 9.2pt; }
  .scope-price { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .photo-row { display: flex; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
  .photo-box { width: 48%; }
  .img-wrap { position: relative; border: 1px solid #D4DCE0; border-radius: 4px; overflow: hidden; height: 125px; background: #EAEEF0; }
  .img-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .watermark { position: absolute; bottom: 4px; left: 4px; right: 4px; background: rgba(22,32,38,0.78); color: #fff; font-size: 7.2pt; padding: 2px 5px; border-radius: 3px; text-align: center; }
  .photo-cap { font-size: 8pt; color: #4C5D66; margin-top: 3px; }
  .summary { border: 1.5px solid #0F5C5E; border-radius: 6px; padding: 14px; margin-top: 16px; page-break-inside: avoid; }
  .sum-row { display: flex; justify-content: space-between; padding: 4px 0; font-variant-numeric: tabular-nums; }
  .sum-total { border-top: 1px solid #D4DCE0; margin-top: 6px; padding-top: 8px; font-size: 12.5pt; font-weight: 700; color: #0F5C5E; }
  .info-box { background: #F4F6F6; border: 1px solid #D4DCE0; border-radius: 6px; padding: 10px 12px; margin-top: 12px; page-break-inside: avoid; }
  .info-box h3 { font-size: 10pt; margin: 0 0 6px; font-weight: 600; }
  .info-box ul { margin: 0; padding-left: 18px; color: #4C5D66; font-size: 9pt; }
  .footer-sign { margin-top: 22px; padding-top: 10px; border-top: 1px solid #D4DCE0; font-size: 8.5pt; color: #4C5D66; display: flex; justify-content: space-between; gap: 16px; }
</style>
</head>
<body>
  <div class="cover">
    <div>
      <div class="brand">${esc(data.tenant.companyName)}</div>
      <h1>${esc(data.quote.title)}</h1>
      <div class="sub">Prepared for ${esc(data.project.clientName)} — ${esc(data.project.locationAddress || EMIRATE_LABELS[data.project.emirate as Emirate] || data.project.emirate)}</div>
      <div class="sub">${esc(ASSET_CLASS_LABELS[data.project.assetClass as AssetClass] ?? data.project.assetClass)} · ${esc(FINISH_TIER_LABELS[data.project.finishTier as FinishTier] ?? data.project.finishTier)} · ${formatNumber(data.project.areaSqm, 1)} sqm</div>
    </div>
    <div class="meta-right">
      <div><strong>${esc(data.quote.quoteNumber)} Rev ${data.quote.revision}</strong></div>
      <div>Issued: ${formatDateDubai(data.quote.createdAt)}</div>
      <div>Valid: ${data.quote.validityDays} days</div>
      ${data.tenant.trn ? `<div>TRN: ${esc(data.tenant.trn)}</div>` : ''}
    </div>
  </div>

  ${data.quote.laymanIntro ? `<div class="intro">${esc(data.quote.laymanIntro)}</div>` : ''}
  ${zoneSections}

  <div class="summary">
    <div class="sum-row"><span>Scope subtotal (ex. VAT)</span><span>${formatAed(data.quote.taxableAmountExVatAed - data.quote.preliminariesAed + data.quote.discountAed)}</span></div>
    ${data.quote.preliminariesAed > 0 ? `<div class="sum-row"><span>Preliminaries & site logistics</span><span>${formatAed(data.quote.preliminariesAed)}</span></div>` : ''}
    ${data.quote.discountAed > 0 ? `<div class="sum-row"><span>Commercial discount</span><span>-${formatAed(data.quote.discountAed)}</span></div>` : ''}
    <div class="sum-row"><span>Taxable total (ex. VAT)</span><span>${formatAed(data.quote.taxableAmountExVatAed)}</span></div>
    <div class="sum-row"><span>UAE VAT (5%)</span><span>${formatAed(data.quote.vatTotalAed)}</span></div>
    <div class="sum-row sum-total"><span>Total investment (incl. VAT)</span><span>${formatAed(data.quote.grandTotalInclVatAed)}</span></div>
  </div>

  ${data.quote.paymentTermsSummary ? `<div class="info-box"><h3>Payment schedule</h3><div class="sub">${esc(data.quote.paymentTermsSummary)}</div></div>` : ''}
  ${permitsHtml}
  ${data.quote.exclusions ? `<div class="info-box"><h3>What is excluded</h3><div class="sub">${esc(data.quote.exclusions)}</div></div>` : ''}

  <div class="footer-sign">
    <div>${esc(data.tenant.companyName)} · ${esc(data.tenant.phone)} · ${esc(data.tenant.email)}</div>
    <div>Proposal reference hash: ${esc(data.documentHash.slice(0, 16))}</div>
  </div>
</body>
</html>`;
}

function buildTechnicalHtml(data: ProposalPdfData): string {
  const rows = data.lines
    .map(
      (line, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>
          <div class="bold">${esc(line.costCode)}</div>
          <div class="muted">${esc(TRADE_LABELS[line.trade as FitOutTrade] ?? line.trade)}</div>
        </td>
        <td>
          <div class="bold">${esc(line.title)}</div>
          ${line.technicalSpec ? `<div class="muted">${esc(line.technicalSpec)}</div>` : ''}
          ${line.vendorRef ? `<div class="muted">Preferred spec/vendor: ${esc(line.vendorRef)}</div>` : ''}
        </td>
        <td class="num">${formatNumber(line.netQty, 2)}</td>
        <td>${esc(line.unit)}</td>
        <td class="num">${formatAed(line.unitRateExVatAed)}</td>
        <td class="num">${formatAed(line.lineSubtotalExVatAed)}</td>
        <td class="num">${formatAed(line.lineVatAed)}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #162026; margin: 0; font-size: 8.6pt; line-height: 1.38; }
  .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0F5C5E; padding-bottom: 10px; margin-bottom: 12px; }
  h1 { font-size: 15pt; margin: 2px 0; font-weight: 600; }
  .brand { font-weight: 600; color: #0F5C5E; font-size: 11pt; }
  .muted { color: #4C5D66; font-size: 7.8pt; }
  .bold { font-weight: 600; }
  .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; background: #F4F6F6; border: 1px solid #D4DCE0; padding: 8px 10px; border-radius: 4px; margin-bottom: 12px; font-size: 8.1pt; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th { background: #EAEEF0; border: 1px solid #D4DCE0; padding: 6px 7px; text-align: left; font-weight: 600; font-size: 8pt; }
  td { border: 1px solid #D4DCE0; padding: 6px 7px; vertical-align: top; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .totals { width: 320px; margin-left: auto; border: 1px solid #D4DCE0; border-collapse: collapse; }
  .totals td { padding: 5px 8px; }
  .grand td { background: #E3EFEF; font-weight: 700; color: #0F5C5E; font-size: 9.5pt; }
  .notes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  .note-box { border: 1px solid #D4DCE0; border-radius: 4px; padding: 8px 10px; page-break-inside: avoid; }
  .note-box h3 { margin: 0 0 4px; font-size: 9pt; font-weight: 600; }
  .footer { margin-top: 12px; font-size: 7.6pt; color: #4C5D66; display: flex; justify-content: space-between; border-top: 1px solid #D4DCE0; padding-top: 6px; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${esc(data.tenant.companyName)} — Technical & Commercial BOQ</div>
      <h1>${esc(data.quote.title)}</h1>
      <div class="muted">${esc(data.tenant.address)} ${data.tenant.tradeLicenseNo ? `| License: ${esc(data.tenant.tradeLicenseNo)}` : ''} ${data.tenant.trn ? `| TRN: ${esc(data.tenant.trn)}` : ''}</div>
    </div>
    <div style="text-align:right">
      <div class="bold">${esc(data.quote.quoteNumber)} Rev ${data.quote.revision}</div>
      <div class="muted">Project: ${esc(data.project.code)}</div>
      <div class="muted">Date: ${formatDateDubai(data.quote.createdAt)} | Valid: ${data.quote.validityDays} days</div>
    </div>
  </div>

  <div class="meta-grid">
    <div><span class="muted">Client</span><div class="bold">${esc(data.project.clientName)}</div></div>
    <div><span class="muted">Jurisdiction</span><div class="bold">${esc(JURISDICTION_LABELS[data.project.jurisdiction as AuthorityJurisdiction] ?? data.project.jurisdiction)}</div></div>
    <div><span class="muted">Base build & tier</span><div class="bold">${esc(BASE_BUILD_LABELS[data.project.baseBuild as BaseBuildCondition] ?? data.project.baseBuild)} / ${esc(FINISH_TIER_LABELS[data.project.finishTier as FinishTier] ?? data.project.finishTier)}</div></div>
    <div><span class="muted">Gross area</span><div class="bold">${formatNumber(data.project.areaSqm, 1)} sqm</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:32px">#</th>
        <th style="width:120px">Cost code / trade</th>
        <th>Description & technical specification</th>
        <th style="width:62px" class="num">Qty</th>
        <th style="width:44px">Unit</th>
        <th style="width:94px" class="num">Rate ex. VAT</th>
        <th style="width:102px" class="num">Amount ex. VAT</th>
        <th style="width:84px" class="num">VAT (5%)</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <table class="totals">
    <tr><td>BOQ subtotal (ex. VAT)</td><td class="num">${formatAed(data.quote.taxableAmountExVatAed - data.quote.preliminariesAed + data.quote.discountAed)}</td></tr>
    <tr><td>Preliminaries & logistics</td><td class="num">${formatAed(data.quote.preliminariesAed)}</td></tr>
    <tr><td>Discount</td><td class="num">-${formatAed(data.quote.discountAed)}</td></tr>
    <tr><td>Taxable total (ex. VAT)</td><td class="num">${formatAed(data.quote.taxableAmountExVatAed)}</td></tr>
    <tr><td>UAE VAT (5%)</td><td class="num">${formatAed(data.quote.vatTotalAed)}</td></tr>
    <tr class="grand"><td>Total contract sum (incl. VAT)</td><td class="num">${formatAed(data.quote.grandTotalInclVatAed)}</td></tr>
  </table>

  <div class="notes">
    <div class="note-box">
      <h3>Technical notes & compliance</h3>
      <div class="muted">${esc(data.quote.technicalNotes || 'All works comply with applicable UAE authority codes and approved IFC drawings.')}</div>
      ${data.project.permitTriggers.length ? `<div class="muted" style="margin-top:5px;"><strong>Permits flagged:</strong> ${data.project.permitTriggers.map((t) => esc(PERMIT_TRIGGER_LABELS[t] ?? t)).join('; ')}</div>` : ''}
    </div>
    <div class="note-box">
      <h3>Payment terms & exclusions</h3>
      <div class="muted"><strong>Payment:</strong> ${esc(data.quote.paymentTermsSummary || 'Standard UAE milestone schedule.')}</div>
      <div class="muted" style="margin-top:4px;"><strong>Exclusions:</strong> ${esc(data.quote.exclusions || 'Authority statutory fees unless explicitly itemized.')}</div>
    </div>
  </div>

  <div class="footer">
    <div>This quotation is a pre-invoice commercial offer (not a statutory tax invoice). Tax invoices will be issued via FTA-compliant e-invoicing.</div>
    <div>Doc SHA-256: ${esc(data.documentHash.slice(0, 16))}</div>
  </div>
</body>
</html>`;
}

export async function renderProposalPdf(data: ProposalPdfData): Promise<Buffer> {
  const executablePath = detectBrowserExecutable();
  if (!executablePath) {
    throw new Error('No Chromium/Chrome/Edge executable found for PDF export. Set PDF_BROWSER_PATH.');
  }

  const html = data.mode === 'layman' ? buildLaymanHtml(data) : buildTechnicalHtml(data);
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({
      format: 'A4',
      landscape: data.mode === 'technical',
      printBackground: true,
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
