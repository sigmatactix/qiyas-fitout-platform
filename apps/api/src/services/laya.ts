import {
  TRADE_COST_CODES,
  TRADE_LABELS,
  computeBidScoreBreakdown,
  type AssetClass,
  type FitOutTrade,
} from '@qiyas/shared';
import { config } from '../config.js';
import { schema, type AppDb } from '../db/index.js';

export interface LayaHealthStatus {
  live: boolean;
  engine: 'laya-serve' | 'fallback-rules';
  baseUrl: string;
  minConfidence: number;
  message: string;
}

export interface LayaDecisionResult<T extends string = string> {
  engine: 'laya-serve' | 'fallback-rules';
  modelVersion: string;
  chosenValue: T;
  confidence: number;
  abstained: boolean;
  probabilities: Record<string, number>;
  latencyMs: number;
}

export interface SurveyClassificationOutput {
  trade: FitOutTrade;
  costCode: string;
  confidence: number;
  abstained: boolean;
  needsReview: boolean;
  engine: 'laya-serve' | 'fallback-rules';
  permitTriggers: string[];
  decisionLogId?: string;
}

let cachedHealth: { status: LayaHealthStatus; checkedAt: number } | null = null;
const HEALTH_CACHE_MS = 15_000;

export async function checkLayaHealth(force: boolean = false): Promise<LayaHealthStatus> {
  if (!force && cachedHealth && Date.now() - cachedHealth.checkedAt < HEALTH_CACHE_MS) {
    return cachedHealth.status;
  }

  const baseUrl = config.LAYA_BASE_URL.replace(/\/+$/, '');
  if (!baseUrl) {
    const status: LayaHealthStatus = {
      live: false,
      engine: 'fallback-rules',
      baseUrl: '',
      minConfidence: config.LAYA_MIN_CONFIDENCE,
      message: 'LAYA_BASE_URL not configured. Using calibrated deterministic rule fallback.',
    };
    cachedHealth = { status, checkedAt: Date.now() };
    return status;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(config.LAYA_TIMEOUT_MS, 1200));
    const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
    clearTimeout(timer);

    const status: LayaHealthStatus = res.ok
      ? {
          live: true,
          engine: 'laya-serve',
          baseUrl,
          minConfidence: config.LAYA_MIN_CONFIDENCE,
          message: 'Connected to self-hosted Laya decision engine (Apache 2.0, zero token cost).',
        }
      : {
          live: false,
          engine: 'fallback-rules',
          baseUrl,
          minConfidence: config.LAYA_MIN_CONFIDENCE,
          message: `Laya server returned HTTP ${res.status}. Using calibrated rule fallback.`,
        };
    cachedHealth = { status, checkedAt: Date.now() };
    return status;
  } catch {
    const status: LayaHealthStatus = {
      live: false,
      engine: 'fallback-rules',
      baseUrl,
      minConfidence: config.LAYA_MIN_CONFIDENCE,
      message:
        'Laya container not reachable locally. Start docker-compose (laya-serve) for live ML inference; using transparent rule fallback.',
    };
    cachedHealth = { status, checkedAt: Date.now() };
    return status;
  }
}

const TRADE_KEYWORDS: Record<FitOutTrade, string[]> = {
  preliminaries: ['hoarding', 'mobilization', 'protection', 'debris', 'scaffolding', 'site setup', 'cleaning', 'insurance'],
  demolition: ['demolit', 'strip', 'remove', 'dismantle', 'break', 'hack', 'dispose', 'rip out'],
  civil_masonry: ['blockwork', 'masonry', 'screed', 'plaster', 'waterproof', 'concrete', 'core drill', 'slab', 'structural'],
  partitions_drywall: ['gypsum', 'partition', 'drywall', 'stud', 'acoustic wall', 'bulkhead', 'divider'],
  ceilings: ['ceiling', 'rcp', 'grid tile', 'baffle', 'soffit', 'cove', 'drop ceiling'],
  flooring_stone: ['tile', 'porcelain', 'marble', 'stone', 'vinyl', 'epoxy', 'carpet', 'parquet', 'skirting', 'floor'],
  wall_finishes_paint: ['paint', 'wallpaper', 'cladding', 'feature wall', 'microcement', 'coating', 'finish'],
  joinery_carpentry: ['joinery', 'cabinet', 'counter', 'reception desk', 'wardrobe', 'mdf', 'veneer', 'door', 'vanity', 'carpentry', 'wood'],
  glass_aluminium: ['glass', 'aluminium', 'aluminum', 'mirror', 'shower', 'glaz', 'tempered', 'laminated', 'fluted', 'curtain wall', 'frame'],
  metalwork: ['steel', 'metal', 'brass', 'handrail', 'balustrade', 'stainless', 'pergola', 'grille', 'stair', 'pvd', 'accent trim'],
  electrical_lighting: ['electric', 'light', 'led', 'socket', 'db panel', 'wiring', 'switch', 'fixture', 'power', 'chandelier'],
  hvac_mechanical: ['hvac', 'ac ', 'air condition', 'duct', 'fcu', 'chiller', 'diffuser', 'exhaust', 'ventilation', 'fresh air'],
  plumbing_sanitary: ['plumb', 'pipe', 'drain', 'sanitary', 'wc', 'sink', 'basin', 'mixer', 'pantry', 'grease trap', 'water heater'],
  fire_life_safety: ['fire', 'sprinkler', 'smoke', 'alarm', 'civil defen', 'hassantuk', 'exit sign', 'emergency light', 'fm200'],
  it_av_automation: ['data', 'cctv', 'access control', 'av ', 'screen', 'projector', 'smart', 'automation', 'wifi', 'speaker', 'server'],
  ffe_furniture: ['sofa', 'chair', 'table', 'desk', 'furniture', 'blind', 'curtain', 'rug', 'loose', 'ff&e'],
  authority_approvals: ['authority', 'submission', 'drawing submission', 'permit', 'noc', 'approval', 'dewa', 'trakhees', 'dda', 'municipality', 'difc', 'dmcc', 'coordination'],
};

