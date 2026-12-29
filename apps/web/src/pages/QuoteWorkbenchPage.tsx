import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, Download, GitBranch, Link2, Plus, Save, Trash2 } from 'lucide-react';
import {
  ASSET_CLASS_LABELS,
  FINISH_TIER_LABELS,
  PERMIT_TRIGGER_LABELS,
  TRADE_COST_CODES,
  TRADE_LABELS,
  formatAed,
  formatDateDubai,
  formatDateTimeDubai,
  formatNumber,
  formatPercent,
  roundQty,
  type AssetClass,
  type ExecutionMode,
  type FinishTier,
  type FitOutTrade,
  type VatTreatment,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  SegmentedControl,
  Select,
  StatusBadge,
  Textarea,
} from '../components/ui';

type QuoteTab = 'boq' | 'visual' | 'layman' | 'technical' | 'margin' | 'share';

interface QuoteLineRow {
  id?: string;
  rateItemId?: string | null;
  surveyItemId?: string | null;
  zoneName: string;
  trade: FitOutTrade;
  costCode: string;
  title: string;
  technicalSpec: string;
  laymanDescription: string;
  vendorRef: string;
  unit: string;
  netQty: number;
  wastagePct: number;
  grossQty: number;
  executionMode: ExecutionMode;
  materialUnitCostAed?: number;
  laborUnitCostAed?: number;
  subcontractUnitCostAed?: number;
  equipmentUnitCostAed?: number;
  consumablesUnitCostAed?: number;
  markupPct?: number;
  overrideUnitRateExVatAed?: number | null;
  unitDirectCostAed?: number;
  unitRateExVatAed: number;
  lineDirectCostAed?: number;
  lineSubtotalExVatAed: number;
  lineVatAed: number;
  lineTotalInclVatAed: number;
  lineGrossProfitAed?: number;
  lineGrossMarginPct?: number;
  vatTreatment: VatTreatment;
  optionTier: 'base' | 'optional_upgrade' | 'value_engineered';
  sortOrder: number;
}

interface QuotePayload {
  tenant: {
    companyName: string;
    trn: string;
    minGrossMarginPct?: number;
    vatRatePct: number;
  };
  project: {
    id: string;
    code: string;
    title: string;
    clientName: string;
    emirate: string;
    assetClass: string;
    finishTier: string;
    areaSqm: number;
    permitTriggers: string[];
  };
  quote: {
    id: string;
    quoteNumber: string;
    revision: number;
    title: string;
    status: string;
    validityDays: number;
    emirateModifierPct: number;
    mallNightWorkPremiumPct: number;
    urgencyMultiplierPct: number;
    overheadAllocationPct?: number;
    contingencyPct?: number;
    commissionReservePct?: number;
    discountAed: number;
    preliminariesAed: number;
    subtotalExVatAed: number;
    taxableAmountExVatAed: number;
    vatTotalAed: number;
    grandTotalInclVatAed: number;
    totalDirectCostAed?: number;
    grossProfitAed?: number;
    grossMarginPct?: number;
    projectedNetProfitAed?: number;
    projectedNetMarginPct?: number;
    laymanIntro: string;
    technicalNotes: string;
    exclusions: string;
    paymentTermsSummary: string;
    requiresOwnerApproval: boolean;
    approvalReason?: string | null;
    createdAt: string;
  };
  lines: QuoteLineRow[];
  photos: Array<{
    id: string;
    url: string;
    quoteLineId: string | null;
    photoRole: string;
    caption: string;
    isConceptIllustrative: boolean;
  }>;
  benchmarkCheck: {
    status: string;
    ratePerSqmAed: number;
    bandLowAed: number | null;
    bandHighAed: number | null;
    message: string;
  };
  documentHash: string;
}

interface RateRow {
  id: string;
  code: string;
  title: string;
  trade: FitOutTrade;
  unit: string;
  defaultWastagePct: number;
  executionMode: ExecutionMode;
  materialUnitCostAed?: number;
  laborUnitCostAed?: number;
  subcontractUnitCostAed?: number;
  equipmentUnitCostAed?: number;
  consumablesUnitCostAed?: number;
  defaultMarkupPct?: number;
  specSummary: string;
  laymanDescription: string;
  preferredVendor: string;
  vatTreatment: VatTreatment;
}

interface ShareLinkRow {
  id: string;
  viewMode: string;
  documentHash: string;
  expiresAt: string;
  revokedAt: string | null;
  acknowledgedAt: string | null;
  signerName: string | null;
  signerEmail: string | null;
  signerCompany: string | null;
}

