import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { TRADE_LABELS, formatDateTimeDubai, type FitOutTrade } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth, type LayaStatus } from '../lib/auth';
import { QIYAS_THEMES, useTheme, type ColorMode } from '../lib/theme';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, ErrorState, Field, Input, LoadingState, SegmentedControl, Textarea } from '../components/ui';

interface TenantSettings {
  companyName: string;
  tradeLicenseNo: string;
  trn: string;
  minGrossMarginPct: number;
  defaultOverheadPct: number;
  defaultContingencyPct: number;
  defaultCommissionPct: number;
  defaultValidityDays: number;
  defaultPaymentTerms: string;
  address: string;
  phone: string;
  email: string;
}

const COMPLIANCE_CHECKLIST = [
  { label: 'UAE e-Invoicing (Peppol PINT-AE)', status: 'Phase 2 ready', detail: 'Phase 1 (≥ AED 50M): Jan 1, 2027. Phase 2 (< AED 50M): ASP by Mar 31, 2027; go-live Jul 1, 2027.' },
  { label: 'UAE VAT (5%) & Corporate Tax (9%)', status: 'Active in MVP', detail: 'TRN, line-level taxable/exempt/zero-rated flags, pre-invoice disclaimer.' },
  { label: 'UAE PDPL (Federal Decree-Law No. 45/2021)', status: 'Baseline wired', detail: 'Tenant isolation, signed expiring file URLs, audit trail, soft delete, me-central-1 prod target.' },
  { label: 'e-Signatures (Federal Decree-Law No. 46/2021)', status: 'Evidence trail', detail: 'SHA-256 document hash, signer consent, UTC timestamp, IP HMAC on share acknowledgements.' },
  { label: 'TDRA Cold Outreach (Res. No. 56 & 57/2024)', status: 'Module 1 gated', detail: '9 AM–6 PM GST windows, DNCR scrub, corporate caller ID, centralized opt-out before Module 1 launches.' },
  { label: 'Building Authorities (DM / DCD / Trakhees / DDA / DEWA)', status: 'Flagged in MVP', detail: 'Permit triggers automatically detected on survey items and rolled up to quotes.' },
];

