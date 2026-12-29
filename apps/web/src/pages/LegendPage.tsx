import { useMemo, useState } from 'react';
import {
  BID_SCORE_RULES,
  DEFAULT_WASTAGE_PCT_BY_TRADE,
  PERMIT_TRIGGER_LABELS,
  QUALITY_GRADE_LABELS,
  TRADE_COST_CODES,
  TRADE_LABELS,
  UAE_BENCHMARK_SUMMARY,
  computeBidScoreBreakdown,
  type FitOutTrade,
} from '@qiyas/shared';
import { AppShell } from '../components/AppShell';
import { Badge, Card, Field, Input, SegmentedControl } from '../components/ui';

type LegendTab = 'scoring' | 'glossary' | 'trades' | 'authorities' | 'formulas';

export function LegendPage() {
  const [tab, setTab] = useState<LegendTab>('scoring');

  // Interactive bid score simulator (uses exact shared formula!)
  const [simArea, setSimArea] = useState('250');
  const [simEmail, setSimEmail] = useState(true);
  const [simPhone, setSimPhone] = useState(true);
  const [simRef, setSimRef] = useState('Design partner');
  const [simMall, setSimMall] = useState(false);

  const simResult = useMemo(
    () =>
      computeBidScoreBreakdown({
        areaSqm: Number(simArea) || 0,
        hasEmail: simEmail,
        hasPhone: simPhone,
        isMallUnit: simMall,
        referralSource: simRef,
      }),
    [simArea, simEmail, simPhone, simMall, simRef],
  );

  return (
    <AppShell title="Legend & glossary">
      <div className="stack">
        <Card compact>
          <SegmentedControl<LegendTab>
            value={tab}
            onChange={setTab}
            ariaLabel="Legend section"
            options={[
              { value: 'scoring', label: 'Bid scoring rules' },
              { value: 'glossary', label: 'Statuses & read-receipts' },
              { value: 'trades', label: 'Cost codes & wastage' },
              { value: 'authorities', label: 'UAE permits & authorities' },
              { value: 'formulas', label: 'Formulas & AI grades' },
            ]}
          />
        </Card>

        {tab === 'scoring' ? (
          <div className="split-wide">
            <Card>
              <h2 className="card-title" style={{ marginBottom: 6 }}>How bid scoring points are assigned</h2>
              <p className="card-subtitle" style={{ marginBottom: 12 }}>
                Live formula from <code>@qiyas/shared</code> (<code>computeBidScoreBreakdown</code>). Every project score is clamped between <strong>10 and 98</strong>.
              </p>
              <div className="table-wrap" role="region" tabIndex={0} aria-label="Bid score point rules">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Criterion</th>
                      <th>Condition</th>
                      <th className="num">Points</th>
                      <th>Why it matters</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BID_SCORE_RULES.map((r) => (
                      <tr key={r.code}>
                        <td style={{ fontWeight: 600 }}>{r.label}</td>
                        <td>{r.condition}</td>
                        <td className="num" style={{ fontWeight: 600, color: r.points < 0 ? 'var(--danger)' : 'var(--success)' }}>
                          {r.points > 0 ? `+${r.points}` : r.points}
                        </td>
                        <td className="muted">{r.rationale}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="chip-row" style={{ marginTop: 14 }}>
                <Badge tone="success">80–98: High priority — pursue</Badge>
                <Badge tone="accent">60–79: Qualified — standard bid</Badge>
                <Badge tone="warn">10–59: Needs discovery — verify scope</Badge>
              </div>
            </Card>

            <Card>
              <h2 className="card-title" style={{ marginBottom: 10 }}>Try the bid score calculator</h2>
              <div className="stack">
                <Field label="Floor area (sqm)" htmlFor="ls-area">
                  <Input id="ls-area" type="number" min="0" value={simArea} onChange={(e) => setSimArea(e.target.value)} />
                </Field>
                <Field label="Referral source (leave blank if direct)" htmlFor="ls-ref">
                  <Input id="ls-ref" value={simRef} onChange={(e) => setSimRef(e.target.value)} />
                </Field>
                <label className="checkbox-row"><input type="checkbox" checked={simEmail} onChange={(e) => setSimEmail(e.target.checked)} /> Client email provided (+8)</label>
                <label className="checkbox-row"><input type="checkbox" checked={simPhone} onChange={(e) => setSimPhone(e.target.checked)} /> Client phone provided (+6)</label>
                <label className="checkbox-row"><input type="checkbox" checked={simMall} onChange={(e) => setSimMall(e.target.checked)} /> Mall unit restriction (−5)</label>

                <div style={{ padding: 14, borderRadius: 'var(--radius-md)', background: 'var(--bg-canvas)', border: '1px solid var(--border)' }}>
                  <div className="row-between">
                    <span className="kpi-value" style={{ marginTop: 0 }}>{simResult.score}/100</span>
                    <Badge tone={simResult.band === 'high_priority' ? 'success' : simResult.band === 'qualified' ? 'accent' : 'warn'}>
                      {simResult.bandLabel}
                    </Badge>
                  </div>
                  <div className="muted" style={{ marginTop: 8 }}>
                    {simResult.factors.map((f) => `${f.label}: ${f.points > 0 ? '+' : ''}${f.points}`).join(' · ')}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        ) : null}

        {tab === 'glossary' ? (
          <Card>
            <h2 className="card-title" style={{ marginBottom: 12 }}>System statuses, accountability &amp; nomenclature</h2>
            <div className="table-wrap" role="region" tabIndex={0} aria-label="Glossary table">
              <table className="data-table">
                <thead>
                  <tr><th>Term / badge</th><th>Module</th><th>Exact meaning in Qiyas</th></tr>
                </thead>
                <tbody>
                  {[
                    ['Not opened yet', 'Approvals', 'Pending task has been assigned, but the accountable reviewer has not opened the quote workbench or clicked mark-opened.'],
                    ['Opened (Dubai time)', 'Approvals', 'Automatic read-receipt recorded the exact moment the assigned reviewer opened the quote or approval task.'],
                    ['SLA overdue', 'Approvals', 'Current time passed approvalDueAt (default 24h after assignment) without an approved/declined decision.'],
                    ['Reminder / Nudge', 'Approvals', 'Owner-triggered timed follow-up that increments reminderCount, logs an audit event, and posts directly into the project’s dedicated chat channel.'],
                    ['Job owner (accountable)', 'Projects', 'Single named team member responsible for survey accuracy, scope updates, and client follow-through on that job.'],
                    ['Three-way match', 'Procurement', 'Purchase Order (PO) ↔ Goods Received Note (GRN) ↔ Supplier Tax Invoice matched prior to payment release.'],
                    ['IBT (Inter-branch transfer)', 'Inventory', 'Stock move between offices/warehouses/plants. Flags inter-company tax invoice requirement if branch TRNs differ.'],
                    ['Offcut remnant', 'Inventory', 'Reusable leftover glass/sheet cut piece tracked separately so production consumes remnants before ordering new jumbo sheets.'],
                    ['PINT-AE draft ready', 'Billing', 'UBL 2.1 XML invoice follows Peppol PINT-AE format locally. Must pass through an FTA-accredited ASP for statutory UAE filing.'],
                    ['PRELIMINARY — FOR PROPOSAL', 'Drawings', 'Deterministic survey-derived drawing for client alignment only. Not a stamped IFC or municipal authority drawing.'],
                  ].map(([term, mod, meaning]) => (
                    <tr key={term}>
                      <td style={{ fontWeight: 600 }}>{term}</td>
                      <td><Badge tone="neutral">{mod}</Badge></td>
                      <td className="muted">{meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        {tab === 'trades' ? (
          <Card>
            <h2 className="card-title" style={{ marginBottom: 12 }}>UAE fit-out cost codes &amp; default wastage benchmarks</h2>
            <div className="table-wrap" role="region" tabIndex={0} aria-label="Trade cost codes table">
              <table className="data-table">
                <thead>
                  <tr><th>Cost code</th><th>Trade division</th><th className="num">Default wastage %</th></tr>
                </thead>
                <tbody>
                  {(Object.keys(TRADE_LABELS) as FitOutTrade[]).map((t) => (
                    <tr key={t}>
                      <td><strong>{TRADE_COST_CODES[t]}</strong></td>
                      <td>{TRADE_LABELS[t]}</td>
                      <td className="num">{DEFAULT_WASTAGE_PCT_BY_TRADE[t]}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        {tab === 'authorities' ? (
          <Card>
            <h2 className="card-title" style={{ marginBottom: 12 }}>UAE permit triggers &amp; authority lead times</h2>
            <div className="table-wrap" role="region" tabIndex={0} aria-label="Permit triggers table">
              <table className="data-table">
                <thead><tr><th>Trigger key</th><th>Authority / approval requirement</th></tr></thead>
                <tbody>
                  {Object.entries(PERMIT_TRIGGER_LABELS).map(([k, v]) => (
                    <tr key={k}>
                      <td><strong>{k}</strong></td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : null}

        {tab === 'formulas' ? (
          <div className="split-2">
            <Card>
              <h2 className="card-title" style={{ marginBottom: 10 }}>Financial &amp; billing formulas</h2>
              <div className="stack" style={{ fontSize: 13 }}>
                <div><strong>Gross margin %:</strong> <code>(Sell price ex. VAT − Direct cost) ÷ Sell price ex. VAT × 100</code> (UAE healthy band: {UAE_BENCHMARK_SUMMARY.grossMarginHealthyPct.min}%–{UAE_BENCHMARK_SUMMARY.grossMarginHealthyPct.max}%).</div>
                <div><strong>Markup %:</strong> <code>(Sell price ex. VAT − Direct cost) ÷ Direct cost × 100</code> (higher than margin % on the same job).</div>
                <div><strong>Gross qty (with wastage):</strong> <code>Net measured qty × (1 + Wastage% / 100)</code>.</div>
                <div><strong>Cumulative IPC:</strong> <code>(Original contract + Approved VOs) × Progress% − Previously certified − Pro-rata advance recovery − Retention ({UAE_BENCHMARK_SUMMARY.typicalRetentionPct}%) − Contra-charges + {UAE_BENCHMARK_SUMMARY.standardVatPct}% UAE VAT</code>.</div>
                <div><strong>Corporate tax:</strong> {UAE_BENCHMARK_SUMMARY.corporateTaxPct}% on taxable profit above AED {UAE_BENCHMARK_SUMMARY.corporateTaxThresholdAed.toLocaleString('en-AE')}.</div>
                <div><strong>DXF R12 export:</strong> Pure ASCII (<code>AC1009</code>), millimeters (<code>$INSUNITS = 4</code>), readable by AutoCAD, Revit, Rhino, SketchUp, FreeCAD, and Blender.</div>
              </div>
            </Card>
            <Card>
              <h2 className="card-title" style={{ marginBottom: 10 }}>AI engine &amp; material quality grades</h2>
              <div className="stack" style={{ fontSize: 13 }}>
                <div><strong>Laya (System 1):</strong> Self-hosted Apache 2.0 fast classifier (~15–33 ms, $0/token). Falls back transparently to <code>rules-v1</code> when Docker is stopped.</div>
                <div><strong>Confidence abstention:</strong> Any decision below <code>0.62</code> (62%) is flagged <em>Needs review</em> so estimators verify before quoting.</div>
                <div><strong>No AI arithmetic:</strong> AI agents classify scope and explain status; deterministic TypeScript computes all totals, VAT, IPCs, cut lists, and dimensions.</div>
                <div className="chip-row" style={{ marginTop: 6 }}>
                  {Object.entries(QUALITY_GRADE_LABELS).map(([k, v]) => (
                    <Badge key={k} tone={k === 'premium' || k === 'luxury' ? 'accent' : 'neutral'}>{v}</Badge>
                  ))}
                </div>
              </div>
            </Card>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
