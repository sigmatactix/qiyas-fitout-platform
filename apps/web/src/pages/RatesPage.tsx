import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { TRADE_LABELS, formatAed, formatPercent, type ExecutionMode, type FitOutTrade } from '@qiyas/shared';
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
  Modal,
  Select,
  Textarea,
} from '../components/ui';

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
  defaultMarkupPct?: number;
  specSummary: string;
  laymanDescription: string;
  preferredVendor: string;
}

export function RatesPage() {
  const { can } = useAuth();
  const [rates, setRates] = useState<RateRow[]>([]);
  const [tradeFilter, setTradeFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);

  const [form, setForm] = useState({
    code: '',
    title: '',
    trade: 'partitions_drywall' as FitOutTrade,
    unit: 'sqm',
    defaultWastagePct: '5',
    executionMode: 'in_house' as ExecutionMode,
    materialUnitCostAed: '0',
    laborUnitCostAed: '0',
    subcontractUnitCostAed: '0',
    defaultMarkupPct: '25',
    specSummary: '',
    laymanDescription: '',
    preferredVendor: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (tradeFilter !== 'all') qs.set('trade', tradeFilter);
      if (query.trim()) qs.set('q', query.trim());
      setRates(await apiRequest<RateRow[]>(`/api/v1/rates?${qs.toString()}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load rate library.');
    } finally {
      setLoading(false);
    }
  }, [tradeFilter, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/v1/rates', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        defaultWastagePct: Number(form.defaultWastagePct) || 0,
        materialUnitCostAed: Number(form.materialUnitCostAed) || 0,
        laborUnitCostAed: Number(form.laborUnitCostAed) || 0,
        subcontractUnitCostAed: Number(form.subcontractUnitCostAed) || 0,
        defaultMarkupPct: Number(form.defaultMarkupPct) || 0,
      }),
    });
    setShowModal(false);
    await load();
  };

  const canSeeMargin = can('canViewInternalMargins');

  return (
    <AppShell
      title="Rate library"
      actions={
        can('canManageRates') ? (
          <Button variant="primary" onClick={() => setShowModal(true)}>New rate item</Button>
        ) : null
      }
    >
      <Card>
        <div className="row-between" style={{ marginBottom: 14 }}>
          <Input
            placeholder="Search by code, title, or spec"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ maxWidth: 320 }}
          />
          <Select value={tradeFilter} onChange={(e) => setTradeFilter(e.target.value)} style={{ maxWidth: 260 }}>
            <option value="all">All trade divisions</option>
            {Object.entries(TRADE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </div>

        {loading ? <LoadingState /> : null}
        {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
        {!loading && !error && rates.length === 0 ? (
          <EmptyState title="No matching rate items" description="Adjust your search or add a new master rate item." />
        ) : null}
        {!loading && !error && rates.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code / item</th>
                  <th>Trade</th>
                  <th>Unit</th>
                  <th className="num">Wastage</th>
                  <th>Mode</th>
                  {canSeeMargin ? <th className="num">Mat / Lab / Sub</th> : null}
                  {canSeeMargin ? <th className="num">Markup</th> : null}
                </tr>
              </thead>
              <tbody>
                {rates.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.code} — {r.title}</div>
                      <div className="muted">{r.specSummary}</div>
                    </td>
                    <td><Badge tone="neutral">{TRADE_LABELS[r.trade] ?? r.trade}</Badge></td>
                    <td>{r.unit}</td>
                    <td className="num">{formatPercent(r.defaultWastagePct, 1)}</td>
                    <td>{r.executionMode === 'subcontract' ? 'Subcontract' : 'In-house'}</td>
                    {canSeeMargin ? (
                      <td className="num muted">
                        {formatAed(r.materialUnitCostAed ?? 0, 0)} / {formatAed(r.laborUnitCostAed ?? 0, 0)} / {formatAed(r.subcontractUnitCostAed ?? 0, 0)}
                      </td>
                    ) : null}
                    {canSeeMargin ? <td className="num">{formatPercent(r.defaultMarkupPct ?? 0, 0)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      {showModal ? (
        <Modal title="Add master rate item" onClose={() => setShowModal(false)}>
          <form onSubmit={(e) => void handleCreate(e)} className="form-grid">
            <Field label="Rate code">
              <Input required placeholder="e.g. GLS-02" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </Field>
            <Field label="Trade division">
              <Select value={form.trade} onChange={(e) => setForm({ ...form, trade: e.target.value as FitOutTrade })}>
                {Object.entries(TRADE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Select>
            </Field>
            <Field label="Title" spanFull>
              <Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label="Unit">
              <Select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {['sqm', 'sqft', 'lm', 'nos', 'lot', 'set', 'm3', 'kg'].map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </Select>
            </Field>
            <Field label="Execution mode">
              <Select value={form.executionMode} onChange={(e) => setForm({ ...form, executionMode: e.target.value as ExecutionMode })}>
                <option value="in_house">In-house crew</option>
                <option value="subcontract">Subcontract</option>
              </Select>
            </Field>
            <Field label="Default wastage %">
              <Input type="number" step="0.5" value={form.defaultWastagePct} onChange={(e) => setForm({ ...form, defaultWastagePct: e.target.value })} />
            </Field>
            <Field label="Default markup %">
              <Input type="number" step="1" value={form.defaultMarkupPct} onChange={(e) => setForm({ ...form, defaultMarkupPct: e.target.value })} />
            </Field>
            <Field label="Material cost (AED/unit)">
              <Input type="number" step="1" value={form.materialUnitCostAed} onChange={(e) => setForm({ ...form, materialUnitCostAed: e.target.value })} />
            </Field>
            <Field label="Labor cost (AED/unit)">
              <Input type="number" step="1" value={form.laborUnitCostAed} onChange={(e) => setForm({ ...form, laborUnitCostAed: e.target.value })} />
            </Field>
            <Field label="Subcontract cost (AED/unit)">
              <Input type="number" step="1" value={form.subcontractUnitCostAed} onChange={(e) => setForm({ ...form, subcontractUnitCostAed: e.target.value })} />
            </Field>
            <Field label="Preferred vendor">
              <Input value={form.preferredVendor} onChange={(e) => setForm({ ...form, preferredVendor: e.target.value })} />
            </Field>
            <Field label="Technical spec summary" spanFull>
              <Textarea value={form.specSummary} onChange={(e) => setForm({ ...form, specSummary: e.target.value })} />
            </Field>
            <Field label="Layman description" spanFull>
              <Input value={form.laymanDescription} onChange={(e) => setForm({ ...form, laymanDescription: e.target.value })} />
            </Field>
            <div className="form-span-full inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Save rate item</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
