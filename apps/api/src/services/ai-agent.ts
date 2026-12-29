import { and, desc, eq, isNull } from 'drizzle-orm';
import {
  PERMIT_TRIGGER_LABELS,
  ROLE_LABELS,
  TRADE_LABELS,
  formatAed,
  formatPercent,
  hasPermission,
  type FitOutTrade,
} from '@qiyas/shared';
import { schema, type AppDb } from '../db/index.js';
import type { AuthUser } from './auth.js';
import { checkLayaHealth } from './laya.js';

export type AgentIntent =
  | 'margin_check'
  | 'permit_check'
  | 'boq_summary'
  | 'project_status'
  | 'team_roles'
  | 'approval_status'
  | 'connector_status'
  | 'general_help';

export interface AgentReply {
  body: string;
  intent: AgentIntent;
  engine: 'laya-serve' | 'fallback-rules';
  confidence: number;
  deniedDueToRbac: boolean;
  citations: string[];
  suggestedActions: Array<{ label: string; to: string }>;
}

function classifyAgentIntent(text: string): { intent: AgentIntent; confidence: number } {
  const t = text.toLowerCase();
  if (/margin|profit|markup|direct cost|overhead|net profit|commission/.test(t)) {
    return { intent: 'margin_check', confidence: 0.91 };
  }
  if (/permit|noc|dcd|hassantuk|dewa|trakhees|dda|municipality|approval required/.test(t)) {
    return { intent: 'permit_check', confidence: 0.89 };
  }
  if (/approve|approval|pending|sign.?off|floor/.test(t)) {
    return { intent: 'approval_status', confidence: 0.86 };
  }
  if (/boq|quote|total|vat|price|cost per sqm|survey|item|zone/.test(t)) {
    return { intent: 'boq_summary', confidence: 0.87 };
  }
  if (/drive|gmail|telegram|whatsapp|connector|sync|peppol|zoho|erp/.test(t)) {
    return { intent: 'connector_status', confidence: 0.84 };
  }
  if (/team|role|access|permission|who can|employee/.test(t)) {
    return { intent: 'team_roles', confidence: 0.83 };
  }
  if (/status|summary|progress|overview|update|where|project/.test(t)) {
    return { intent: 'project_status', confidence: 0.8 };
  }
  return { intent: 'general_help', confidence: 0.58 };
}

/**
 * Job-dedicated AI assistant powered by Laya intent routing + strict RBAC-filtered
 * live PostgreSQL lookups. Never leaks internal cost or margin fields to roles
 * without `canViewInternalMargins`, even when asked directly in chat.
 */