function ruleClassifyTrade(text: string): LayaDecisionResult<FitOutTrade> {
  const started = performance.now();
  const normalized = ` ${text.toLowerCase()} `;
  const scores: Record<string, number> = {};
  let bestTrade: FitOutTrade = 'preliminaries';
  let bestScore = 0;
  let totalHits = 0;

  (Object.keys(TRADE_KEYWORDS) as FitOutTrade[]).forEach((trade) => {
    const kws = TRADE_KEYWORDS[trade];
    let hits = 0;
    for (const kw of kws) {
      if (normalized.includes(kw)) hits += kw.length > 5 ? 1.5 : 1;
    }
    scores[trade] = hits;
    totalHits += hits;
    if (hits > bestScore) {
      bestScore = hits;
      bestTrade = trade;
    }
  });

  const probabilities: Record<string, number> = {};
  let confidence = 0.35;
  if (totalHits > 0) {
    for (const [k, v] of Object.entries(scores)) {
      if (v > 0) probabilities[k] = Number((v / totalHits).toFixed(3));
    }
    const share = bestScore / totalHits;
    confidence = Math.min(0.94, Number((0.45 + share * 0.45 + (bestScore > 1.5 ? 0.08 : 0)).toFixed(3)));
  }

  return {
    engine: 'fallback-rules',
    modelVersion: 'rules-v1',
    chosenValue: bestTrade,
    confidence,
    abstained: confidence < config.LAYA_MIN_CONFIDENCE,
    probabilities,
    latencyMs: Math.max(1, Math.round(performance.now() - started)),
  };
}

export function detectPermitTriggersFromText(
  text: string,
  options: { isMallUnit?: boolean; assetClass?: AssetClass; trade?: FitOutTrade },
): string[] {
  const t = text.toLowerCase();
  const triggers = new Set<string>(['landlord_noc', 'authority_fitout_permit']);

  if (options.isMallUnit) {
    triggers.add('mall_night_work');
  }
  if (
    options.trade === 'fire_life_safety' ||
    options.trade === 'partitions_drywall' ||
    options.trade === 'ceilings' ||
    /sprinkler|smoke|alarm|fire|partition|ceiling|dcd|hassantuk|exit/.test(t)
  ) {
    triggers.add('dcd_fire_approval');
  }
  if (
    options.trade === 'electrical_lighting' ||
    /db panel|load|dewa|sld|sub-meter|high draw|three phase|kitchen equipment/.test(t)
  ) {
    triggers.add('dewa_load_approval');
  }
  if (/structural|slab|core drill|mezzanine|load bearing|opening wall/.test(t)) {
    triggers.add('structural_modification');
  }
  if (options.assetClass === 'fnb' || /grease trap|hood|kitchen|restaurant|cafeteria|exhaust/.test(t)) {
    triggers.add('food_safety_approval');
  }

  return Array.from(triggers);
}

interface LayaHttpChoiceAnswer {
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
  abstained?: boolean;
}

