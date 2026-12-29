import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { formatAed, formatDateDubai, formatNumber } from '@qiyas/shared';
import { config } from '../config.js';

function esc(v: string | number | null | undefined): string {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function findChrome(): string | undefined {
  if (config.PDF_BROWSER_PATH && fs.existsSync(config.PDF_BROWSER_PATH)) return config.PDF_BROWSER_PATH;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find((p) => fs.existsSync(p));
}

async function htmlToPdf(html: string, opts: { format: 'A4' | 'A3'; landscape?: boolean }): Promise<Buffer> {
  const executablePath = findChrome();
  if (!executablePath) throw new Error('No Chrome/Edge executable found for PDF export.');
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    return Buffer.from(
      await page.pdf({
        format: opts.format,
        landscape: Boolean(opts.landscape),
        printBackground: true,
      }),
    );
  } finally {
    await browser.close();
  }
}

export async function renderDrawingsPackPdf(params: {
  companyName: string;
  projectTitle: string;
  projectCode: string;
  floorPlanSvg: string;
  rcpSvg: string;
  sectionSvg: string;
  materialsHtmlRows: string;
}): Promise<Buffer> {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/>
<style>
  @page { size: A3 landscape; margin: 10mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #162026; margin: 0; }
  .sheet { page-break-after: always; padding: 6px; }
  .sheet:last-child { page-break-after: auto; }
  svg { width: 100%; height: auto; display: block; }
  h2 { margin: 0 0 10px; font-size: 16pt; color: #0F5C5E; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  th, td { border: 1px solid #D4DCE0; padding: 8px 10px; text-align: left; }
  th { background: #EAEEF0; }
</style></head><body>
  <div class="sheet">${params.floorPlanSvg}</div>
  <div class="sheet">${params.rcpSvg}</div>
  <div class="sheet">${params.sectionSvg}</div>
  <div class="sheet">
    <h2>${esc(params.companyName)} — Materials & Finishes Schedule (${esc(params.projectCode)})</h2>
    <p style="color:#4C5D66;margin-top:0">Project: ${esc(params.projectTitle)} · Preliminary proposal schedule — subject to approved physical samples prior to fabrication.</p>
    <table>
      <thead><tr><th>Swatch</th><th>SKU</th><th>Material & Spec</th><th>Dimensions</th><th>Fire Rating / Origin</th><th>Warehouse Status</th></tr></thead>
      <tbody>${params.materialsHtmlRows}</tbody>
    </table>
  </div>
</body></html>`;
  return htmlToPdf(html, { format: 'A3', landscape: true });
}

export async function renderSimpleCommercialPdf(params: {
  docTitle: string;
  docNumber: string;
  companyName: string;
  companyTrn: string;
  companyAddress: string;
  counterpartyLabel: string;
  counterpartyName: string;
  counterpartyTrn?: string;
  dateIso: string;
  rows: Array<{ label: string; value: string; highlight?: boolean }>;
  tableHtml?: string;
  footerNote: string;
}): Promise<Buffer> {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #162026; margin: 0; font-size: 10pt; line-height: 1.45; }
  .head { display: flex; justify-content: space-between; border-bottom: 2px solid #0F5C5E; padding-bottom: 12px; margin-bottom: 18px; }
  .brand { font-size: 12pt; font-weight: 700; color: #0F5C5E; }
  h1 { margin: 4px 0; font-size: 19pt; }
  .muted { color: #4C5D66; font-size: 9pt; }
  .box { background: #F4F6F6; border: 1px solid #D4DCE0; border-radius: 6px; padding: 12px 14px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th, td { border: 1px solid #D4DCE0; padding: 8px 10px; }
  th { background: #EAEEF0; text-align: left; font-size: 9pt; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .hl td { background: #E3EFEF; color: #0F5C5E; font-weight: 700; font-size: 11.5pt; }
  .foot { margin-top: 22px; border-top: 1px solid #D4DCE0; padding-top: 8px; font-size: 8.5pt; color: #4C5D66; }
</style></head><body>
  <div class="head">
    <div>
      <div class="brand">${esc(params.companyName)}</div>
      <h1>${esc(params.docTitle)}</h1>
      <div class="muted">${esc(params.companyAddress)}${params.companyTrn ? ` | TRN: ${esc(params.companyTrn)}` : ''}</div>
    </div>
    <div style="text-align:right">
      <div style="font-weight:700;font-size:12pt">${esc(params.docNumber)}</div>
      <div class="muted">Date: ${formatDateDubai(params.dateIso)}</div>
    </div>
  </div>
  <div class="box">
    <div class="muted">${esc(params.counterpartyLabel)}</div>
    <div style="font-weight:600;font-size:11pt">${esc(params.counterpartyName)}</div>
    ${params.counterpartyTrn ? `<div class="muted">TRN: ${esc(params.counterpartyTrn)}</div>` : ''}
  </div>
  ${params.tableHtml ?? ''}
  <table>
    <tbody>
      ${params.rows.map((r) => `<tr class="${r.highlight ? 'hl' : ''}"><td>${esc(r.label)}</td><td class="num">${esc(r.value)}</td></tr>`).join('')}
    </tbody>
  </table>
  <div class="foot">${esc(params.footerNote)}</div>
</body></html>`;
  return htmlToPdf(html, { format: 'A4', landscape: false });
}

export { formatAed, formatNumber };
