import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Download, Eye, EyeOff, Pause, Play, Printer, RefreshCw } from 'lucide-react';
import {
  ASSET_CLASS_LABELS,
  EMIRATE_LABELS,
  formatAed,
  formatDateTimeDubai,
  formatPercent,
  type AssetClass,
  type BidScoreBreakdown,
  type Emirate,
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
  LoadingState,
  Modal,
  Select,
  StatusBadge,
} from '../components/ui';

interface ExecJob {
  id: string;
  code: string;
  title: string;
  clientName: string;
  emirate: string;
  assetClass: string;
  status: string;
  areaSqm: number;
  accountableName: string;
  accountableRole: string;
  bidScore: number;
  bidBand: string;
  bidBreakdown: BidScoreBreakdown;
  latestQuote: {
    id: string;
    quoteNumber: string;
    revision: number;
    status: string;
    valueExVatAed: number;
    grossMarginPct: number | null;
    assignedToName: string;
    openedByAssigneeAt: string | null;
    approvalDueAt: string | null;
    reminderCount: number;
    isOverdue: boolean;
  } | null;
  updatedAt: string;
}

interface ExecPayload {
  generatedAtUtc: string;
  metrics: {
    activeProjects: number;
    totalQuotes: number;
    pipelineExVat: number;
    avgGrossMarginPct: number | null;
    certifiedExVat: number;
    collectedAed: number;
    receivablesAed: number;
    committedPoExVat: number;
    avgTurnaroundHours: number;
    pendingApprovalCount: number;
    unopenedCount: number;
    overdueCount: number;
    lowStockCount: number;
  };
  attention: Array<{ id: string; severity: 'danger' | 'warn' | 'info'; title: string; detail: string; to: string; actionLabel: string }>;
  jobs: ExecJob[];
  dimensions: {
    byEmirate: Array<{ key: string; label: string; valueAed: number }>;
    byAssetClass: Array<{ key: string; label: string; valueAed: number }>;
    byStatus: Array<{ key: string; count: number }>;
  };
  timeline: Array<{ id: string; kind: 'approval' | 'audit' | 'ai'; title: string; detail: string; actor: string; at: string }>;
  filterOptions: { projects: Array<{ id: string; code: string; title: string }> };
}

