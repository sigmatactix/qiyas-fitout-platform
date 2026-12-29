import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, PlugZap, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateTimeDubai } from '@qiyas/shared';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, ErrorState, LoadingState, SegmentedControl } from '../components/ui';

type NodeStatus = 'connected' | 'fallback' | 'not_configured' | 'optional';

interface ArchNode {
  id: string;
  label: string;
  stage: string;
  category: string;
  status: NodeStatus;
  statusLabel: string;
  latencyMs?: number;
  detail: string;
  usedFor: string;
}

interface ArchPayload {
  checkedAtUtc: string;
  appType: string;
  nodes: ArchNode[];
  stack: Array<{ layer: string; technology: string; version: string; role: string }>;
  requirements: Array<{ name: string; level: string; local: string; prod: string }>;
  thirdPartyTools: Array<{ name: string; kind: string; integration: string; requirement: string; license: string }>;
  subscriptions: Array<{ item: string; necessity: string; indicativeMonthlyAed: string; notes: string }>;
  workspaceSkills: Array<{ name: string; group: string; status: string }>;
  skippedGlobalDuplicates: string[];
  architectureNotes: { microfrontends: string; eveAgentPattern: string };
}

function StatusPill({ status, label }: { status: NodeStatus; label: string }) {
  if (status === 'connected') {
    return (
      <Badge tone="success">
        <CheckCircle2 size={12} aria-hidden="true" /> {label}
      </Badge>
    );
  }
  if (status === 'fallback') {
    return (
      <Badge tone="warn">
        <AlertTriangle size={12} aria-hidden="true" /> {label}
      </Badge>
    );
  }
  if (status === 'not_configured') {
    return (
      <Badge tone="danger">
        <PlugZap size={12} aria-hidden="true" /> {label}
      </Badge>
    );
  }
  return (
    <Badge tone="neutral">
      <CircleDashed size={12} aria-hidden="true" /> {label}
    </Badge>
  );
}

