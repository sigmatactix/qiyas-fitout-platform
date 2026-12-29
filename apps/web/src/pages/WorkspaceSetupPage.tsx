import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { EMIRATE_LABELS, type Emirate } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, ErrorState, Field, Input, LoadingState, Modal, Select } from '../components/ui';

interface OnboardingData {
  tenant: {
    id: string;
    companyName: string;
    taxStructure: string;
    onboardingState: { completedSteps: string[]; walkthroughCompleted: boolean };
  };
  walkthroughCompleted: boolean;
  counts: { branches: number; users: number; rates: number; connectors: number; projects: number };
}

interface BranchRow {
  id: string;
  name: string;
  kind: string;
  emirate: string;
  address: string;
  trn: string;
  defaultMarkupModifierPct: number;
}

const KIND_LABELS: Record<string, string> = {
  hq: 'Head office (HQ)',
  sales_office: 'Regional sales office',
  design_studio: 'Design & technical studio',
  warehouse: 'Central raw-material warehouse',
  fabrication_plant: 'Fabrication / joinery plant',
  site_office: 'Active site office',
};

export function WorkspaceSetupPage({ onLaunchWalkthrough }: { onLaunchWalkthrough: () => void }) {
  const { can } = useAuth();
  const [data, setData] = useState<OnboardingData | null>(null);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddBranch, setShowAddBranch] = useState(false);

  const [branchForm, setBranchForm] = useState({
    name: '',
    kind: 'sales_office',
    emirate: 'abu_dhabi' as Emirate,
    address: '',
    trn: '',
    defaultMarkupModifierPct: '0',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ob, br] = await Promise.all([
        apiRequest<OnboardingData>('/api/v1/onboarding'),
        apiRequest<BranchRow[]>('/api/v1/branches'),
      ]);
      setData(ob);
      setBranches(br);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace setup.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddBranch = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/v1/branches', {
      method: 'POST',
      body: JSON.stringify({
        ...branchForm,
        defaultMarkupModifierPct: Number(branchForm.defaultMarkupModifierPct) || 0,
      }),
    });
    setShowAddBranch(false);
    setBranchForm({ name: '', kind: 'sales_office', emirate: 'abu_dhabi', address: '', trn: '', defaultMarkupModifierPct: '0' });
    await load();
  };

  const steps = data
    ? [
        { key: 'company', label: '1. Company identity, TRN & tax structure', done: true, to: '/settings', action: 'Review company' },
        { key: 'branches', label: '2. Offices, warehouses & fabrication plants', done: data.counts.branches >= 1, to: '/setup', action: `${data.counts.branches} configured` },
        { key: 'team', label: '3. Employee roles & access scopes', done: data.counts.users >= 2, to: '/team', action: 'Manage team' },
        { key: 'rates', label: '4. Master rate library & margin floor', done: data.counts.rates >= 5, to: '/rates', action: 'Open rates' },
        { key: 'connectors', label: '5. Google Drive & channel connectors', done: data.counts.connectors >= 1, to: '/connectors', action: 'Configure connectors' },
        { key: 'project', label: '6. First project survey & guided walkthrough', done: data.counts.projects >= 1, to: '/projects', action: 'Open projects' },
      ]
    : [];

  return (
    <AppShell
      title="Workspace setup"
      actions={
        <Button variant="primary" onClick={onLaunchWalkthrough}>
          Start interactive walkthrough
        </Button>
      }
    >
      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <div className="stack">
          <Card>
            <div className="card-header">
              <div>
                <h2 className="card-title">{data.tenant.companyName} — onboarding checklist</h2>
                <p className="card-subtitle">
                  Tax setup: {data.tenant.taxStructure.replace('_', ' ')} · Isolated multi-tenant workspace
                </p>
              </div>
              <Badge tone="accent">
                {steps.filter((s) => s.done).length}/{steps.length} complete
              </Badge>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              {steps.map((s) => (
                <div key={s.key} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 12 }}>
                  <div className="inline-group">
                    <Badge tone={s.done ? 'success' : 'neutral'}>{s.done ? 'Done' : 'Pending'}</Badge>
                    <span style={{ fontWeight: 500, fontSize: 14 }}>{s.label}</span>
                  </div>
                  <Link to={s.to}><Button size="sm">{s.action}</Button></Link>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div className="card-header">
              <div>
                <h2 className="card-title">Offices, raw-material warehouses & plants</h2>
                <p className="card-subtitle">Each branch carries its emirate, optional separate TRN, and default regional markup modifier.</p>
              </div>
              {can('canManageBranches') ? (
                <Button variant="primary" size="sm" onClick={() => setShowAddBranch(true)}>Add location</Button>
              ) : null}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Location name</th>
                    <th>Type</th>
                    <th>Emirate</th>
                    <th>TRN</th>
                    <th className="num">Markup modifier</th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{b.name}</div>
                        <div className="muted">{b.address || '—'}</div>
                      </td>
                      <td><Badge tone="neutral">{KIND_LABELS[b.kind] ?? b.kind}</Badge></td>
                      <td>{EMIRATE_LABELS[b.emirate as Emirate] ?? b.emirate}</td>
                      <td className="muted">{b.trn || 'Shared HQ TRN'}</td>
                      <td className="num">{b.defaultMarkupModifierPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {showAddBranch ? (
        <Modal title="Add office, warehouse, or plant" onClose={() => setShowAddBranch(false)}>
          <form onSubmit={(e) => void handleAddBranch(e)} className="form-grid">
            <Field label="Location name" spanFull>
              <Input required placeholder="e.g. Abu Dhabi Sales Office" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} />
            </Field>
            <Field label="Type">
              <Select value={branchForm.kind} onChange={(e) => setBranchForm({ ...branchForm, kind: e.target.value })}>
                {Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Emirate">
              <Select value={branchForm.emirate} onChange={(e) => setBranchForm({ ...branchForm, emirate: e.target.value as Emirate })}>
                {Object.entries(EMIRATE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Address" spanFull>
              <Input value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} />
            </Field>
            <Field label="Separate TRN (optional)">
              <Input placeholder="Leave blank if shared HQ TRN" value={branchForm.trn} onChange={(e) => setBranchForm({ ...branchForm, trn: e.target.value })} />
            </Field>
            <Field label="Regional markup modifier (%)">
              <Input type="number" step="0.5" value={branchForm.defaultMarkupModifierPct} onChange={(e) => setBranchForm({ ...branchForm, defaultMarkupModifierPct: e.target.value })} />
            </Field>
            <div className="form-span-full inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowAddBranch(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Save location</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