function BarDimensionCard({
  title,
  items,
  formatVal,
}: {
  title: string;
  items: Array<{ key: string; label: string; value: number }>;
  formatVal: (v: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <Card compact>
      <h3 className="card-title" style={{ marginBottom: 12 }}>{title}</h3>
      {items.length === 0 ? (
        <div className="muted">No matching records.</div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {items.map((item, idx) => (
            <div key={item.key}>
              <div className="row-between" style={{ fontSize: 12, marginBottom: 4 }}>
                <span>{item.label}</span>
                <strong className="tabular">{formatVal(item.value)}</strong>
              </div>
              <div style={{ height: 8, background: 'var(--bg-subtle)', borderRadius: 4, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.max(3, Math.round((item.value / max) * 100))}%`,
                    height: '100%',
                    borderRadius: 4,
                    background: idx === 0 ? 'var(--accent)' : 'var(--border-strong)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function OverviewPage() {
  const { can } = useAuth();
  const [data, setData] = useState<ExecPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [scoreModalJob, setScoreModalJob] = useState<ExecJob | null>(null);

  const [dateRange, setDateRange] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [emirate, setEmirate] = useState('all');
  const [assetClass, setAssetClass] = useState('all');
  const [status, setStatus] = useState('all');
  const [projectId, setProjectId] = useState('all');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ dateRange, emirate, assetClass, status, projectId });
      const res = await apiRequest<ExecPayload>(`/api/v1/dashboard/executive?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load executive report.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dateRange, emirate, assetClass, status, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Opt-in live 30s polling with explicit pause control (WCAG 2.2.2)
  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void load(true);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  const sendQuickNudge = async (quoteId: string, label: string) => {
    const res = await apiRequest<{ reminderCount: number }>(`/api/v1/approvals/${quoteId}/remind`, {
      method: 'POST',
      body: JSON.stringify({ note: `CEO nudge from Overview on ${label}` }),
    });
    setNotice(`Reminder #${res.reminderCount} sent and posted in job chat for ${label}.`);
    await load(true);
  };

  const exportCsv = () => {
    if (!data) return;
    const header = ['Code', 'Project', 'Client', 'Emirate', 'Asset Class', 'Status', 'Accountable Owner', 'Bid Score', 'Latest Quote', 'Value ex VAT (AED)', 'Reviewer', 'Opened At', 'Overdue'];
    const rows = data.jobs.map((j) => [
      j.code,
      `"${j.title.replaceAll('"', '""')}"`,
      `"${j.clientName.replaceAll('"', '""')}"`,
      j.emirate,
      j.assetClass,
      j.status,
      `"${j.accountableName.replaceAll('"', '""')}"`,
      j.bidScore,
      j.latestQuote ? `${j.latestQuote.quoteNumber} Rev ${j.latestQuote.revision}` : '',
      j.latestQuote?.valueExVatAed ?? 0,
      j.latestQuote?.assignedToName ?? '',
      j.latestQuote?.openedByAssigneeAt ?? 'Not opened',
      j.latestQuote?.isOverdue ? 'YES' : 'NO',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qiyas-executive-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetFilters = () => {
    setDateRange('all');
    setEmirate('all');
    setAssetClass('all');
    setStatus('all');
    setProjectId('all');
  };

  return (
    <AppShell
      title="Executive overview"
      actions={
        <div className="inline-group no-print">
          <Button size="sm" variant={autoRefresh ? 'primary' : 'secondary'} aria-pressed={autoRefresh} onClick={() => setAutoRefresh((v) => !v)}>
            {autoRefresh ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
            {autoRefresh ? 'Pause 30s live' : 'Auto-refresh 30s'}
          </Button>
          <Button size="sm" onClick={() => void load(true)}>
            <RefreshCw size={13} aria-hidden="true" /> Refresh
          </Button>
          <Button size="sm" onClick={exportCsv} disabled={!data}>
            <Download size={13} aria-hidden="true" /> CSV
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer size={13} aria-hidden="true" /> Print
          </Button>
          {can('canCreateProject') ? (
            <Link to="/projects"><Button size="sm" variant="primary">New project</Button></Link>
          ) : null}
        </div>
      }
    >
      {notice ? (
        <div className="alert-banner alert-success no-print" role="status">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}

      <Card compact className="no-print">
        <div className="form-grid-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field label="Date window" htmlFor="ov-date">
            <Select id="ov-date" value={dateRange} onChange={(e) => setDateRange(e.target.value as 'all' | '7d' | '30d' | '90d')}>
              <option value="all">All dates</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
            </Select>
          </Field>
          <Field label="Emirate" htmlFor="ov-em">
            <Select id="ov-em" value={emirate} onChange={(e) => setEmirate(e.target.value)}>
              <option value="all">All emirates</option>
              {Object.entries(EMIRATE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Asset class" htmlFor="ov-asset">
            <Select id="ov-asset" value={assetClass} onChange={(e) => setAssetClass(e.target.value)}>
              <option value="all">All sectors</option>
              {Object.entries(ASSET_CLASS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Stage / status" htmlFor="ov-st">
            <Select id="ov-st" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="survey">Site survey</option>
              <option value="quoting">Quoting</option>
              <option value="sent">Sent to client</option>
              <option value="won">Awarded</option>
              <option value="lost">Lost</option>
            </Select>
          </Field>
          <Field label="Project" htmlFor="ov-proj">
            <Select id="ov-proj" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="all">All projects</option>
              {data?.filterOptions.projects.map((p) => (
                <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
              ))}
            </Select>
          </Field>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Button size="sm" variant="ghost" onClick={resetFilters}>Reset filters</Button>
          </div>
        </div>
      </Card>

      {loading ? <LoadingState label="Loading executive report…" /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <div className="stack">
          <div className="row-between">
            <span className="muted">Snapshot updated: {formatDateTimeDubai(data.generatedAtUtc)} (Dubai GST)</span>
            <Link to="/legend" className="muted">Scoring &amp; KPI definitions</Link>
          </div>

          <div className="kpi-grid">
            <Card compact>
              <div className="kpi-label">Active pipeline (ex. VAT)</div>
              <div className="kpi-value">{formatAed(data.metrics.pipelineExVat, 0)}</div>
              <div className="kpi-meta">{data.metrics.activeProjects} project(s) · {data.metrics.totalQuotes} quote(s)</div>
            </Card>
            <Card compact>
              <div className="kpi-label">{can('canViewInternalMargins') ? 'Avg gross margin' : 'Certified IPC (ex. VAT)'}</div>
              <div className="kpi-value">
                {can('canViewInternalMargins') && data.metrics.avgGrossMarginPct !== null
                  ? formatPercent(data.metrics.avgGrossMarginPct)
                  : formatAed(data.metrics.certifiedExVat, 0)}
              </div>
              <div className="kpi-meta">{can('canViewInternalMargins') ? 'vs. 15%–25% UAE benchmark' : 'Cumulative certified works'}</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Pending receivables</div>
              <div className="kpi-value">{formatAed(data.metrics.receivablesAed, 0)}</div>
              <div className="kpi-meta">Collected: {formatAed(data.metrics.collectedAed, 0)} · POs: {formatAed(data.metrics.committedPoExVat, 0)}</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Approvals needing eyes</div>
              <div className="kpi-value">{data.metrics.pendingApprovalCount}</div>
              <div className="kpi-meta">{data.metrics.unopenedCount} unopened · {data.metrics.overdueCount} overdue · {data.metrics.lowStockCount} low-stock</div>
            </Card>
          </div>

          {data.attention.length > 0 ? (
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">CEO attention queue (exceptions only)</h2>
                  <p className="card-subtitle">Only unopened approvals, SLA breaches, low stock, and pending client VOs surface here.</p>
                </div>
              </div>
              <div className="stack" style={{ gap: 8 }}>
                {data.attention.map((item) => (
                  <div
                    key={item.id}
                    className={`alert-banner ${item.severity === 'danger' ? 'alert-danger' : item.severity === 'warn' ? 'alert-warn' : 'alert-info'}`}
                  >
                    <div>
                      <strong>{item.title}</strong>
                      <div className="muted" style={{ color: 'inherit', opacity: 0.9 }}>{item.detail}</div>
                    </div>
                    <Link to={item.to}><Button size="sm">{item.actionLabel}</Button></Link>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          <div className="form-grid-3">
            <BarDimensionCard
              title="Pipeline by emirate"
              items={data.dimensions.byEmirate.map((d) => ({ key: d.key, label: d.label, value: d.valueAed }))}
              formatVal={(v) => formatAed(v, 0)}
            />
            <BarDimensionCard
              title="Pipeline by sector"
              items={data.dimensions.byAssetClass.map((d) => ({ key: d.key, label: d.label, value: d.valueAed }))}
              formatVal={(v) => formatAed(v, 0)}
            />
            <BarDimensionCard
              title="Projects by stage"
              items={data.dimensions.byStatus.map((d) => ({ key: d.key, label: d.key.charAt(0).toLocaleUpperCase('en-AE') + d.key.slice(1), value: d.count }))}
              formatVal={(v) => `${v} job(s)`}
            />
          </div>

          <Card>
            <div className="card-header">
              <div>
                <h2 className="card-title">Job-by-job accountability &amp; live read-receipts</h2>
                <p className="card-subtitle">See who owns each job, how its bid score was calculated, whether the reviewer opened pending approvals, and send a nudge.</p>
              </div>
              <Link to="/projects" className="muted">Edit / manage projects</Link>
            </div>
            {data.jobs.length === 0 ? (
              <EmptyState title="No jobs match these filters" description="Widen the date range or reset filters to see all jobs." />
            ) : (
              <div className="table-wrap" role="region" tabIndex={0} aria-label="Job accountability report">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Job owner</th>
                      <th className="num">Bid score</th>
                      <th>Latest quote / reviewer</th>
                      <th>Read-receipt &amp; SLA</th>
                      <th>Status</th>
                      <th className="no-print" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.jobs.map((j) => (
                      <tr key={j.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{j.title}</div>
                          <div className="muted">{j.code} · {j.clientName} · {EMIRATE_LABELS[j.emirate as Emirate] ?? j.emirate}</div>
                        </td>
                        <td>{j.accountableName}</td>
                        <td className="num">
                          <button type="button" className="chip-btn" onClick={() => setScoreModalJob(j)}>
                            {j.bidScore}/100
                          </button>
                        </td>
                        <td>
                          {j.latestQuote ? (
                            <>
                              <div><strong>{j.latestQuote.quoteNumber} Rev {j.latestQuote.revision}</strong> · {formatAed(j.latestQuote.valueExVatAed, 0)}</div>
                              <div className="muted">Reviewer: {j.latestQuote.assignedToName}</div>
                            </>
                          ) : (
                            <span className="muted">No quote yet</span>
                          )}
                        </td>
                        <td>
                          {j.latestQuote && j.latestQuote.status === 'pending_approval' ? (
                            <div className="stack" style={{ gap: 4 }}>
                              {j.latestQuote.openedByAssigneeAt ? (
                                <Badge tone="success"><Eye size={12} aria-hidden="true" /> Opened {formatDateTimeDubai(j.latestQuote.openedByAssigneeAt)}</Badge>
                              ) : (
                                <Badge tone="warn"><EyeOff size={12} aria-hidden="true" /> Not opened yet</Badge>
                              )}
                              {j.latestQuote.isOverdue ? <Badge tone="danger">SLA overdue</Badge> : null}
                            </div>
                          ) : (
                            <span className="muted">Updated {formatDateTimeDubai(j.updatedAt)}</span>
                          )}
                        </td>
                        <td><StatusBadge status={j.status} /></td>
                        <td className="num no-print">
                          <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
                            {j.latestQuote?.status === 'pending_approval' ? (
                              <Button size="sm" onClick={() => void sendQuickNudge(j.latestQuote!.id, `${j.latestQuote!.quoteNumber}`)}>
                                <BellRing size={13} aria-hidden="true" /> Nudge
                              </Button>
                            ) : null}
                            <Link to={`/projects/${j.id}/survey`}><Button size="sm">Open</Button></Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <div className="card-header">
              <div>
                <h2 className="card-title">Unified real-time timeline</h2>
                <p className="card-subtitle">Combined audit trail, approval assignments/read-receipts/nudges, and AI decisions in Dubai time.</p>
              </div>
            </div>
            {data.timeline.length === 0 ? (
              <div className="muted">No timeline activity recorded for these filters.</div>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {data.timeline.slice(0, 14).map((ev) => (
                  <div key={ev.id} className="row-between" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                    <div className="inline-group">
                      <Badge tone={ev.kind === 'approval' ? 'warn' : ev.kind === 'ai' ? 'accent' : 'neutral'}>
                        {ev.kind === 'approval' ? 'Approval' : ev.kind === 'ai' ? 'AI' : 'Audit'}
                      </Badge>
                      <div>
                        <strong style={{ fontSize: 13 }}>{ev.title}</strong>
                        <span className="muted" style={{ marginLeft: 8 }}>{ev.detail}</span>
                      </div>
                    </div>
                    <span className="muted">{ev.actor} · {formatDateTimeDubai(ev.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {scoreModalJob ? (
        <Modal title={`Bid score breakdown — ${scoreModalJob.code}`} onClose={() => setScoreModalJob(null)}>
          <div className="stack">
            <div className="row-between">
              <strong style={{ fontSize: 18 }}>{scoreModalJob.bidBreakdown.score} / 100</strong>
              <Badge tone={scoreModalJob.bidBreakdown.band === 'high_priority' ? 'success' : scoreModalJob.bidBreakdown.band === 'qualified' ? 'accent' : 'warn'}>
                {scoreModalJob.bidBreakdown.bandLabel}
              </Badge>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Factor</th><th>Condition / reason</th><th className="num">Points</th></tr>
                </thead>
                <tbody>
                  {scoreModalJob.bidBreakdown.factors.map((f) => (
                    <tr key={f.code}>
                      <td style={{ fontWeight: 600 }}>{f.label}</td>
                      <td className="muted">{f.reason}</td>
                      <td className="num" style={{ fontWeight: 600 }}>{f.points > 0 ? `+${f.points}` : f.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row-between">
              <span className="muted">Calculated deterministically (range 10–98).</span>
              <Link to="/legend"><Button size="sm">Open full legend</Button></Link>
            </div>
          </div>
        </Modal>
      ) : null}
    </AppShell>
  );
}