export function SystemStackPage() {
  const [data, setData] = useState<ArchPayload | null>(null);
  const [selectedId, setSelectedId] = useState<string>('web-spa');
  const [tab, setTab] = useState<'workflow' | 'stack' | 'tools' | 'subscriptions' | 'skills'>('workflow');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ArchPayload>('/api/v1/system/architecture');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to probe system architecture.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = data?.nodes.find((n) => n.id === selectedId) ?? data?.nodes[0];
  const nodeById = new Map(data?.nodes.map((n) => [n.id, n]) ?? []);

  const strokeFor = (id: string) => {
    const s = nodeById.get(id)?.status;
    if (s === 'connected') return 'var(--success)';
    if (s === 'fallback') return 'var(--warn)';
    if (s === 'not_configured') return 'var(--danger)';
    return 'var(--border-strong)';
  };

  return (
    <AppShell
      title="System & stack architecture"
      actions={
        <Button size="sm" variant="primary" disabled={refreshing} onClick={() => void load(true)}>
          <RefreshCw size={14} aria-hidden="true" /> {refreshing ? 'Probing…' : 'Refresh live status'}
        </Button>
      }
    >
      {loading ? <LoadingState label="Probing live services, database, AI engine, and integrations…" /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <div className="stack">
          <div className="alert-banner alert-info">
            <span>
              <strong>Platform type:</strong> {data.appType}
            </span>
            <span className="muted">Last checked: {formatDateTimeDubai(data.checkedAtUtc)}</span>
          </div>

          <div className="kpi-grid">
            <Card compact>
              <div className="kpi-label">Connected live nodes</div>
              <div className="kpi-value">{data.nodes.filter((n) => n.status === 'connected').length}/{data.nodes.length}</div>
              <div className="kpi-meta">Real runtime probes</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Fallback / attention</div>
              <div className="kpi-value">{data.nodes.filter((n) => n.status === 'fallback' || n.status === 'not_configured').length}</div>
              <div className="kpi-meta">Rules, ASP, or connectors</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Workspace-local skills</div>
              <div className="kpi-value">{data.workspaceSkills.length}</div>
              <div className="kpi-meta">{data.skippedGlobalDuplicates.length} global dupes skipped</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Optional CAD / BIM / MCP</div>
              <div className="kpi-value">{data.thirdPartyTools.length}</div>
              <div className="kpi-meta">DXF R12 built-in export</div>
            </Card>
          </div>

          <Card compact>
            <SegmentedControl
              value={tab}
              onChange={setTab}
              ariaLabel="Architecture view"
              options={[
                { value: 'workflow', label: 'Live workflow map' },
                { value: 'stack', label: 'Build stack & requirements' },
                { value: 'tools', label: '3rd-party CAD / MCP' },
                { value: 'subscriptions', label: 'Production costs' },
                { value: 'skills', label: 'AI agents & skills' },
              ]}
            />
          </Card>

          {tab === 'workflow' ? (
            <div className="stack">
              <Card>
                <div className="card-header">
                  <div>
                    <h2 className="card-title">System architecture & live connection status</h2>
                    <p className="card-subtitle">Select any node below to inspect health, role, and fallback behavior. Status combines icons and text.</p>
                  </div>
                </div>
                <div className="arch-svg-frame" role="region" tabIndex={0} aria-label="System workflow diagram">
                  <svg viewBox="0 0 980 270" style={{ width: '100%', minWidth: 740, display: 'block', fontFamily: 'var(--font-sans)' }}>
                    <defs>
                      <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--ink-muted)" />
                      </marker>
                    </defs>
                    {/* Connections */}
                    <path d="M 180 135 L 250 135" stroke="var(--ink-muted)" strokeWidth="1.5" markerEnd="url(#arr)" />
                    <path d="M 415 110 L 495 55" stroke="var(--ink-muted)" strokeWidth="1.4" markerEnd="url(#arr)" />
                    <path d="M 415 135 L 495 135" stroke="var(--ink-muted)" strokeWidth="1.4" markerEnd="url(#arr)" />
                    <path d="M 415 160 L 495 215" stroke="var(--ink-muted)" strokeWidth="1.4" markerEnd="url(#arr)" />
                    <path d="M 675 55 L 755 55" stroke="var(--ink-muted)" strokeWidth="1.4" markerEnd="url(#arr)" />
                    <path d="M 675 135 L 755 135" stroke="var(--ink-muted)" strokeWidth="1.4" markerEnd="url(#arr)" />
                    <path d="M 675 215 L 755 215" stroke="var(--ink-muted)" strokeWidth="1.4" markerEnd="url(#arr)" />

                    {[
                      { id: 'web-spa', x: 14, y: 98, w: 166, h: 74, title: 'Web App (SPA)', sub: 'React 19 · Three.js · DXF' },
                      { id: 'api-hono', x: 252, y: 98, w: 163, h: 74, title: 'Hono API /api/v1', sub: 'Auth · RBAC · Math · Audit' },
                      { id: 'postgres', x: 497, y: 18, w: 178, h: 70, title: 'Postgres / PGlite', sub: 'Tenant ERP & ledgers' },
                      { id: 'laya', x: 497, y: 100, w: 178, h: 70, title: 'Laya AI Engine', sub: 'System 1 triage / rules-v1' },
                      { id: 'pdf-engine', x: 497, y: 182, w: 178, h: 70, title: 'PDF & Storage', sub: 'Chrome A3/A4 · Uploads' },
                      { id: 'connectors', x: 757, y: 18, w: 205, h: 70, title: 'Channel Connectors', sub: 'Drive · Telegram · SMTP' },
                      { id: 'ai-agent', x: 757, y: 100, w: 205, h: 70, title: '@Qiyas Agent & Skills', sub: '12 local skills · Schema guard' },
                      { id: 'pint-ae', x: 757, y: 182, w: 205, h: 70, title: 'Peppol ASP & CAD/BIM', sub: 'PINT-AE · AutoCAD · Revit' },
                    ].map((b) => (
                      <g key={b.id} onClick={() => setSelectedId(b.id)} style={{ cursor: 'pointer' }}>
                        <rect
                          x={b.x}
                          y={b.y}
                          width={b.w}
                          height={b.h}
                          rx="8"
                          fill="var(--bg-surface)"
                          stroke={strokeFor(b.id)}
                          strokeWidth={selectedId === b.id ? 2.5 : 1.4}
                        />
                        <text x={b.x + 12} y={b.y + 28} fontSize="13" fontWeight="600" fill="var(--ink-primary)">{b.title}</text>
                        <text x={b.x + 12} y={b.y + 46} fontSize="11" fill="var(--ink-secondary)">{b.sub}</text>
                        <text x={b.x + 12} y={b.y + 62} fontSize="10" fontWeight="600" fill={strokeFor(b.id)}>
                          {nodeById.get(b.id)?.statusLabel ?? 'Checked'}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              </Card>

              {selected ? (
                <Card compact>
                  <div className="row-between">
                    <div>
                      <div className="inline-group">
                        <h3 className="card-title">{selected.label}</h3>
                        <StatusPill status={selected.status} label={selected.statusLabel} />
                        {selected.latencyMs !== undefined ? <Badge tone="neutral">{selected.latencyMs} ms</Badge> : null}
                      </div>
                      <p className="muted" style={{ margin: '6px 0 4px' }}>{selected.detail}</p>
                      <p className="muted" style={{ margin: 0 }}><strong>Used for:</strong> {selected.usedFor}</p>
                    </div>
                  </div>
                </Card>
              ) : null}

              <div className="arch-grid">
                {data.nodes.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className={`arch-node ${node.id === selectedId ? 'active' : ''}`}
                    onClick={() => setSelectedId(node.id)}
                  >
                    <div className="row-between">
                      <strong>{node.label}</strong>
                      <StatusPill status={node.status} label={node.statusLabel} />
                    </div>
                    <span className="muted">{node.stage}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {tab === 'stack' ? (
            <div className="stack">
              <Card>
                <h2 className="card-title" style={{ marginBottom: 10 }}>What builds Qiyas</h2>
                <div className="table-wrap" role="region" tabIndex={0} aria-label="Build stack table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Layer</th>
                        <th>Technology</th>
                        <th>Version</th>
                        <th>Role in the web-app</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.stack.map((s) => (
                        <tr key={s.layer}>
                          <td style={{ fontWeight: 600 }}>{s.layer}</td>
                          <td>{s.technology}</td>
                          <td className="muted">{s.version}</td>
                          <td className="muted">{s.role}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card>
                <h2 className="card-title" style={{ marginBottom: 10 }}>Runtime requirements & dependencies</h2>
                <div className="table-wrap" role="region" tabIndex={0} aria-label="Requirements table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Requirement</th>
                        <th>Necessity</th>
                        <th>Local dev</th>
                        <th>Production UAE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.requirements.map((r) => (
                        <tr key={r.name}>
                          <td style={{ fontWeight: 600 }}>{r.name}</td>
                          <td><Badge tone={r.level.includes('Required') ? 'accent' : 'neutral'}>{r.level}</Badge></td>
                          <td className="muted">{r.local}</td>
                          <td className="muted">{r.prod}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="split-2">
                <Card compact>
                  <h3 className="card-title">Microfrontends strategy</h3>
                  <p className="muted" style={{ margin: '6px 0 0' }}>{data.architectureNotes.microfrontends}</p>
                </Card>
                <Card compact>
                  <h3 className="card-title">Agentic durability pattern (eve)</h3>
                  <p className="muted" style={{ margin: '6px 0 0' }}>{data.architectureNotes.eveAgentPattern}</p>
                </Card>
              </div>
            </div>
          ) : null}

          {tab === 'tools' ? (
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Third-party CAD, BIM, MCP & open-source dependencies</h2>
                  <p className="card-subtitle">Distinguishes built-in DXF/MIT capabilities from optional desktop CAD/BIM tools and license-restricted references.</p>
                </div>
              </div>
              <div className="table-wrap" role="region" tabIndex={0} aria-label="Third-party tools table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tool / reference</th>
                      <th>Category</th>
                      <th>Integration status</th>
                      <th>Requirement</th>
                      <th>License</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.thirdPartyTools.map((t) => (
                      <tr key={t.name}>
                        <td style={{ fontWeight: 600 }}>{t.name}</td>
                        <td className="muted">{t.kind}</td>
                        <td>
                          <Badge tone={t.integration.includes('built-in') || t.integration.includes('Ported') ? 'success' : t.integration.includes('Not ') ? 'danger' : 'neutral'}>
                            {t.integration}
                          </Badge>
                        </td>
                        <td className="muted">{t.requirement}</td>
                        <td className="muted">{t.license}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === 'subscriptions' ? (
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Production subscriptions & indicative UAE costs</h2>
                  <p className="card-subtitle">Indicative planning bands only — verify current vendor quotes and UAE FTA-accredited ASP rates before contracting.</p>
                </div>
              </div>
              <div className="table-wrap" role="region" tabIndex={0} aria-label="Production subscriptions table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Service / subscription</th>
                      <th>Necessity</th>
                      <th className="num">Indicative range</th>
                      <th>Notes / UAE deadline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.subscriptions.map((s) => (
                      <tr key={s.item}>
                        <td style={{ fontWeight: 600 }}>{s.item}</td>
                        <td>
                          <Badge tone={s.necessity.includes('Mandatory') ? 'warn' : s.necessity.includes('Required') ? 'accent' : s.necessity.includes('free') ? 'success' : 'neutral'}>
                            {s.necessity}
                          </Badge>
                        </td>
                        <td className="num">{s.indicativeMonthlyAed}</td>
                        <td className="muted">{s.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === 'skills' ? (
            <div className="split-2">
              <Card>
                <h2 className="card-title" style={{ marginBottom: 8 }}>Active workspace-local skills (.agents/skills/)</h2>
                <p className="muted" style={{ marginTop: 0 }}>Scoped strictly to this project with higher precedence than global skills.</p>
                <div className="table-wrap" role="region" tabIndex={0} aria-label="Workspace skills table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Skill</th>
                        <th>Category</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.workspaceSkills.map((sk) => (
                        <tr key={sk.name}>
                          <td style={{ fontWeight: 600 }}>{sk.name}</td>
                          <td className="muted">{sk.group}</td>
                          <td><Badge tone="success">{sk.status}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card>
                <h2 className="card-title" style={{ marginBottom: 8 }}>Skipped duplicates (already installed globally)</h2>
                <p className="muted" style={{ marginTop: 0 }}>Not copied into `.agents/skills/` to keep agent context lean and avoid overlapping guidance.</p>
                <div className="chip-row">
                  {data.skippedGlobalDuplicates.map((name) => (
                    <Badge key={name} tone="neutral">{name}</Badge>
                  ))}
                </div>
              </Card>
            </div>
          ) : null}
        </div>
      ) : null}
    </AppShell>
  );
}