export function SettingsPage() {
  const { can, refresh } = useAuth();
  const { theme, setTheme, colorMode, setColorMode, resolvedMode } = useTheme();
  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [laya, setLaya] = useState<LayaStatus | null>(null);
  const [testText, setTestText] = useState('Supply and install 12mm tempered acoustic glass partition with DCD exit sign relocation');
  const [testResult, setTestResult] = useState<{ trade: string; costCode: string; confidence: number; engine: string; permitTriggers: string[] } | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; action: string; entityType: string; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [t, l] = await Promise.all([
        apiRequest<TenantSettings>('/api/v1/tenant'),
        apiRequest<LayaStatus>('/api/v1/laya/status?refresh=1'),
      ]);
      setSettings(t);
      setLaya(l);
      if (can('canViewAuditLogs')) {
        setAuditLogs(await apiRequest<Array<{ id: string; action: string; entityType: string; createdAt: string }>>('/api/v1/audit-logs'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    await apiRequest('/api/v1/tenant', {
      method: 'PATCH',
      body: JSON.stringify({
        companyName: settings.companyName,
        tradeLicenseNo: settings.tradeLicenseNo,
        trn: settings.trn,
        minGrossMarginPct: Number(settings.minGrossMarginPct),
        defaultOverheadPct: Number(settings.defaultOverheadPct),
        defaultContingencyPct: Number(settings.defaultContingencyPct),
        defaultCommissionPct: Number(settings.defaultCommissionPct),
        defaultValidityDays: Number(settings.defaultValidityDays),
        defaultPaymentTerms: settings.defaultPaymentTerms,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
      }),
    });
    setNotice('Settings saved.');
    await refresh();
  };

  const handleTestLaya = async () => {
    const res = await apiRequest<{ trade: string; costCode: string; confidence: number; engine: string; permitTriggers: string[] }>(
      '/api/v1/laya/test-classify',
      { method: 'POST', body: JSON.stringify({ text: testText }) },
    );
    setTestResult(res);
  };

  return (
    <AppShell title="Settings & Laya">
      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && settings ? (
        <div className="stack">
          {notice ? (
            <div className="alert-banner alert-success">
              <span>{notice}</span>
              <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
            </div>
          ) : null}

          <Card>
            <div className="card-header">
              <div>
                <h2 className="card-title">Appearance & themes</h2>
                <p className="card-subtitle">Pick a studio palette and Auto, Light, or Dark mode. Print and PDF exports always use light ink-safe surfaces.</p>
              </div>
              <SegmentedControl<ColorMode>
                value={colorMode}
                onChange={setColorMode}
                ariaLabel="Appearance mode"
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            </div>
            <div className="theme-grid">
              {QIYAS_THEMES.map((t) => {
                const active = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`theme-card ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setTheme(t.id)}
                  >
                    <div className="row-between">
                      <strong>{t.name}</strong>
                      {active ? <Badge tone="accent">Active ({resolvedMode})</Badge> : null}
                    </div>
                    <div className="theme-swatches" aria-hidden="true">
                      <span className="swatch-dot" style={{ background: t.lightSwatch }} />
                      <span className="swatch-dot" style={{ background: t.darkSwatch }} />
                      <span className="swatch-dot" style={{ background: t.lightCanvas }} />
                    </div>
                    <span className="muted">{t.description}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="split-wide">
            <Card>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Laya decision engine (System 1)</h2>
              {laya ? (
                <div className={`alert-banner ${laya.live ? 'alert-success' : 'alert-info'}`} style={{ marginBottom: 14 }}>
                  <div>
                    <strong>{laya.live ? 'Connected: laya-serve' : 'Rule fallback active'}</strong>
                    <div style={{ fontSize: 12, marginTop: 2 }}>{laya.message}</div>
                  </div>
                  <Button size="sm" onClick={() => void load()}>Recheck</Button>
                </div>
              ) : null}

              <div className="stack">
                <Field label="Test survey note classification">
                  <Textarea value={testText} onChange={(e) => setTestText(e.target.value)} />
                </Field>
                <div>
                  <Button variant="primary" onClick={() => void handleTestLaya()}>Classify note</Button>
                </div>
                {testResult ? (
                  <div style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 12 }}>
                    <div className="inline-group">
                      <Badge tone="accent">{testResult.costCode} {TRADE_LABELS[testResult.trade as FitOutTrade] ?? testResult.trade}</Badge>
                      <Badge tone={testResult.engine === 'laya-serve' ? 'success' : 'neutral'}>
                        {testResult.engine} ({Math.round(testResult.confidence * 100)}%)
                      </Badge>
                    </div>
                    <div className="muted" style={{ marginTop: 6 }}>
                      Permits flagged: {testResult.permitTriggers.join(', ')}
                    </div>
                  </div>
                ) : null}
              </div>
            </Card>

            <Card>
              <h2 className="card-title" style={{ marginBottom: 12 }}>UAE regulatory compliance tracker</h2>
              <div className="stack" style={{ gap: 8 }}>
                {COMPLIANCE_CHECKLIST.map((item) => (
                  <div key={item.label} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                    <div className="row-between">
                      <strong style={{ fontSize: 13 }}>{item.label}</strong>
                      <Badge tone="accent">{item.status}</Badge>
                    </div>
                    <div className="muted" style={{ marginTop: 2 }}>{item.detail}</div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card>
            <h2 className="card-title" style={{ marginBottom: 12 }}>Company & pricing defaults</h2>
            <form onSubmit={(e) => void handleSave(e)} className="form-grid">
              <Field label="Company name">
                <Input disabled={!can('canManageTenant')} value={settings.companyName} onChange={(e) => setSettings({ ...settings, companyName: e.target.value })} />
              </Field>
              <Field label="Trade license number">
                <Input disabled={!can('canManageTenant')} value={settings.tradeLicenseNo} onChange={(e) => setSettings({ ...settings, tradeLicenseNo: e.target.value })} />
              </Field>
              <Field label="UAE TRN (15 digits)">
                <Input disabled={!can('canManageTenant')} value={settings.trn} onChange={(e) => setSettings({ ...settings, trn: e.target.value })} />
              </Field>
              <Field label="Minimum gross margin floor (%)">
                <Input type="number" step="0.5" disabled={!can('canManageTenant')} value={settings.minGrossMarginPct} onChange={(e) => setSettings({ ...settings, minGrossMarginPct: Number(e.target.value) })} />
              </Field>
              <Field label="Default overhead allocation (%)">
                <Input type="number" step="0.5" disabled={!can('canManageTenant')} value={settings.defaultOverheadPct} onChange={(e) => setSettings({ ...settings, defaultOverheadPct: Number(e.target.value) })} />
              </Field>
              <Field label="Default referral commission reserve (%)">
                <Input type="number" step="0.5" disabled={!can('canManageTenant')} value={settings.defaultCommissionPct} onChange={(e) => setSettings({ ...settings, defaultCommissionPct: Number(e.target.value) })} />
              </Field>
              <Field label="Default payment schedule" spanFull>
                <Textarea disabled={!can('canManageTenant')} value={settings.defaultPaymentTerms} onChange={(e) => setSettings({ ...settings, defaultPaymentTerms: e.target.value })} />
              </Field>
              {can('canManageTenant') ? (
                <div className="form-span-full">
                  <Button type="submit" variant="primary">Save company defaults</Button>
                </div>
              ) : null}
            </form>
          </Card>

          {can('canViewAuditLogs') ? (
            <Card>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Security & mutation audit log</h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Entity</th>
                      <th>Timestamp (Dubai)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.slice(0, 20).map((a) => (
                      <tr key={a.id}>
                        <td><code>{a.action}</code></td>
                        <td className="muted">{a.entityType}</td>
                        <td className="muted">{formatDateTimeDubai(a.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}
    </AppShell>
  );
}