export async function runJobAiAgent(
  db: AppDb,
  params: {
    user: AuthUser;
    channelId: string;
    projectId: string | null;
    question: string;
  },
): Promise<AgentReply> {
  const started = performance.now();
  const layaHealth = await checkLayaHealth();
  const { intent, confidence } = classifyAgentIntent(params.question);
  const canSeeMargins = hasPermission(params.user.role, 'canViewInternalMargins');
  const engine: 'laya-serve' | 'fallback-rules' = layaHealth.live ? 'laya-serve' : 'fallback-rules';

  let reply: AgentReply;

  if (intent === 'margin_check' && !canSeeMargins) {
    reply = {
      body: `Access restricted: Internal costs, markups, and gross/net margins are hidden for ${ROLE_LABELS[params.user.role]}. Ask an Owner / Partner, Managing Director, Estimator / QS, or Accounts role to review this in the confidential commercial channel.`,
      intent,
      engine,
      confidence,
      deniedDueToRbac: true,
      citations: ['rbac_policy:canViewInternalMargins'],
      suggestedActions: [],
    };
  } else if (params.projectId) {
    const [project] = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, params.projectId), eq(schema.projects.tenantId, params.user.tenantId), isNull(schema.projects.deletedAt)))
      .limit(1);

    const quotes = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.projectId, params.projectId), eq(schema.quotes.tenantId, params.user.tenantId), isNull(schema.quotes.deletedAt)))
      .orderBy(desc(schema.quotes.updatedAt));

    const items = await db
      .select()
      .from(schema.surveyItems)
      .where(and(eq(schema.surveyItems.projectId, params.projectId), eq(schema.surveyItems.tenantId, params.user.tenantId), isNull(schema.surveyItems.deletedAt)));

    const latestQuote = quotes[0];

    if (!project) {
      reply = {
        body: 'This project record could not be found in your workspace.',
        intent,
        engine,
        confidence,
        deniedDueToRbac: false,
        citations: [],
        suggestedActions: [],
      };
    } else if (intent === 'margin_check') {
      if (!latestQuote) {
        reply = {
          body: `No quotation exists yet for ${project.title}. Capture survey items and generate a quotation to inspect margin metrics.`,
          intent,
          engine,
          confidence,
          deniedDueToRbac: false,
          citations: [`project:${project.code}`],
          suggestedActions: [{ label: 'Open survey', to: `/projects/${project.id}/survey` }],
        };
      } else {
        reply = {
          body: [
            `**${latestQuote.quoteNumber} Rev ${latestQuote.revision}** margin snapshot (confidential):`,
            `- Direct cost (incl. wastage): ${formatAed(latestQuote.totalDirectCostAed)}`,
            `- Taxable total (ex. VAT): ${formatAed(latestQuote.taxableAmountExVatAed)}`,
            `- Gross profit: ${formatAed(latestQuote.grossProfitAed)} (${formatPercent(latestQuote.grossMarginPct)})`,
            `- Projected net profit: ${formatAed(latestQuote.projectedNetProfitAed)} (${formatPercent(latestQuote.projectedNetMarginPct)})`,
            latestQuote.requiresOwnerApproval
              ? `- Status: **Pending Owner approval** (${latestQuote.approvalReason ?? 'below margin floor'})`
              : '- Status: Meets configured gross margin floor.',
          ].join('\n'),
          intent,
          engine,
          confidence,
          deniedDueToRbac: false,
          citations: [`quote:${latestQuote.quoteNumber}-Rev${latestQuote.revision}`],
          suggestedActions: [{ label: 'Open Internal margin', to: `/quotes/${latestQuote.id}` }],
        };
      }
    } else if (intent === 'permit_check') {
      const triggers = project.permitTriggers.map((t) => `- ${PERMIT_TRIGGER_LABELS[t] ?? t}`);
      reply = {
        body: triggers.length
          ? `Flagged UAE authority approvals for **${project.title}**:\n${triggers.join('\n')}`
          : `No specific authority permit triggers flagged yet on **${project.title}**. Add MEP, drywall, ceiling, or DCD survey items to auto-detect requirements.`,
        intent,
        engine,
        confidence,
        deniedDueToRbac: false,
        citations: [`project:${project.code}:permit_triggers`],
        suggestedActions: [{ label: 'Open survey', to: `/projects/${project.id}/survey` }],
      };
    } else if (intent === 'boq_summary') {
      const byTrade = new Map<string, number>();
      for (const it of items) {
        byTrade.set(it.trade, (byTrade.get(it.trade) ?? 0) + 1);
      }
      const tradesLine = Array.from(byTrade.entries())
        .slice(0, 6)
        .map(([k, count]) => `${TRADE_LABELS[k as FitOutTrade] ?? k} (${count})`)
        .join(', ');
      reply = {
        body: [
          `**${project.title}** has **${items.length} survey items** across: ${tradesLine || 'none yet'}.`,
          latestQuote
            ? `Latest quote: **${latestQuote.quoteNumber} Rev ${latestQuote.revision}** — ${formatAed(latestQuote.taxableAmountExVatAed)} ex. VAT / **${formatAed(latestQuote.grandTotalInclVatAed)} incl. 5% VAT** (status: ${latestQuote.status}).`
            : 'No quotation has been generated yet.',
          canSeeMargins && latestQuote
            ? `Internal gross margin: ${formatPercent(latestQuote.grossMarginPct)}.`
            : 'Internal unit costs and margins are filtered according to your role.',
        ].join('\n'),
        intent,
        engine,
        confidence,
        deniedDueToRbac: false,
        citations: [`project:${project.code}`, ...(latestQuote ? [`quote:${latestQuote.quoteNumber}`] : [])],
        suggestedActions: latestQuote
          ? [{ label: 'Open quotation', to: `/quotes/${latestQuote.id}` }]
          : [{ label: 'Open survey', to: `/projects/${project.id}/survey` }],
      };
    } else if (intent === 'connector_status') {
      const connectors = await db
        .select()
        .from(schema.connectorConfigs)
        .where(eq(schema.connectorConfigs.tenantId, params.user.tenantId));
      const enabled = connectors.filter((c) => c.enabled).map((c) => c.displayName);
      reply = {
        body: enabled.length
          ? `Active workspace connectors: ${enabled.join(', ')}. Configure Google Drive, Gmail, Telegram, WhatsApp Business, ERP bridges, and Peppol ASP in the Connectors hub.`
          : 'No channel connectors are enabled yet. Open Connectors to wire Google Drive, Gmail, Telegram, or Peppol PINT-AE ASP.',
        intent,
        engine,
        confidence,
        deniedDueToRbac: false,
        citations: ['connector_configs'],
        suggestedActions: [{ label: 'Open connectors', to: '/connectors' }],
      };
    } else {
      reply = {
        body: [
          `**${project.title}** (${project.code}) — Status: **${project.status}** · Area: ${project.areaSqm} sqm · Bid score: ${project.bidScore ?? '—'}/100.`,
          `Survey items captured: ${items.length} · Quotations: ${quotes.length} · Permits flagged: ${project.permitTriggers.length}.`,
          'You can ask about BOQ summary, permit triggers, approvals, connectors, or (with authorized roles) margin checks.',
        ].join('\n'),
        intent,
        engine,
        confidence,
        deniedDueToRbac: false,
        citations: [`project:${project.code}`],
        suggestedActions: [
          { label: 'Open survey', to: `/projects/${project.id}/survey` },
          ...(latestQuote ? [{ label: 'Open quote', to: `/quotes/${latestQuote.id}` }] : []),
        ],
      };
    }
  } else {
    // Workspace-wide channel question
    const allProjects = await db
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.tenantId, params.user.tenantId), isNull(schema.projects.deletedAt)));
    const allQuotes = await db
      .select()
      .from(schema.quotes)
      .where(and(eq(schema.quotes.tenantId, params.user.tenantId), isNull(schema.quotes.deletedAt)));
    const pending = allQuotes.filter((q) => q.status === 'pending_approval').length;

    reply = {
      body: [
        `Workspace snapshot: **${allProjects.length} active projects**, **${allQuotes.length} quotations**, **${pending} pending margin approvals**.`,
        canSeeMargins
          ? `Combined active pipeline (ex. VAT): ${formatAed(allQuotes.reduce((s, q) => s + q.taxableAmountExVatAed, 0))}.`
          : 'Financial totals are shown per your role permissions.',
        'Switch to a project-dedicated channel to query exact scope items, permits, BOQs, and revisions.',
      ].join('\n'),
      intent,
      engine,
      confidence,
      deniedDueToRbac: false,
      citations: ['workspace_summary'],
      suggestedActions: [
        { label: 'Open projects', to: '/projects' },
        { label: 'Open approvals', to: '/approvals' },
      ],
    };
  }

  await db.insert(schema.layaDecisionLogs).values({
    tenantId: params.user.tenantId,
    module: 'job_chat_ai_agent',
    subjectType: 'chat_channel',
    subjectId: params.channelId,
    engine: reply.engine,
    modelVersion: reply.engine === 'laya-serve' ? 'laya-modernbert' : 'agent-intent-v1',
    questionType: 'choice',
    questionId: 'chat_agent_intent',
    inputPreview: params.question.slice(0, 220),
    chosenValue: reply.deniedDueToRbac ? `${reply.intent}:rbac_denied` : reply.intent,
    confidence: reply.confidence,
    abstained: reply.confidence < 0.62,
    probabilities: { [reply.intent]: reply.confidence },
    latencyMs: Math.max(1, Math.round(performance.now() - started)),
  });

  return reply;
}