async function callLayaTradeClassifier(text: string): Promise<LayaDecisionResult<FitOutTrade> | null> {
  const health = await checkLayaHealth();
  if (!health.live) return null;

  const started = performance.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.LAYA_TIMEOUT_MS);
    const res = await fetch(`${health.baseUrl}/v1/systemone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        state: text,
        questions: [
          {
            id: 'trade',
            type: 'choice',
            instructions: 'Classify this UAE interior fit-out site survey item into the best BOQ trade division.',
            criteria: TRADE_LABELS,
          },
        ],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const payload = (await res.json()) as {
      answers?: { trade?: LayaHttpChoiceAnswer };
      model?: string;
    };
    const answer = payload.answers?.trade;
    if (!answer?.choice || !(answer.choice in TRADE_LABELS)) return null;

    const confidence = typeof answer.confidence === 'number'
      ? Number(answer.confidence.toFixed(3))
      : Number((answer.probabilities?.[answer.choice] ?? 0.5).toFixed(3));

    return {
      engine: 'laya-serve',
      modelVersion: payload.model ?? 'laya-modernbert',
      chosenValue: answer.choice as FitOutTrade,
      confidence,
      abstained: Boolean(answer.abstained) || confidence < config.LAYA_MIN_CONFIDENCE,
      probabilities: answer.probabilities ?? { [answer.choice]: confidence },
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  } catch {
    return null;
  }
}

export async function classifySurveyItem(
  db: AppDb | null,
  params: {
    tenantId: string;
    subjectId: string;
    title: string;
    description: string;
    explicitTrade?: FitOutTrade;
    isMallUnit?: boolean;
    assetClass?: AssetClass;
  },
): Promise<SurveyClassificationOutput> {
  const combinedText = `${params.title} ${params.description}`.trim();
  const decision = (await callLayaTradeClassifier(combinedText)) ?? ruleClassifyTrade(combinedText);
  const finalTrade = params.explicitTrade ?? decision.chosenValue;
  const permitTriggers = detectPermitTriggersFromText(combinedText, {
    isMallUnit: params.isMallUnit,
    assetClass: params.assetClass,
    trade: finalTrade,
  });

  let decisionLogId: string | undefined;
  if (db) {
    const [inserted] = await db
      .insert(schema.layaDecisionLogs)
      .values({
        tenantId: params.tenantId,
        module: 'module2_survey_quote',
        subjectType: 'survey_item',
        subjectId: params.subjectId,
        engine: decision.engine,
        modelVersion: decision.modelVersion,
        questionType: 'choice',
        questionId: 'boq_trade_classification',
        inputPreview: combinedText.slice(0, 220),
        chosenValue: decision.chosenValue,
        confidence: decision.confidence,
        abstained: decision.abstained,
        probabilities: decision.probabilities,
        latencyMs: decision.latencyMs,
        humanOverrideValue: params.explicitTrade && params.explicitTrade !== decision.chosenValue ? params.explicitTrade : null,
        humanOverrideReason:
          params.explicitTrade && params.explicitTrade !== decision.chosenValue
            ? 'Estimator selected trade manually during capture'
            : null,
      })
      .returning({ id: schema.layaDecisionLogs.id });
    decisionLogId = inserted?.id;
  }

  return {
    trade: finalTrade,
    costCode: TRADE_COST_CODES[finalTrade],
    confidence: decision.confidence,
    abstained: decision.abstained,
    needsReview: decision.abstained && !params.explicitTrade,
    engine: decision.engine,
    permitTriggers,
    decisionLogId,
  };
}

export async function scoreProjectBid(
  db: AppDb,
  params: {
    tenantId: string;
    projectId: string;
    title: string;
    areaSqm: number;
    hasEmail: boolean;
    hasPhone: boolean;
    isMallUnit: boolean;
    referralSource: string;
  },
): Promise<{ score: number; engine: 'laya-serve' | 'fallback-rules' }> {
  const started = performance.now();
  const breakdown = computeBidScoreBreakdown({
    areaSqm: params.areaSqm,
    hasEmail: params.hasEmail,
    hasPhone: params.hasPhone,
    isMallUnit: params.isMallUnit,
    referralSource: params.referralSource,
  });
  const score = breakdown.score;

  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const confidence = Number((0.68 + (params.hasEmail && params.hasPhone ? 0.12 : 0)).toFixed(3));

  await db.insert(schema.layaDecisionLogs).values({
    tenantId: params.tenantId,
    module: 'module2_survey_quote',
    subjectType: 'project',
    subjectId: params.projectId,
    engine: 'fallback-rules',
    modelVersion: 'bid-score-v1',
    questionType: 'score',
    questionId: 'bid_qualification_score',
    inputPreview: `${params.title} (${params.areaSqm} sqm)`.slice(0, 220),
    chosenValue: String(score),
    confidence,
    abstained: false,
    probabilities: { normalized_score: Number((score / 100).toFixed(3)) },
    latencyMs,
  });

  return { score, engine: 'fallback-rules' };
}
