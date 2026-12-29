import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initDatabase, type DatabaseContext } from './db/index.js';
import { seedDatabaseIfEmpty } from './db/seed-data.js';
import { createApp } from './app.js';

describe('API v1 integration (PGlite embedded Postgres)', () => {
  let dbCtx: DatabaseContext;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbCtx = await initDatabase({ inMemory: true });
    await seedDatabaseIfEmpty(dbCtx.db);
    app = createApp(dbCtx.db);
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') ?? '';
    const match = /qiyas_session=([^;]+)/.exec(cookie);
    expect(match?.[1]).toBeTruthy();
    return `qiyas_session=${match![1]}`;
  }

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const res = await app.request('/api/v1/projects');
    expect(res.status).toBe(401);
  });

  it('strips internal cost and margin fields for site_engineer role', async () => {
    const ownerCookie = await loginAs('owner@demo.local', 'OwnerPass!2026');
    const quotesRes = await app.request('/api/v1/quotes', {
      headers: { Cookie: ownerCookie },
    });
    const quotesJson = (await quotesRes.json()) as { data: Array<{ id: string; grossMarginPct?: number }> };
    expect(quotesJson.data.length).toBeGreaterThanOrEqual(2);
    expect(typeof quotesJson.data[0]?.grossMarginPct).toBe('number');

    const engCookie = await loginAs('engineer@demo.local', 'EngPass!2026');
    const engQuotesRes = await app.request('/api/v1/quotes', {
      headers: { Cookie: engCookie },
    });
    const engQuotesJson = (await engQuotesRes.json()) as { data: Array<Record<string, unknown>> };
    expect('grossMarginPct' in engQuotesJson.data[0]!).toBe(false);

    const quoteId = quotesJson.data[0]!.id;
    const detailRes = await app.request(`/api/v1/quotes/${quoteId}`, {
      headers: { Cookie: engCookie },
    });
    const detailJson = (await detailRes.json()) as {
      data: { quote: Record<string, unknown>; lines: Array<Record<string, unknown>> };
    };
    expect('totalDirectCostAed' in detailJson.data.quote).toBe(false);
    expect('grossProfitAed' in detailJson.data.quote).toBe(false);
    expect('materialUnitCostAed' in detailJson.data.lines[0]!).toBe(false);
    expect('lineGrossMarginPct' in detailJson.data.lines[0]!).toBe(false);
  });

  it('blocks sharing a pending_approval quote until owner approves, then captures client acknowledgement', async () => {
    const ownerCookie = await loginAs('owner@demo.local', 'OwnerPass!2026');
    const estCookie = await loginAs('estimator@demo.local', 'EstPass!2026');

    const approvalsRes = await app.request('/api/v1/approvals', {
      headers: { Cookie: ownerCookie },
    });
    const approvals = (await approvalsRes.json()) as {
      data: { pending: Array<{ id: string; quoteNumber: string }> };
    };
    expect(approvals.data.pending.length).toBeGreaterThanOrEqual(1);
    const pendingId = approvals.data.pending[0]!.id;

    // Estimator cannot approve margin-floor exceptions
    const forbiddenApprove = await app.request(`/api/v1/quotes/${pendingId}/approval`, {
      method: 'POST',
      headers: { Cookie: estCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved', comment: 'Trying self-approval' }),
    });
    expect(forbiddenApprove.status).toBe(403);

    // Sharing while pending approval is blocked
    const blockedShare = await app.request(`/api/v1/quotes/${pendingId}/share-links`, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ viewMode: 'both', expiresInDays: 7 }),
    });
    expect(blockedShare.status).toBe(409);

    // Owner approves
    const approveRes = await app.request(`/api/v1/quotes/${pendingId}/approval`, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved', comment: 'Strategic repeat client.' }),
    });
    expect(approveRes.status).toBe(200);

    // Now share succeeds
    const shareRes = await app.request(`/api/v1/quotes/${pendingId}/share-links`, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ viewMode: 'both', expiresInDays: 7 }),
    });
    expect(shareRes.status).toBe(201);
    const shareJson = (await shareRes.json()) as { data: { token: string; documentHash: string } };

    // Public view exposes zero cost fields
    const pubRes = await app.request(`/api/v1/share/${shareJson.data.token}`);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as { data: { quote: Record<string, unknown> } };
    expect('grossProfitAed' in pubJson.data.quote).toBe(false);

    // Client acknowledges with consent
    const ackRes = await app.request(`/api/v1/share/${shareJson.data.token}/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signerName: 'Client Authorized Signatory',
        signerEmail: 'signatory@client-example.ae',
        signerCompany: 'Meridian Advisory Group',
        consentAccepted: true,
      }),
    });
    expect(ackRes.status).toBe(200);
    const ackJson = (await ackRes.json()) as { data: { documentHash: string } };
    expect(ackJson.data.documentHash).toBe(shareJson.data.documentHash);
  });

  it('supports offline survey item idempotency and Laya classification logging', async () => {
    const engCookie = await loginAs('engineer@demo.local', 'EngPass!2026');
    const projectsRes = await app.request('/api/v1/projects', { headers: { Cookie: engCookie } });
    const projectsJson = (await projectsRes.json()) as { data: Array<{ id: string }> };
    const projectId = projectsJson.data[0]!.id;

    const zoneRes = await app.request(`/api/v1/projects/${projectId}/zones`, {
      method: 'POST',
      headers: { Cookie: engCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Reception glass lobby', floorLabel: 'GF' }),
    });
    expect(zoneRes.status).toBe(201);
    const zoneId = ((await zoneRes.json()) as { data: { id: string } }).data.id;

    const payload = {
      zoneId,
      title: '12mm tempered acoustic glass door & partition',
      description: 'Frameless glazing with floor spring and DCD exit signage nearby',
      quantity: 18,
      unit: 'sqm',
      clientRefId: 'offline-ref-001',
    };

    const r1 = await app.request(`/api/v1/projects/${projectId}/survey-items`, {
      method: 'POST',
      headers: { Cookie: engCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(r1.status).toBe(201);
    const item1 = ((await r1.json()) as { data: { id: string; trade: string; permitTriggers: string[] } }).data;
    expect(item1.trade).toBe('glass_aluminium');
    expect(item1.permitTriggers).toContain('dcd_fire_approval');

    // Duplicate retry returns same item id
    const r2 = await app.request(`/api/v1/projects/${projectId}/survey-items`, {
      method: 'POST',
      headers: { Cookie: engCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const item2 = ((await r2.json()) as { data: { id: string } }).data;
    expect(item2.id).toBe(item1.id);
  });

  it('enforces confidential chat channel RBAC and blocks margin leaks through the AI Agent', async () => {
    const ownerCookie = await loginAs('owner@demo.local', 'OwnerPass!2026');
    const engCookie = await loginAs('engineer@demo.local', 'EngPass!2026');

    const ownerChRes = await app.request('/api/v1/chat/channels', { headers: { Cookie: ownerCookie } });
    const ownerChannels = ((await ownerChRes.json()) as { data: Array<{ id: string; isConfidential: boolean; projectId: string | null }> }).data;
    const confCh = ownerChannels.find((c) => c.isConfidential)!;
    const genCh = ownerChannels.find((c) => !c.isConfidential && c.projectId !== null)!;
    expect(confCh).toBeTruthy();

    // Site engineer cannot list or read confidential commercial channel
    const engChRes = await app.request('/api/v1/chat/channels', { headers: { Cookie: engCookie } });
    const engChannels = ((await engChRes.json()) as { data: Array<{ id: string; isConfidential: boolean }> }).data;
    expect(engChannels.some((c) => c.id === confCh.id)).toBe(false);

    const engBlocked = await app.request(`/api/v1/chat/channels/${confCh.id}/messages`, { headers: { Cookie: engCookie } });
    expect(engBlocked.status).toBe(403);

    // Site engineer asking AI Agent for gross margin gets explicit RBAC denial
    const engAiRes = await app.request(`/api/v1/chat/channels/${genCh.id}/messages`, {
      method: 'POST',
      headers: { Cookie: engCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: '@Qiyas what is our gross margin on this project?', invokeAi: true }),
    });
    expect(engAiRes.status).toBe(201);
    const engAiJson = (await engAiRes.json()) as { data: { aiReply: { body: string; aiMetadata: { deniedDueToRbac: boolean } } } };
    expect(engAiJson.data.aiReply.aiMetadata.deniedDueToRbac).toBe(true);
    expect(engAiJson.data.aiReply.body).toContain('Access restricted');

    // Owner asking AI Agent for margin receives live calculation
    const ownerAiRes = await app.request(`/api/v1/chat/channels/${genCh.id}/messages`, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: '@Qiyas check gross margin', invokeAi: true }),
    });
    expect(ownerAiRes.status).toBe(201);
    const ownerAiJson = (await ownerAiRes.json()) as { data: { aiReply: { body: string; aiMetadata: { deniedDueToRbac: boolean } } } };
    expect(ownerAiJson.data.aiReply.aiMetadata.deniedDueToRbac).toBe(false);
    expect(ownerAiJson.data.aiReply.body).toContain('Gross profit');
  });

  it('encrypts connector secrets without exposing them and provisions isolated workspaces', async () => {
    const ownerCookie = await loginAs('owner@demo.local', 'OwnerPass!2026');
    const saveConn = await app.request('/api/v1/connectors/telegram_bot', {
      method: 'PUT',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, config: { chatId: '-100999', botToken: 'super-secret-bot-token' } }),
    });
    expect(saveConn.status).toBe(200);

    const listConn = await app.request('/api/v1/connectors', { headers: { Cookie: ownerCookie } });
    const rawText = await listConn.text();
    expect(rawText).not.toContain('super-secret-bot-token');
    expect(rawText).toContain('"hasSecret":true');

    const testConn = await app.request('/api/v1/connectors/telegram_bot/test', {
      method: 'POST',
      headers: { Cookie: ownerCookie },
    });
    expect(testConn.status).toBe(200);

    // Provision a brand-new isolated company workspace
    const prov = await app.request('/api/v1/workspaces/provision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: 'New UAE Interiors LLC',
        emirate: 'abu_dhabi',
        taxStructure: 'multi_entity',
        ownerName: 'Managing Partner',
        ownerEmail: 'founder@new-uae-interiors.local',
        ownerPassword: 'StrongPassword!2026',
        seedStarterRates: true,
      }),
    });
    expect(prov.status).toBe(201);
    const cookie = (prov.headers.get('set-cookie') ?? '').split(';')[0]!;
    const projRes = await app.request('/api/v1/projects', { headers: { Cookie: cookie } });
    const projJson = (await projRes.json()) as { data: unknown[] };
    // Completely isolated from demo tenant's 2 projects!
    expect(projJson.data.length).toBe(0);
  });

  it('supports warehouse stock, PO internal-stock warnings, GRN stock receipt, IPC/Invoice/PINT-AE, and 2D drawings', async () => {
    const ownerCookie = await loginAs('owner@demo.local', 'OwnerPass!2026');

    // Inventory & materials
    const invRes = await app.request('/api/v1/inventory/materials', { headers: { Cookie: ownerCookie } });
    expect(invRes.status).toBe(200);
    const invJson = (await invRes.json()) as {
      data: { materials: Array<{ id: string; sku: string; onHandQty: number; availableQty: number }> };
    };
    const glass = invJson.data.materials.find((m) => m.sku === 'GLS-12-LI-JMB')!;
    const initialQty = glass.onHandQty;

    // PO referencing in-stock glass should return an internal-stock warning
    const procRes = await app.request('/api/v1/procurement/overview', { headers: { Cookie: ownerCookie } });
    const vendorId = ((await procRes.json()) as { data: { vendors: Array<{ id: string }> } }).data.vendors[0]!.id;

    const poRes = await app.request('/api/v1/procurement/purchase-orders', {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vendorId,
        costCode: 'CC-0900',
        inquiryType: 'job_in_hand',
        lines: [{ materialId: glass.id, description: glass.sku, quantity: 2, unit: 'sheet', unitPriceExVatAed: 1650 }],
      }),
    });
    expect(poRes.status).toBe(201);
    const poJson = (await poRes.json()) as { data: { po: { id: string }; stockWarnings: string[] } };
    expect(poJson.data.stockWarnings.length).toBeGreaterThanOrEqual(1);

    // GRN increments warehouse stock automatically
    const grnRes = await app.request(`/api/v1/procurement/purchase-orders/${poJson.data.po.id}/grn`, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveryNoteRef: 'DN-TEST-1', supplierInvoiceRef: 'SUP-99' }),
    });
    expect(grnRes.status).toBe(201);

    const invAfter = (await (await app.request('/api/v1/inventory/materials', { headers: { Cookie: ownerCookie } })).json()) as {
      data: { materials: Array<{ id: string; onHandQty: number }> };
    };
    expect(invAfter.data.materials.find((m) => m.id === glass.id)!.onHandQty).toBe(initialQty + 2);

    // IPC → Invoice → PINT-AE XML
    const billingRes = await app.request('/api/v1/billing/overview', { headers: { Cookie: ownerCookie } });
    const billingJson = (await billingRes.json()) as {
      data: { projects: Array<{ id: string }>; invoices: Array<{ id: string }> };
    };
    const projectId = billingJson.data.projects[0]!.id;
    const xmlRes = await app.request(`/api/v1/billing/invoices/${billingJson.data.invoices[0]!.id}/pint-ae-xml`, {
      headers: { Cookie: ownerCookie },
    });
    expect(xmlRes.status).toBe(200);
    expect(await xmlRes.text()).toContain('urn:peppol:pint:billing-1@ae-1');

    // Drawings API returns deterministic 2D plan, RCP & Section SVGs
    const dwgRes = await app.request(`/api/v1/projects/${projectId}/drawings`, { headers: { Cookie: ownerCookie } });
    expect(dwgRes.status).toBe(200);
    const dwgJson = (await dwgRes.json()) as { data: { svgs: { floorPlan: string; rcp: string; section: string } } };
    expect(dwgJson.data.svgs.floorPlan).toContain('SCALED 2D FLOOR PLAN');
    expect(dwgJson.data.svgs.rcp).toContain('REFLECTED CEILING PLAN');
    expect(dwgJson.data.svgs.section).toContain('SECTION A–A');
  });
});
