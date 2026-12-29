import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { apiRequest, ApiError } from '../lib/api';
import { Button, Card, Field, Input, Select } from '../components/ui';
import { EMIRATE_LABELS, type Emirate } from '@qiyas/shared';

const DEMO_ACCOUNTS = [
  { label: 'Owner / Partner', email: 'owner@demo.local', pw: 'OwnerPass!2026', note: 'Full margin, approval & settings access' },
  { label: 'Estimator / QS', email: 'estimator@demo.local', pw: 'EstPass!2026', note: 'BOQ pricing, rates & share links' },
  { label: 'Site Engineer', email: 'engineer@demo.local', pw: 'EngPass!2026', note: 'Surveys & photos; costs hidden' },
  { label: 'Accounts / Viewer', email: 'accounts@demo.local', pw: 'AccPass!2026', note: 'Read-only margins & audit logs' },
];

export function LoginPage() {
  const { login, refresh } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'provision'>('login');
  const [email, setEmail] = useState('owner@demo.local');
  const [password, setPassword] = useState('OwnerPass!2026');
  const [companyName, setCompanyName] = useState('');
  const [emirate, setEmirate] = useState<Emirate>('dubai');
  const [trn, setTrn] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [taxStructure, setTaxStructure] = useState<'single_trn' | 'tax_group' | 'multi_entity'>('single_trn');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'login') {
        await login(email, password);
        navigate('/');
      } else {
        await apiRequest('/api/v1/workspaces/provision', {
          method: 'POST',
          body: JSON.stringify({
            companyName,
            emirate,
            trn,
            taxStructure,
            ownerName,
            ownerEmail: email,
            ownerPassword: password,
            seedStarterRates: true,
          }),
        });
        await refresh();
        navigate('/setup');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to continue.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-side">
        <div className="inline-group">
          <span className="brand-square">Q</span>
          <strong style={{ fontSize: 18 }}>Qiyas</strong>
        </div>
        <div>
          <h1>Site surveys to dual-level UAE fit-out proposals</h1>
          <p>
            Capture room checklists and site photos on mobile, classify trades with the self-hosted
            Laya decision engine, calculate net-vs-gross wastage and 5% UAE VAT deterministically,
            and deliver layman and technical BOQ packages from one source of truth.
          </p>
        </div>
        <div style={{ fontSize: 12, color: '#9eb0b8' }}>
          Phase 1 working MVP — anonymized demo tenant. No personal data stored.
        </div>
      </div>

      <div className="auth-panel">
        <Card className="auth-card">
          <h2 className="card-title" style={{ fontSize: 20, marginBottom: 4 }}>
            {mode === 'login' ? 'Sign in' : 'Create company workspace'}
          </h2>
          <p className="card-subtitle" style={{ marginBottom: 14 }}>
            {mode === 'login'
              ? 'Access the fit-out estimation and proposal workspace.'
              : 'Provision an isolated tenant with UAE defaults and starter rate library.'}
          </p>
          <div className="inline-group" style={{ marginBottom: 16 }}>
            <Button size="sm" variant={mode === 'login' ? 'primary' : 'secondary'} onClick={() => setMode('login')}>
              Sign in
            </Button>
            <Button size="sm" variant={mode === 'provision' ? 'primary' : 'secondary'} onClick={() => { setMode('provision'); setEmail(''); setPassword(''); }}>
              New company setup
            </Button>
          </div>

          {error ? (
            <div className="alert-banner alert-danger" role="alert" style={{ marginBottom: 14 }}>
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="stack">
            {mode === 'provision' ? (
              <>
                <Field label="Company name" htmlFor="ws-company">
                  <Input id="ws-company" required placeholder="e.g. Gulf Craft Interiors LLC" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
                </Field>
                <div className="form-grid">
                  <Field label="Primary emirate" htmlFor="ws-emirate">
                    <Select id="ws-emirate" value={emirate} onChange={(e) => setEmirate(e.target.value as Emirate)}>
                      {Object.entries(EMIRATE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </Select>
                  </Field>
                  <Field label="Tax structure" htmlFor="ws-tax">
                    <Select id="ws-tax" value={taxStructure} onChange={(e) => setTaxStructure(e.target.value as 'single_trn' | 'tax_group' | 'multi_entity')}>
                      <option value="single_trn">Single TRN</option>
                      <option value="tax_group">FTA Tax Group</option>
                      <option value="multi_entity">Multi-entity</option>
                    </Select>
                  </Field>
                </div>
                <Field label="UAE TRN (optional)" htmlFor="ws-trn">
                  <Input id="ws-trn" value={trn} onChange={(e) => setTrn(e.target.value)} />
                </Field>
                <Field label="Owner full name" htmlFor="ws-owner">
                  <Input id="ws-owner" required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                </Field>
              </>
            ) : null}
            <Field label="Work email" htmlFor="login-email">
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Password" htmlFor="login-password">
              <Input
                id="login-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'provision' ? 8 : 6}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" disabled={submitting} style={{ marginTop: 4 }}>
              {submitting
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create workspace & start setup'}
            </Button>
          </form>

          <div style={{ marginTop: 22, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
            <div className="field-label" style={{ marginBottom: 8 }}>
              Demo role accounts (development only)
            </div>
            <div className="stack" style={{ gap: 6 }}>
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pw);
                  }}
                  style={{
                    textAlign: 'left',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 10px',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{acc.label}</div>
                  <div className="muted">{acc.note}</div>
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