export function QuoteWorkbenchPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();

  const [tab, setTab] = useState<QuoteTab>('boq');
  const [data, setData] = useState<QuotePayload | null>(null);
  const [draftLines, setDraftLines] = useState<QuoteLineRow[]>([]);
  const [headerDraft, setHeaderDraft] = useState({
    emirateModifierPct: '0',
    mallNightWorkPremiumPct: '0',
    urgencyMultiplierPct: '0',
    preliminariesAed: '0',
    discountAed: '0',
    overheadAllocationPct: '6',
    contingencyPct: '3',
    commissionReservePct: '3',
    laymanIntro: '',
    technicalNotes: '',
    exclusions: '',
    paymentTermsSummary: '',
  });
  const [rates, setRates] = useState<RateRow[]>([]);
  const [selectedRateId, setSelectedRateId] = useState('');
  const [shareLinks, setShareLinks] = useState<ShareLinkRow[]>([]);
  const [newShareUrl, setNewShareUrl] = useState<string | null>(null);
  const [shareViewMode, setShareViewMode] = useState<'both' | 'layman' | 'technical'>('both');
  const [shareDays, setShareDays] = useState('14');
  const [approvalComment, setApprovalComment] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canEdit = can('canEditQuotePricing');
  const canSeeMargin = can('canViewInternalMargins');
  const canApprove = can('canApproveMargins');
  const canShare = can('canShareProposal');

  const applyPayload = (payload: QuotePayload) => {
    setData(payload);
    setDraftLines(payload.lines);
    setHeaderDraft({
      emirateModifierPct: String(payload.quote.emirateModifierPct),
      mallNightWorkPremiumPct: String(payload.quote.mallNightWorkPremiumPct),
      urgencyMultiplierPct: String(payload.quote.urgencyMultiplierPct),
      preliminariesAed: String(payload.quote.preliminariesAed),
      discountAed: String(payload.quote.discountAed),
      overheadAllocationPct: String(payload.quote.overheadAllocationPct ?? 6),
      contingencyPct: String(payload.quote.contingencyPct ?? 3),
      commissionReservePct: String(payload.quote.commissionReservePct ?? 3),
      laymanIntro: payload.quote.laymanIntro,
      technicalNotes: payload.quote.technicalNotes,
      exclusions: payload.quote.exclusions,
      paymentTermsSummary: payload.quote.paymentTermsSummary,
    });
  };

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [payload, rateList, links] = await Promise.all([
        apiRequest<QuotePayload>(`/api/v1/quotes/${id}`),
        apiRequest<RateRow[]>('/api/v1/rates'),
        apiRequest<ShareLinkRow[]>(`/api/v1/quotes/${id}/share-links`),
      ]);
      applyPayload(payload);
      setRates(rateList);
      setShareLinks(links);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load quotation.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!id || !canEdit) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await apiRequest<QuotePayload>(`/api/v1/quotes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          emirateModifierPct: Number(headerDraft.emirateModifierPct) || 0,
          mallNightWorkPremiumPct: Number(headerDraft.mallNightWorkPremiumPct) || 0,
          urgencyMultiplierPct: Number(headerDraft.urgencyMultiplierPct) || 0,
          preliminariesAed: Number(headerDraft.preliminariesAed) || 0,
          discountAed: Number(headerDraft.discountAed) || 0,
          overheadAllocationPct: Number(headerDraft.overheadAllocationPct) || 0,
          contingencyPct: Number(headerDraft.contingencyPct) || 0,
          commissionReservePct: Number(headerDraft.commissionReservePct) || 0,
          laymanIntro: headerDraft.laymanIntro,
          technicalNotes: headerDraft.technicalNotes,
          exclusions: headerDraft.exclusions,
          paymentTermsSummary: headerDraft.paymentTermsSummary,
          lines: draftLines.map((l, idx) => ({
            id: l.id,
            rateItemId: l.rateItemId ?? null,
            surveyItemId: l.surveyItemId ?? null,
            zoneName: l.zoneName,
            trade: l.trade,
            costCode: l.costCode || TRADE_COST_CODES[l.trade],
            title: l.title,
            technicalSpec: l.technicalSpec,
            laymanDescription: l.laymanDescription,
            vendorRef: l.vendorRef,
            unit: l.unit,
            netQty: Number(l.netQty) || 0,
            wastagePct: Number(l.wastagePct) || 0,
            executionMode: l.executionMode,
            materialUnitCostAed: Number(l.materialUnitCostAed) || 0,
            laborUnitCostAed: Number(l.laborUnitCostAed) || 0,
            subcontractUnitCostAed: Number(l.subcontractUnitCostAed) || 0,
            equipmentUnitCostAed: Number(l.equipmentUnitCostAed) || 0,
            consumablesUnitCostAed: Number(l.consumablesUnitCostAed) || 0,
            markupPct: Number(l.markupPct) || 0,
            overrideUnitRateExVatAed:
              l.overrideUnitRateExVatAed === null || l.overrideUnitRateExVatAed === undefined
                ? null
                : Number(l.overrideUnitRateExVatAed),
            vatTreatment: l.vatTreatment,
            optionTier: l.optionTier,
            sortOrder: idx,
          })),
        }),
      });
      applyPayload(updated);
      setNotice('Quotation recalculated and saved.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const addLineFromRate = () => {
    const rate = rates.find((r) => r.id === selectedRateId);
    if (!rate) return;
    setDraftLines((prev) => [
      ...prev,
      {
        rateItemId: rate.id,
        zoneName: 'General',
        trade: rate.trade,
        costCode: TRADE_COST_CODES[rate.trade],
        title: rate.title,
        technicalSpec: rate.specSummary,
        laymanDescription: rate.laymanDescription,
        vendorRef: rate.preferredVendor,
        unit: rate.unit,
        netQty: 1,
        wastagePct: rate.defaultWastagePct,
        grossQty: roundQty(1 + rate.defaultWastagePct / 100),
        executionMode: rate.executionMode,
        materialUnitCostAed: rate.materialUnitCostAed ?? 0,
        laborUnitCostAed: rate.laborUnitCostAed ?? 0,
        subcontractUnitCostAed: rate.subcontractUnitCostAed ?? 0,
        equipmentUnitCostAed: rate.equipmentUnitCostAed ?? 0,
        consumablesUnitCostAed: rate.consumablesUnitCostAed ?? 0,
        markupPct: rate.defaultMarkupPct ?? 25,
        overrideUnitRateExVatAed: null,
        unitRateExVatAed: 0,
        lineSubtotalExVatAed: 0,
        lineVatAed: 0,
        lineTotalInclVatAed: 0,
        vatTreatment: rate.vatTreatment,
        optionTier: 'base',
        sortOrder: prev.length,
      },
    ]);
    setSelectedRateId('');
    setNotice('Added line item from rate library. Click Save & recalculate to update totals.');
  };

  const updateLine = <K extends keyof QuoteLineRow>(idx: number, key: K, val: QuoteLineRow[K]) => {
    setDraftLines((prev) => prev.map((row, i) => (i === idx ? { ...row, [key]: val } : row)));
  };

  const handlePairPhoto = async (photoId: string, quoteLineId: string, photoRole: string, isConceptIllustrative: boolean) => {
    await apiRequest(`/api/v1/photos/${photoId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        quoteLineId: quoteLineId || null,
        photoRole,
        isConceptIllustrative,
      }),
    });
    await load();
  };

  const handleCreateRevision = async () => {
    if (!id) return;
    const rev = await apiRequest<QuotePayload>(`/api/v1/quotes/${id}/revisions`, { method: 'POST' });
    navigate(`/quotes/${rev.quote.id}`);
  };

  const handleApproval = async (decision: 'approved' | 'declined') => {
    if (!id) return;
    try {
      await apiRequest(`/api/v1/quotes/${id}/approval`, {
        method: 'POST',
        body: JSON.stringify({ decision, comment: approvalComment }),
      });
      setApprovalComment('');
      setNotice(`Quote marked as ${decision}.`);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Approval update failed.');
    }
  };

  const handleCreateShareLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    try {
      const created = await apiRequest<{ shareUrl: string }>(`/api/v1/quotes/${id}/share-links`, {
        method: 'POST',
        body: JSON.stringify({ viewMode: shareViewMode, expiresInDays: Number(shareDays) || 14 }),
      });
      const fullUrl = `${window.location.origin}${created.shareUrl}`;
      setNewShareUrl(fullUrl);
      setNotice('Share link created.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not create share link.');
    }
  };

  const handleRevokeLink = async (linkId: string) => {
    await apiRequest(`/api/v1/share-links/${linkId}`, { method: 'DELETE' });
    await load();
  };

  const tabOptions: Array<{ value: QuoteTab; label: string }> = [
    { value: 'boq', label: 'BOQ pricing' },
    { value: 'visual', label: 'Visual pairing' },
    { value: 'layman', label: 'Layman view' },
    { value: 'technical', label: 'Technical view' },
    ...(canSeeMargin ? [{ value: 'margin' as QuoteTab, label: 'Internal margin' }] : []),
    { value: 'share', label: 'Revisions & share' },
  ];

  const groupedByZone = new Map<string, QuoteLineRow[]>();
  if (data) {
    for (const ln of data.lines) {
      const arr = groupedByZone.get(ln.zoneName) ?? [];
      arr.push(ln);
      groupedByZone.set(ln.zoneName, arr);
    }
  }

  return (
    <AppShell
      title={data ? `${data.quote.quoteNumber} Rev ${data.quote.revision}` : 'Quotation'}
      actions={
        data ? (
          <div className="inline-group no-print">
            <Link to={`/projects/${data.project.id}/drawings`}>
              <Button size="sm">2D / 3D drawings</Button>
            </Link>
            <Link to={`/chat?projectId=${data.project.id}`}>
              <Button size="sm">Job chat</Button>
            </Link>
            <a href={`/api/v1/quotes/${data.quote.id}/pdf?mode=layman`} target="_blank" rel="noreferrer">
              <Button size="sm"><Download size={14} /> Layman PDF</Button>
            </a>
            <a href={`/api/v1/quotes/${data.quote.id}/pdf?mode=technical`} target="_blank" rel="noreferrer">
              <Button size="sm"><Download size={14} /> Technical PDF</Button>
            </a>
            {canEdit ? (
              <Button variant="primary" size="sm" disabled={saving} onClick={() => void handleSave()}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save & recalculate'}
              </Button>
            ) : null}
          </div>
        ) : null
      }
    >
      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <>
          {notice ? (
            <div className="alert-banner alert-info no-print">
              <span>{notice}</span>
              <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
            </div>
          ) : null}

          {data.quote.requiresOwnerApproval && data.quote.status === 'pending_approval' ? (
            <div className="alert-banner alert-warn no-print">
              <span>
                <strong>Owner margin-floor approval required.</strong>{' '}
                {data.quote.approvalReason ?? 'Margin is below the configured tenant floor. External sharing is blocked until approved.'}
              </span>
              {canApprove ? (
                <Button size="sm" onClick={() => setTab('margin')}>Review margin</Button>
              ) : null}
            </div>
          ) : null}

          <Card compact className="no-print">
            <div className="row-between">
              <div>
                <div style={{ fontWeight: 600 }}>{data.quote.title}</div>
                <div className="muted">
                  {data.project.clientName} · {ASSET_CLASS_LABELS[data.project.assetClass as AssetClass] ?? data.project.assetClass} ·{' '}
                  {FINISH_TIER_LABELS[data.project.finishTier as FinishTier] ?? data.project.finishTier} ·{' '}
                  {formatNumber(data.project.areaSqm, 1)} sqm ·{' '}
                  <Link to={`/projects/${data.project.id}/survey`}>Back to survey</Link>
                </div>
              </div>
              <div className="inline-group">
                <span className="tabular" style={{ fontWeight: 600, fontSize: 16 }}>
                  {formatAed(data.quote.grandTotalInclVatAed)}
                </span>
                <span className="muted">incl. 5% VAT</span>
                <StatusBadge status={data.quote.status} />
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <SegmentedControl value={tab} onChange={setTab} options={tabOptions} ariaLabel="Proposal workspace view" />
            </div>
          </Card>

          {tab === 'boq' ? (
            <div className="stack">
              <Card>
                <div className="card-header">
                  <div>
                    <h2 className="card-title">Pricing modifiers & benchmark check</h2>
                    <p className="card-subtitle">{data.benchmarkCheck.message}</p>
                  </div>
                  <Badge
                    tone={
                      data.benchmarkCheck.status === 'within_band'
                        ? 'success'
                        : data.benchmarkCheck.status === 'below_band'
                          ? 'warn'
                          : 'neutral'
                    }
                  >
                    {formatAed(data.benchmarkCheck.ratePerSqmAed, 0)} / sqm
                  </Badge>
                </div>
                <div className="form-grid-3">
                  <Field label="Emirate modifier (%)" htmlFor="m-em">
                    <Input id="m-em" type="number" step="0.5" disabled={!canEdit} value={headerDraft.emirateModifierPct} onChange={(e) => setHeaderDraft({ ...headerDraft, emirateModifierPct: e.target.value })} />
                  </Field>
                  <Field label="Mall night-work premium (%)" htmlFor="m-mall">
                    <Input id="m-mall" type="number" step="0.5" disabled={!canEdit} value={headerDraft.mallNightWorkPremiumPct} onChange={(e) => setHeaderDraft({ ...headerDraft, mallNightWorkPremiumPct: e.target.value })} />
                  </Field>
                  <Field label="Urgent turnaround (%)" htmlFor="m-urg">
                    <Input id="m-urg" type="number" step="1" disabled={!canEdit} value={headerDraft.urgencyMultiplierPct} onChange={(e) => setHeaderDraft({ ...headerDraft, urgencyMultiplierPct: e.target.value })} />
                  </Field>
                  <Field label="Preliminaries lump sum (AED)" htmlFor="m-pre">
                    <Input id="m-pre" type="number" step="100" disabled={!canEdit} value={headerDraft.preliminariesAed} onChange={(e) => setHeaderDraft({ ...headerDraft, preliminariesAed: e.target.value })} />
                  </Field>
                  <Field label="Commercial discount (AED)" htmlFor="m-disc">
                    <Input id="m-disc" type="number" step="100" disabled={!canEdit} value={headerDraft.discountAed} onChange={(e) => setHeaderDraft({ ...headerDraft, discountAed: e.target.value })} />
                  </Field>
                </div>
              </Card>

              <Card>
                <div className="card-header">
                  <div>
                    <h2 className="card-title">BOQ line items</h2>
                    <p className="card-subtitle">Net take-off quantities stay separated from gross procurement quantities (net + wastage %).</p>
                  </div>
                  {canEdit ? (
                    <div className="inline-group" style={{ flexWrap: 'nowrap' }}>
                      <Select value={selectedRateId} onChange={(e) => setSelectedRateId(e.target.value)} style={{ width: 260 }}>
                        <option value="">Add from rate library…</option>
                        {rates.map((r) => (
                          <option key={r.id} value={r.id}>{r.code} — {r.title}</option>
                        ))}
                      </Select>
                      <Button size="sm" disabled={!selectedRateId} onClick={addLineFromRate}>
                        <Plus size={14} /> Add
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Zone / item</th>
                        <th>Trade</th>
                        <th className="num">Net qty</th>
                        <th className="num">Wastage %</th>
                        <th className="num">Gross qty</th>
                        {canSeeMargin ? <th className="num">Markup %</th> : null}
                        {canSeeMargin ? <th className="num">Rate override</th> : null}
                        <th className="num">Quoted rate</th>
                        <th className="num">Subtotal ex. VAT</th>
                        {canEdit ? <th /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {draftLines.map((ln, idx) => (
                        <tr key={ln.id ?? `new-${idx}`}>
                          <td style={{ minWidth: 220 }}>
                            <div style={{ fontWeight: 600 }}>{ln.title}</div>
                            <div className="muted">{ln.zoneName} / {ln.costCode}</div>
                          </td>
                          <td>
                            <Badge tone="neutral">{TRADE_LABELS[ln.trade] ?? ln.trade}</Badge>
                          </td>
                          <td className="num">
                            {canEdit ? (
                              <Input
                                type="number"
                                step="0.1"
                                min="0"
                                value={ln.netQty}
                                onChange={(e) => updateLine(idx, 'netQty', Number(e.target.value))}
                                style={{ width: 80, textAlign: 'right' }}
                              />
                            ) : (
                              formatNumber(ln.netQty, 2)
                            )}{' '}
                            <span className="muted">{ln.unit}</span>
                          </td>
                          <td className="num">
                            {canEdit ? (
                              <Input
                                type="number"
                                step="0.5"
                                min="0"
                                max="100"
                                value={ln.wastagePct}
                                onChange={(e) => updateLine(idx, 'wastagePct', Number(e.target.value))}
                                style={{ width: 70, textAlign: 'right' }}
                              />
                            ) : (
                              formatPercent(ln.wastagePct, 1)
                            )}
                          </td>
                          <td className="num">{formatNumber(ln.netQty * (1 + ln.wastagePct / 100), 2)}</td>
                          {canSeeMargin ? (
                            <td className="num">
                              <Input
                                type="number"
                                step="1"
                                disabled={!canEdit}
                                value={ln.markupPct ?? 25}
                                onChange={(e) => updateLine(idx, 'markupPct', Number(e.target.value))}
                                style={{ width: 70, textAlign: 'right' }}
                              />
                            </td>
                          ) : null}
                          {canSeeMargin ? (
                            <td className="num">
                              <Input
                                type="number"
                                step="1"
                                placeholder="Auto"
                                disabled={!canEdit}
                                value={ln.overrideUnitRateExVatAed ?? ''}
                                onChange={(e) =>
                                  updateLine(
                                    idx,
                                    'overrideUnitRateExVatAed',
                                    e.target.value === '' ? null : Number(e.target.value),
                                  )
                                }
                                style={{ width: 88, textAlign: 'right' }}
                              />
                            </td>
                          ) : null}
                          <td className="num">{formatAed(ln.unitRateExVatAed)}</td>
                          <td className="num" style={{ fontWeight: 600 }}>{formatAed(ln.lineSubtotalExVatAed)}</td>
                          {canEdit ? (
                            <td className="num">
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Remove ${ln.title}`}
                                onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                              >
                                <Trash2 size={14} />
                              </Button>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          ) : null}

          {tab === 'visual' ? (
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Existing vs. proposed photo pairing</h2>
                  <p className="card-subtitle">Link uploaded site photos directly to BOQ line items to display them in the Layman proposal and PDF.</p>
                </div>
                <Link to={`/projects/${data.project.id}/survey`}>
                  <Button size="sm">Upload more photos</Button>
                </Link>
              </div>
              {data.photos.length === 0 ? (
                <EmptyState
                  title="No site photos uploaded"
                  description="Upload photos inside the project survey screen to pair Existing and Proposed visuals with line items."
                />
              ) : (
                <div className="photo-grid">
                  {data.photos.map((ph) => (
                    <div key={ph.id} className="photo-card">
                      <div className="photo-frame">
                        <img src={ph.url} alt={ph.caption || ph.photoRole} />
                        {ph.isConceptIllustrative ? (
                          <span className="photo-watermark">Illustrative — Not for Construction</span>
                        ) : null}
                      </div>
                      <div className="photo-meta">
                        <Field label="Paired line item">
                          <Select
                            value={ph.quoteLineId ?? ''}
                            onChange={(e) => void handlePairPhoto(ph.id, e.target.value, ph.photoRole, ph.isConceptIllustrative)}
                          >
                            <option value="">Unpaired</option>
                            {data.lines.map((l) => (
                              <option key={l.id} value={l.id}>{l.title}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Role">
                          <Select
                            value={ph.photoRole}
                            onChange={(e) => void handlePairPhoto(ph.id, ph.quoteLineId ?? '', e.target.value, ph.isConceptIllustrative)}
                          >
                            <option value="existing">Existing condition</option>
                            <option value="proposed">Proposed option</option>
                            <option value="reference">Reference image</option>
                            <option value="concept_render">Concept render</option>
                          </Select>
                        </Field>
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={ph.isConceptIllustrative}
                            onChange={(e) => void handlePairPhoto(ph.id, ph.quoteLineId ?? '', ph.photoRole, e.target.checked)}
                          />
                          Illustrative watermark
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {tab === 'layman' ? (
            <div className="proposal-sheet">
              <div className="proposal-banner">
                <div>
                  <div style={{ color: 'var(--accent)', fontWeight: 600 }}>{data.tenant.companyName}</div>
                  <h2 style={{ margin: '4px 0', fontSize: 22 }}>{data.quote.title}</h2>
                  <div className="muted">
                    Prepared for {data.project.clientName} · Valid {data.quote.validityDays} days from {formatDateDubai(data.quote.createdAt)}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontWeight: 600 }}>{data.quote.quoteNumber} Rev {data.quote.revision}</div>
                  {data.tenant.trn ? <div className="muted">TRN: {data.tenant.trn}</div> : null}
                </div>
              </div>

              <div style={{ background: 'var(--bg-canvas)', padding: 14, borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                {canEdit ? (
                  <Field label="Plain-language executive summary">
                    <Textarea value={headerDraft.laymanIntro} onChange={(e) => setHeaderDraft({ ...headerDraft, laymanIntro: e.target.value })} />
                  </Field>
                ) : (
                  <p style={{ margin: 0 }}>{data.quote.laymanIntro}</p>
                )}
              </div>

              {Array.from(groupedByZone.entries()).map(([zone, items]) => {
                const zTotal = items.reduce((s, i) => s + i.lineSubtotalExVatAed, 0);
                return (
                  <section key={zone}>
                    <div className="zone-summary">
                      <h3 style={{ margin: 0, fontSize: 16 }}>{zone}</h3>
                      <span className="tabular" style={{ fontWeight: 600, color: 'var(--accent)' }}>
                        {formatAed(zTotal)} ex. VAT
                      </span>
                    </div>
                    <div className="stack">
                      {items.map((item) => {
                        const paired = data.photos.filter((p) => p.quoteLineId === item.id);
                        return (
                          <div key={item.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 12 }}>
                            <div className="row-between">
                              <strong>{item.title}</strong>
                              <span className="tabular" style={{ fontWeight: 600 }}>{formatAed(item.lineSubtotalExVatAed)}</span>
                            </div>
                            <div className="muted" style={{ marginTop: 4 }}>
                              {item.laymanDescription || item.technicalSpec}
                            </div>
                            {paired.length > 0 ? (
                              <div className="photo-grid" style={{ marginTop: 10 }}>
                                {paired.map((ph) => (
                                  <div key={ph.id} className="photo-card">
                                    <div className="photo-frame" style={{ height: 120 }}>
                                      <img src={ph.url} alt={ph.caption || ph.photoRole} />
                                      {ph.isConceptIllustrative ? (
                                        <span className="photo-watermark">Illustrative — Not for Construction</span>
                                      ) : null}
                                    </div>
                                    <div className="photo-meta"><span className="muted">{ph.photoRole.replace('_', ' ')}</span></div>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              <div style={{ border: '1.5px solid var(--accent)', borderRadius: 'var(--radius-md)', padding: 16, maxWidth: 420, marginLeft: 'auto', width: '100%' }}>
                <div className="row-between"><span className="muted">Scope subtotal ex. VAT</span><span className="tabular">{formatAed(data.quote.subtotalExVatAed)}</span></div>
                {data.quote.preliminariesAed > 0 ? (
                  <div className="row-between" style={{ marginTop: 4 }}><span className="muted">Preliminaries & site logistics</span><span className="tabular">{formatAed(data.quote.preliminariesAed)}</span></div>
                ) : null}
                {data.quote.discountAed > 0 ? (
                  <div className="row-between" style={{ marginTop: 4 }}><span className="muted">Commercial discount</span><span className="tabular">-{formatAed(data.quote.discountAed)}</span></div>
                ) : null}
                <div className="row-between" style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}><span className="muted">Taxable total ex. VAT</span><span className="tabular">{formatAed(data.quote.taxableAmountExVatAed)}</span></div>
                <div className="row-between" style={{ marginTop: 4 }}><span className="muted">UAE VAT (5%)</span><span className="tabular">{formatAed(data.quote.vatTotalAed)}</span></div>
                <div className="row-between" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', fontWeight: 700, fontSize: 18, color: 'var(--accent)' }}>
                  <span>Total incl. VAT</span>
                  <span className="tabular">{formatAed(data.quote.grandTotalInclVatAed)}</span>
                </div>
              </div>

              {data.project.permitTriggers.length > 0 ? (
                <div className="alert-banner alert-warn">
                  <div>
                    <strong>Authority approvals anticipated:</strong>{' '}
                    {data.project.permitTriggers.map((t) => PERMIT_TRIGGER_LABELS[t] ?? t).join(' · ')}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'technical' ? (
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Technical & commercial BOQ</h2>
                  <p className="card-subtitle">Itemized tender view with cost codes, specifications, vendor references, and 5% UAE VAT.</p>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Cost code</th>
                      <th>Specification</th>
                      <th className="num">Qty</th>
                      <th>Unit</th>
                      <th className="num">Rate ex. VAT</th>
                      <th className="num">Amount ex. VAT</th>
                      <th className="num">VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lines.map((ln, idx) => (
                      <tr key={ln.id}>
                        <td className="num">{idx + 1}</td>
                        <td>
                          <strong>{ln.costCode}</strong>
                          <div className="muted">{TRADE_LABELS[ln.trade]}</div>
                        </td>
                        <td>
                          <strong>{ln.title}</strong>
                          <div className="muted">{ln.technicalSpec}</div>
                          {ln.vendorRef ? <div className="muted">Vendor ref: {ln.vendorRef}</div> : null}
                        </td>
                        <td className="num">{formatNumber(ln.netQty, 2)}</td>
                        <td>{ln.unit}</td>
                        <td className="num">{formatAed(ln.unitRateExVatAed)}</td>
                        <td className="num">{formatAed(ln.lineSubtotalExVatAed)}</td>
                        <td className="num">{formatAed(ln.lineVatAed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="split-2" style={{ marginTop: 18 }}>
                <Field label="Technical notes">
                  <Textarea disabled={!canEdit} value={headerDraft.technicalNotes} onChange={(e) => setHeaderDraft({ ...headerDraft, technicalNotes: e.target.value })} />
                </Field>
                <Field label="Exclusions">
                  <Textarea disabled={!canEdit} value={headerDraft.exclusions} onChange={(e) => setHeaderDraft({ ...headerDraft, exclusions: e.target.value })} />
                </Field>
                <Field label="Payment schedule summary" spanFull>
                  <Textarea disabled={!canEdit} value={headerDraft.paymentTermsSummary} onChange={(e) => setHeaderDraft({ ...headerDraft, paymentTermsSummary: e.target.value })} />
                </Field>
              </div>
              <div className="muted" style={{ marginTop: 12 }}>
                Note: Quotations are pre-invoice commercial offers. Statutory UAE tax invoices will be issued via FTA-compliant Peppol PINT-AE e-invoicing.
              </div>
            </Card>
          ) : null}

          {tab === 'margin' && canSeeMargin ? (
            <div className="stack">
              <div className="kpi-grid">
                <Card compact>
                  <div className="kpi-label">Direct cost (incl. wastage)</div>
                  <div className="kpi-value">{formatAed(data.quote.totalDirectCostAed ?? 0, 0)}</div>
                  <div className="kpi-meta">Hidden from site engineer & client</div>
                </Card>
                <Card compact>
                  <div className="kpi-label">Gross profit</div>
                  <div className="kpi-value">{formatAed(data.quote.grossProfitAed ?? 0, 0)}</div>
                  <div className="kpi-meta">
                    Gross margin {formatPercent(data.quote.grossMarginPct ?? 0)} vs. {data.tenant.minGrossMarginPct ?? 18}% floor
                  </div>
                </Card>
                <Card compact>
                  <div className="kpi-label">Projected net profit</div>
                  <div className="kpi-value">{formatAed(data.quote.projectedNetProfitAed ?? 0, 0)}</div>
                  <div className="kpi-meta">
                    Net margin {formatPercent(data.quote.projectedNetMarginPct ?? 0)} vs. 3%–8% UAE band
                  </div>
                </Card>
                <Card compact>
                  <div className="kpi-label">Benchmark rate / sqm</div>
                  <div className="kpi-value">{formatAed(data.benchmarkCheck.ratePerSqmAed, 0)}</div>
                  <div className="kpi-meta">{data.benchmarkCheck.status.replace('_', ' ')}</div>
                </Card>
              </div>

              <Card>
                <h2 className="card-title" style={{ marginBottom: 12 }}>Overhead, contingency & commission reserves</h2>
                <div className="form-grid-3">
                  <Field label="Overhead allocation (%)">
                    <Input type="number" step="0.5" disabled={!canEdit} value={headerDraft.overheadAllocationPct} onChange={(e) => setHeaderDraft({ ...headerDraft, overheadAllocationPct: e.target.value })} />
                  </Field>
                  <Field label="Contingency on direct cost (%)">
                    <Input type="number" step="0.5" disabled={!canEdit} value={headerDraft.contingencyPct} onChange={(e) => setHeaderDraft({ ...headerDraft, contingencyPct: e.target.value })} />
                  </Field>
                  <Field label="Referral commission reserve (%)">
                    <Input type="number" step="0.5" disabled={!canEdit} value={headerDraft.commissionReservePct} onChange={(e) => setHeaderDraft({ ...headerDraft, commissionReservePct: e.target.value })} />
                  </Field>
                </div>
              </Card>

              {canApprove ? (
                <Card>
                  <h2 className="card-title" style={{ marginBottom: 8 }}>Owner margin-floor decision</h2>
                  <p className="card-subtitle" style={{ marginBottom: 12 }}>
                    Current status: <StatusBadge status={data.quote.status} />
                  </p>
                  <div className="stack">
                    <Field label="Decision comment">
                      <Input
                        placeholder="Reason for approving or declining exception"
                        value={approvalComment}
                        onChange={(e) => setApprovalComment(e.target.value)}
                      />
                    </Field>
                    <div className="inline-group">
                      <Button variant="primary" onClick={() => void handleApproval('approved')}>Approve quote</Button>
                      <Button variant="danger" onClick={() => void handleApproval('declined')}>Decline quote</Button>
                    </div>
                  </div>
                </Card>
              ) : null}

              <Card>
                <h2 className="card-title" style={{ marginBottom: 12 }}>Line-level margin analysis</h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Line item</th>
                        <th>Mode</th>
                        <th className="num">Direct cost</th>
                        <th className="num">Quoted ex. VAT</th>
                        <th className="num">Gross profit</th>
                        <th className="num">Margin %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.lines.map((ln) => (
                        <tr key={ln.id}>
                          <td>{ln.title}</td>
                          <td><Badge tone="neutral">{ln.executionMode === 'subcontract' ? 'Subcontract' : 'In-house'}</Badge></td>
                          <td className="num">{formatAed(ln.lineDirectCostAed ?? 0)}</td>
                          <td className="num">{formatAed(ln.lineSubtotalExVatAed)}</td>
                          <td className="num">{formatAed(ln.lineGrossProfitAed ?? 0)}</td>
                          <td className="num">
                            <Badge tone={(ln.lineGrossMarginPct ?? 0) < (data.tenant.minGrossMarginPct ?? 18) ? 'warn' : 'success'}>
                              {formatPercent(ln.lineGrossMarginPct ?? 0)}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          ) : null}

          {tab === 'share' ? (
            <div className="split-2">
              <Card>
                <h2 className="card-title" style={{ marginBottom: 8 }}>Revisions & integrity</h2>
                <p className="card-subtitle" style={{ marginBottom: 12 }}>
                  Current document SHA-256 hash: <code>{data.documentHash.slice(0, 20)}…</code>
                </p>
                {canEdit ? (
                  <Button onClick={() => void handleCreateRevision()}>
                    <GitBranch size={15} /> Create revision Rev {data.quote.revision + 1}
                  </Button>
                ) : null}
              </Card>

              <Card>
                <h2 className="card-title" style={{ marginBottom: 8 }}>Create expiring client share link</h2>
                {canShare ? (
                  <form onSubmit={(e) => void handleCreateShareLink(e)} className="stack">
                    <div className="form-grid">
                      <Field label="Client view mode">
                        <Select value={shareViewMode} onChange={(e) => setShareViewMode(e.target.value as 'both' | 'layman' | 'technical')}>
                          <option value="both">Both views (toggle)</option>
                          <option value="layman">Layman visual only</option>
                          <option value="technical">Technical BOQ only</option>
                        </Select>
                      </Field>
                      <Field label="Expires in (days)">
                        <Input type="number" min="1" max="90" value={shareDays} onChange={(e) => setShareDays(e.target.value)} />
                      </Field>
                    </div>
                    <Button type="submit" variant="primary" disabled={data.quote.status === 'pending_approval'}>
                      <Link2 size={15} /> Generate share link
                    </Button>
                  </form>
                ) : (
                  <div className="muted">Only owners and estimators can share proposals externally.</div>
                )}

                {newShareUrl ? (
                  <div className="alert-banner alert-success" style={{ marginTop: 12 }}>
                    <span style={{ wordBreak: 'break-all', fontSize: 12 }}>{newShareUrl}</span>
                    <Button size="sm" onClick={() => void navigator.clipboard.writeText(newShareUrl)}>
                      <Copy size={13} /> Copy
                    </Button>
                  </div>
                ) : null}
              </Card>

              <Card className="form-span-full" >
                <h2 className="card-title" style={{ marginBottom: 12 }}>Issued share links & client acknowledgements</h2>
                {shareLinks.length === 0 ? (
                  <div className="muted">No share links issued yet.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Mode</th>
                          <th>Expires</th>
                          <th>Doc hash</th>
                          <th>Client acknowledgement</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {shareLinks.map((lnk) => (
                          <tr key={lnk.id}>
                            <td>{lnk.viewMode}</td>
                            <td className="muted">{formatDateTimeDubai(lnk.expiresAt)}</td>
                            <td><code>{lnk.documentHash.slice(0, 12)}</code></td>
                            <td>
                              {lnk.acknowledgedAt ? (
                                <span>
                                  <Badge tone="success">Acknowledged</Badge>{' '}
                                  <span className="muted">{lnk.signerName} ({lnk.signerEmail})</span>
                                </span>
                              ) : lnk.revokedAt ? (
                                <Badge tone="danger">Revoked</Badge>
                              ) : (
                                <Badge tone="neutral">Awaiting response</Badge>
                              )}
                            </td>
                            <td className="num">
                              {!lnk.revokedAt && canShare ? (
                                <Button size="sm" variant="ghost" onClick={() => void handleRevokeLink(lnk.id)}>
                                  Revoke
                                </Button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          ) : null}
        </>
      ) : null}
    </AppShell>
  );
}
