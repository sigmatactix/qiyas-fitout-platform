import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { eq, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { schema, type AppDb } from '../db/index.js';
import { ok } from '../http.js';
import type { AuthUser } from '../services/auth.js';
import { checkLayaHealth } from '../services/laya.js';

type AppVariables = { user: AuthUser };

type NodeHealth = 'connected' | 'fallback' | 'not_configured' | 'optional';

function findBrowserExecutable(): string | null {
  const candidates = [
    process.env['CHROME_EXECUTABLE_PATH'],
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter((p): p is string => Boolean(p));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore access errors
    }
  }
  return null;
}

export function mountSystemRoutes(protectedApi: Hono<{ Variables: AppVariables }>, db: AppDb) {
  protectedApi.get('/system/architecture', async (c) => {
    const user = c.get('user');
    const started = Date.now();

    // Live DB probe
    let dbOk = false;
    let dbLatencyMs = 0;
    try {
      const t0 = Date.now();
      await db.execute(sql`SELECT 1`);
      dbLatencyMs = Date.now() - t0;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const dbMode = config.DATABASE_URL ? 'PostgreSQL (external DATABASE_URL)' : 'PGlite (embedded PostgreSQL WASM)';

    // Live Laya probe
    const laya = await checkLayaHealth(true);

    // File storage probe
    const uploadDir = config.storageLocalDir;
    let storageWritable = false;
    try {
      fs.mkdirSync(uploadDir, { recursive: true });
      fs.accessSync(uploadDir, fs.constants.W_OK);
      storageWritable = true;
    } catch {
      storageWritable = false;
    }

    // Browser / PDF engine probe
    const browserPath = findBrowserExecutable();

    // Connector configs count (no secrets returned!)
    const connectors = await db
      .select({
        provider: schema.connectorConfigs.provider,
        enabled: schema.connectorConfigs.enabled,
        status: schema.connectorConfigs.status,
      })
      .from(schema.connectorConfigs)
      .where(eq(schema.connectorConfigs.tenantId, user.tenantId));
    const enabledConnectors = connectors.filter((r) => r.enabled).length;

    // Crypto vault status (never reveal key!)
    const vaultConfigured = Boolean(process.env['COOKIE_SECRET'] || process.env['STORAGE_SIGNING_SECRET']);

    const nodes: Array<{
      id: string;
      label: string;
      stage: string;
      category: 'frontend' | 'backend' | 'data' | 'ai' | 'compliance' | 'external';
      status: NodeHealth;
      statusLabel: string;
      latencyMs?: number;
      detail: string;
      usedFor: string;
    }> = [
      {
        id: 'web-spa',
        label: 'Qiyas Web App (SPA)',
        stage: 'Client UI',
        category: 'frontend',
        status: 'connected',
        statusLabel: 'Connected',
        detail: 'React 19 + Vite 6 + TypeScript + vanilla CSS design tokens + 4 themes + Auto/Dark/Light mode.',
        usedFor: 'Surveys, quotes, proposals, inventory, PO, IPC, chat, setup, and live architecture dashboards.',
      },
      {
        id: 'api-hono',
        label: 'Hono REST API (/api/v1)',
        stage: 'Backend core',
        category: 'backend',
        status: 'connected',
        statusLabel: 'Connected',
        latencyMs: Date.now() - started,
        detail: 'Node.js 22+ running Hono 4.7, Drizzle ORM 0.44, Zod 3.24 validation, RBAC middleware, and audit logging.',
        usedFor: 'All tenant-isolated CRUD, deterministic BOQ/IPC math, auth sessions, PDF/DXF/XML exports, and AI routes.',
      },
      {
        id: 'postgres',
        label: config.DATABASE_URL ? 'PostgreSQL 17' : 'PGlite (embedded Postgres)',
        stage: 'Primary database',
        category: 'data',
        status: dbOk ? 'connected' : 'not_configured',
        statusLabel: dbOk ? 'Connected' : 'Disconnected',
        latencyMs: dbLatencyMs,
        detail: `${dbMode}. Production target: managed PostgreSQL 17 in UAE region (me-central-1) for PDPL residency.`,
        usedFor: 'Tenants, branches, 15-role RBAC users, projects, surveys, BOQs, stock ledger, PO/GRN, IPC, invoices, chat.',
      },
      {
        id: 'laya',
        label: 'Laya AI Decision Engine',
        stage: 'System 1 AI',
        category: 'ai',
        status: laya.live ? 'connected' : 'fallback',
        statusLabel: laya.live ? 'Connected (live ML)' : 'Fallback (rules-v1)',
        detail: laya.live
          ? `Live Apache 2.0 laya-serve reachable at ${laya.baseUrl}.`
          : `Container unreachable at ${laya.baseUrl} — safely running deterministic rules-v1. Start Docker Compose for live inference.`,
        usedFor: 'Fast trade classification, permit triggers (DM/DCD/DEWA/Food), bid scoring, and lead triage.',
      },
      {
        id: 'ai-agent',
        label: 'Qiyas Chat AI & Skills',
        stage: 'Agentic layer',
        category: 'ai',
        status: 'connected',
        statusLabel: 'Connected (guarded)',
        detail: 'RBAC-filtered internal @Qiyas assistant + 12 workspace-local skills + llm-schema-guard Zod boundary.',
        usedFor: 'Project summaries, permit reminders, stock checks, and confidential margin gating per employee role.',
      },
      {
        id: 'pdf-engine',
        label: 'Vector PDF Renderer',
        stage: 'Document engine',
        category: 'backend',
        status: browserPath ? 'connected' : 'not_configured',
        statusLabel: browserPath ? 'Connected' : 'Chrome missing',
        detail: browserPath
          ? `playwright-core reusing installed browser (${path.basename(browserPath)}) for A4/A3 vector PDFs.`
          : 'No Chrome/Edge/Chromium binary detected. Install Chromium in production Docker image.',
        usedFor: 'Layman & Technical Proposals, A3 4-sheet Drawings Packs, PO/LPO, IPC, and Companion Tax Invoices.',
      },
      {
        id: 'cad-3d',
        label: '2D SVG, DXF R12 & 3D WebGL',
        stage: 'Spatial engine',
        category: 'frontend',
        status: 'connected',
        statusLabel: 'Connected (local)',
        detail: 'Deterministic SVG floor plan/RCP/section/elevations + ASCII DXF R12 + Three.js r188 textured 3D with dimensions.',
        usedFor: 'Zero-hallucination proposal visuals, AutoCAD/Revit/Blender DXF handoff, and habitability checks.',
      },
      {
        id: 'storage',
        label: 'Object / File Storage',
        stage: 'Media vault',
        category: 'data',
        status: storageWritable ? 'connected' : 'not_configured',
        statusLabel: storageWritable ? 'Connected (local disk)' : 'Not writable',
        detail: `Local signed storage at ${uploadDir}. Production: S3-compatible bucket in UAE region (me-central-1).`,
        usedFor: 'Site survey photos, 3D concept snapshots (watermarked), PDFs, signed share assets.',
      },
      {
        id: 'crypto-vault',
        label: 'AES-256-GCM Secret Vault',
        stage: 'Security',
        category: 'compliance',
        status: vaultConfigured ? 'connected' : 'fallback',
        statusLabel: vaultConfigured ? 'Connected' : 'Dev key fallback',
        detail: 'Encrypts third-party OAuth tokens and API secrets at rest; plaintext never returned to the browser.',
        usedFor: 'Connector Hub credentials, session signing, and HMAC-signed file downloads.',
      },
      {
        id: 'connectors',
        label: 'Channel Connectors Hub',
        stage: 'Integrations',
        category: 'external',
        status: enabledConnectors > 0 ? 'connected' : 'not_configured',
        statusLabel: enabledConnectors > 0 ? `${enabledConnectors} active` : '0 active (14 ready)',
        detail: `${connectors.length} configured / ${enabledConnectors} enabled out of 14 supported channel adapters.`,
        usedFor: 'Google Drive, SharePoint, Gmail/SMTP, Telegram, WhatsApp Business API, Notion, Slack, Accounting sync.',
      },
      {
        id: 'pint-ae',
        label: 'Peppol PINT-AE ASP',
        stage: 'UAE compliance',
        category: 'compliance',
        status: 'not_configured',
        statusLabel: 'Draft XML ready',
        detail: 'Local UBL 2.1 / PINT-AE XML export works. Statutory B2B clearance requires an FTA-accredited ASP subscription.',
        usedFor: 'Mandatory UAE e-Invoicing (Phase 1 ≥AED 50M: Jan 1, 2027; Phase 2 SMEs: ASP Mar 31 / go-live Jul 1, 2027).',
      },
      {
        id: 'cad-mcp',
        label: 'External CAD / BIM / MCP',
        stage: 'Optional pro tools',
        category: 'external',
        status: 'optional',
        statusLabel: 'Optional external',
        detail: 'AutoCAD, Revit, Blender, Rhino, SketchUp, and Qdrant vector store connect via DXF export or future MCP servers.',
        usedFor: 'Stamped IFC construction drawings, photoreal ray-traced renders, BIM clash detection, semantic rate search.',
      },
    ];

    const stack = [
      { layer: 'App classification', technology: 'Full-stack responsive Web App (SPA + REST API)', version: 'PWA/mobile-ready browser', role: 'Not a static brochure site or app-store binary; runs in desktop/tablet/phone browsers.' },
      { layer: 'Frontend UI', technology: 'React + TypeScript + React Router', version: 'React 19.0 / Router 7.4', role: 'Typed SPA with client routes, role-aware views, and accessible primitives.' },
      { layer: 'Build & styling', technology: 'Vite + Vanilla CSS design tokens', version: 'Vite 6.2', role: '4 curated themes, Auto/Dark/Light mode, print-safe A3/A4 stylesheets, zero Tailwind bloat.' },
      { layer: '3D & spatial CAD', technology: 'Three.js + SVG + DXF R12 (AC1009)', version: 'Three.js 0.188', role: 'Procedural PBR canvas textures, 3D dimension lines, wall elevations, AutoCAD/Revit DXF export.' },
      { layer: 'Backend API', technology: 'Node.js + Hono + Zod', version: 'Node ≥22 / Hono 4.7 / Zod 3.24', role: 'Versioned /api/v1/ REST API, RBAC, cookies, rate limiting, and LLM schema guarding.' },
      { layer: 'Database & ORM', technology: 'Drizzle ORM + PGlite / PostgreSQL 17', version: 'Drizzle 0.44 / PGlite 0.3', role: 'Zero-setup embedded Postgres in dev; drops into external PostgreSQL 17 via DATABASE_URL.' },
      { layer: 'Document & PDF', technology: 'playwright-core + system Chrome/Edge', version: 'playwright-core 1.51', role: 'Vector A4 commercial PDFs & A3 4-sheet landscape drawings packs.' },
      { layer: 'AI decision engine', technology: 'Laya (Apache 2.0) + rules-v1 fallback', version: 'Docker laya-serve', role: 'Fast non-autoregressive System 1 classifier (~15–33 ms, $0/token local).' },
      { layer: 'Testing & tooling', technology: 'pnpm monorepo + TypeScript + Vitest', version: 'pnpm 11.25 / TS 5.8 / Vitest 3.1', role: 'Shared package unit tests, PGlite integration tests, strict no-any compilation.' },
    ];

    const requirements = [
      { name: 'Node.js runtime', level: 'Required', local: 'v22+ (current host: v24)', prod: 'Node 22 LTS container' },
      { name: 'pnpm package manager', level: 'Required', local: 'v11+', prod: 'Corepack / Docker build stage' },
      { name: 'PostgreSQL database', level: 'Production required', local: 'Optional (uses PGlite)', prod: 'Managed Postgres 17 in UAE (me-central-1)' },
      { name: 'Chrome / Chromium binary', level: 'Required for PDFs', local: 'System Chrome/Edge reused', prod: 'Chromium + IBM Plex Sans in API image' },
      { name: 'Docker Desktop / Engine', level: 'Recommended', local: 'Optional (runs Laya + PG17)', prod: 'Docker Compose or managed container host' },
      { name: 'Environment secrets', level: 'Required in prod', local: '.env auto-loaded', prod: 'SESSION_SECRET, CONNECTOR_ENCRYPTION_KEY, DATABASE_URL' },
    ];

    const thirdPartyTools = [
      { name: 'AutoCAD / ZWCAD', kind: 'CAD (2D/DWG)', integration: 'DXF R12 export built-in', requirement: 'Optional — needed by drafters for stamped shop/IFC drawings', license: 'Commercial subscription' },
      { name: 'Autodesk Revit / ArchiCAD', kind: 'BIM (IFC)', integration: 'DXF underlay today; IFC MCP future', requirement: 'Optional — large commercial/mall/hospitality BIM coordination', license: 'Commercial subscription' },
      { name: 'Blender / FreeCAD', kind: 'Open-source 3D / CAD', integration: 'DXF R12 import built-in', requirement: 'Optional — photoreal Cycles renders & joinery assemblies without CAD seat cost', license: 'Free (GPL / LGPL)' },
      { name: 'SketchUp / Rhino 3D', kind: 'Concept 3D / Millwork', integration: 'DXF R12 import built-in', requirement: 'Optional — bespoke interior concept modeling & CNC plugin workflows', license: 'Commercial subscription' },
      { name: 'Rumeasiyan/roomsmith patterns', kind: 'MIT reference', integration: 'Ported: elevations + prompt lock', requirement: 'Built-in (MIT compliant)', license: 'MIT (safe commercial)' },
      { name: '3dneweraai/3d-new-era-ai patterns', kind: 'MIT reference', integration: 'Ported: DXF R12 + habitability', requirement: 'Built-in (MIT compliant)', license: 'MIT / Apache-2.0 (safe)' },
      { name: 'OpenConstructionERP / openlintel', kind: 'Reference caution', integration: 'Not copied into Qiyas', requirement: 'Do not embed code directly in closed commercial builds', license: 'AGPL-3.0 copyleft' },
      { name: 'DDC-CWICR (ddc_ar_dubai)', kind: 'Cost dataset caution', integration: 'Not bundled', requirement: 'Purchase commercial license before using Dubai rate dataset commercially', license: 'CC BY-NC 4.0 data' },
      { name: 'FTA-accredited Peppol ASP', kind: 'UAE e-Invoicing', integration: 'PINT-AE draft XML ready', requirement: 'Mandatory for live statutory B2B e-invoicing in UAE', license: 'Paid per-invoice / annual' },
      { name: 'Google Drive / Microsoft 365', kind: 'Docs & cloud files', integration: 'Connector Hub adapter', requirement: 'Optional — team file sync, drawings archive, SSO', license: 'Workspace subscription' },
      { name: 'Telegram Bot / WhatsApp BSP', kind: 'Client & site alerts', integration: 'Connector Hub adapter', requirement: 'Optional — TDRA-compliant notifications (never bulk spam)', license: 'Free (Telegram) / Meta BSP' },
      { name: 'External LLM / Vision API', kind: 'Generative AI', integration: 'Optional beyond Laya', requirement: 'Optional — photoreal mood renders, OCR PDFs, long-form summaries', license: 'Pay-per-token API' },
    ];

    const subscriptions = [
      { item: 'Cloud hosting + managed Postgres 17 (UAE me-central-1)', necessity: 'Required for production', indicativeMonthlyAed: 'AED 400 – 2,200 / mo', notes: 'Satisfies UAE PDPL data residency preference & automated encrypted backups.' },
      { item: 'Domain, DNS & TLS certificate', necessity: 'Required for production', indicativeMonthlyAed: 'AED 10 – 40 / mo', notes: 'Billed annually; Let’s Encrypt / Cloudflare SSL usually free.' },
      { item: 'S3-compatible object storage (photos & PDFs)', necessity: 'Required for production', indicativeMonthlyAed: 'AED 40 – 250 / mo', notes: 'Scales with site survey photo volume & drawings packs.' },
      { item: 'FTA-accredited Peppol PINT-AE ASP', necessity: 'Mandatory UAE law', indicativeMonthlyAed: 'AED 300 – 1,500+ / mo', notes: 'Phase 1 (≥AED 50M): Jan 1, 2027. Phase 2 SMEs: ASP Mar 31, 2027 / go-live Jul 1, 2027.' },
      { item: 'Laya AI Engine (self-hosted Apache 2.0)', necessity: 'Included (free)', indicativeMonthlyAed: 'AED 0 license', notes: 'Runs on existing app server/VPS; zero per-token fees.' },
      { item: 'Transactional SMTP / Email (SES / Resend / Postmark)', necessity: 'Recommended', indicativeMonthlyAed: 'AED 0 – 150 / mo', notes: 'Sends proposal links, POs, IPCs, and password resets.' },
      { item: 'Google Workspace or Microsoft 365', necessity: 'Recommended', indicativeMonthlyAed: 'AED 25 – 85 / user / mo', notes: 'Company email, Drive/SharePoint drawings sync, and calendar.' },
      { item: 'WhatsApp Business Platform (Meta BSP)', necessity: 'Optional', indicativeMonthlyAed: 'AED 150 – 600 + conv. fees', notes: 'Must respect TDRA Res. 56/57 (2024) opt-in & 9 AM–6 PM GST rules.' },
      { item: 'External LLM / Vision API (Gemini / Claude / OpenAI)', necessity: 'Optional', indicativeMonthlyAed: 'AED 100 – 1,000 / mo', notes: 'Usage-based for OCR, render moodboards, and advanced chat reasoning.' },
      { item: 'AutoCAD / Revit commercial seats (vs. FreeCAD / Blender)', necessity: 'Optional (engineering)', indicativeMonthlyAed: 'AED 700 – 1,400 / seat / mo', notes: 'Only needed for licensed engineers stamping IFC/authority drawings.' },
    ];

    const workspaceSkills = [
      { name: 'grill-me-planning', group: 'Planning (Top 15)', status: 'Active (workspace)' },
      { name: 'humanizer', group: 'Writing (Top 15)', status: 'Active (workspace)' },
      { name: 'ponytail-discipline', group: 'Discipline (Top 15)', status: 'Active (workspace)' },
      { name: 'llm-schema-guard', group: 'Security & AI', status: 'Active (workspace)' },
      { name: 'owasp-security-audit', group: 'Security', status: 'Active (workspace)' },
      { name: 'document-processing', group: 'Documents', status: 'Active (workspace)' },
      { name: 'diagrams-and-visualization', group: 'Diagrams & CAD', status: 'Active (workspace)' },
      { name: 'workflow-orchestration', group: 'Orchestration', status: 'Active (workspace)' },
      { name: 'documentation-and-adrs', group: 'Docs & ADRs', status: 'Active (workspace)' },
      { name: 'postgres-schema-design', group: 'Database & schemas', status: 'Active (workspace)' },
      { name: 'production-deploy-ops', group: 'Hosting & deploys', status: 'Active (workspace)' },
      { name: 'uae-einvoicing-and-billing', group: 'Payments & billing', status: 'Active (workspace)' },
    ];

    const skippedGlobalDuplicates = [
      'frontend-design', 'ai-design-check', 'ai-design-fix', 'better-ui', 'better-accessibility',
      'ui-ux-pro-max', 'web-design-guidelines', 'a11y-debugging', 'trailofbits-semgrep',
      'sentry-code-review', 'neondatabase-neon-postgres', 'supabase-postgres-best-practices',
      'stripe-best-practices', 'vercel-cli', 'deployments-cicd', 'cloudflare-wrangler',
      'microfrontends', 'eve', 'workflow', 'mcp-builder', 'react-best-practices', 'threejs-*',
    ];

    return ok(c, {
      checkedAtUtc: new Date().toISOString(),
      appType: 'Full-stack responsive Web Application (SPA + REST API + Postgres + optional Docker AI Engine)',
      nodes,
      stack,
      requirements,
      thirdPartyTools,
      subscriptions,
      workspaceSkills,
      skippedGlobalDuplicates,
      architectureNotes: {
        microfrontends: 'Kept intentionally as a single modular Vite SPA while owned by 1 core team. Adopt @vercel/microfrontends multi-zone routing only when independent teams deploy separate Client Portal, CAD Studio, or ERP sub-apps.',
        eveAgentPattern: 'Follows eve-style durable-agent principles: filesystem-first skills (.agents/skills/), strict Zod tool schemas (llm-schema-guard), RBAC-enforced tool execution, audit trace logs, and zero LLM arithmetic.',
      },
    });
  });
}
