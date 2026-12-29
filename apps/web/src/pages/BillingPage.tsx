import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Printer } from 'lucide-react';
import { formatAed, formatDateDubai, formatPercent } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  SegmentedControl,
  Select,
} from '../components/ui';

interface BillingPayload {
  summary: {
    totalCertifiedExVat: number;
    totalInvoicedInclVat: number;
    totalCollected: number;
    outstandingReceivables: number;
    totalRetentionHeld: number;
    totalCommittedPoExVat: number;
  };
  projects: Array<{ id: string; code: string; title: string; clientName: string }>;
  variations: Array<{ id: string; voNumber: string; projectTitle: string; title: string; amountExVatAed: number; scheduleImpactDays: number; status: string }>;
  ipcs: Array<{ id: string; ipcNumber: string; projectTitle: string; title: string; status: string; progressPct: number; netTaxableCertifiedAed: number; netPayableInclVatAed: number; retentionWithheldAed: number; advanceRecoveryAed: number }>;
  invoices: Array<{ id: string; invoiceNumber: string; projectTitle: string; buyerName: string; taxableAmountExVatAed: number; vatAmountAed: number; totalInclVatAed: number; paidAmountAed: number; balanceDueAed: number; status: string; einvoiceStatus: string; dueDate: string }>;
}

export function BillingPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'ipcs' | 'invoices' | 'vos'>('ipcs');
  const [data, setData] = useState<BillingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showIpc, setShowIpc] = useState(false);
  const [ipcForm, setIpcForm] = useState({ projectId: '', title: 'Interim Payment Certificate', originalContractSumExVatAed: '350000', progressPct: '60', advancePaymentTotalAed: '70000', retentionPct: '5', contraChargesAed: '0' });

  const [showVo, setShowVo] = useState(false);
  const [voForm, setVoForm] = useState({ projectId: '', title: '', amountExVatAed: '10000', scheduleImpactDays: '3' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<BillingPayload>('/api/v1/billing/overview');
      setData(res);
      if (res.projects[0]) {
        setIpcForm((p) => ({ ...p, projectId: p.projectId || res.projects[0]!.id }));
        setVoForm((p) => ({ ...p, projectId: p.projectId || res.projects[0]!.id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load commercial billing.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateIpc = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiRequest<{ ipcNumber: string }>('/api/v1/billing/ipcs', {
      method: 'POST',
      body: JSON.stringify({
        projectId: ipcForm.projectId,
        title: ipcForm.title,
        originalContractSumExVatAed: Number(ipcForm.originalContractSumExVatAed),
        progressPct: Number(ipcForm.progressPct),
        advancePaymentTotalAed: Number(ipcForm.advancePaymentTotalAed),
        retentionPct: Number(ipcForm.retentionPct),
        contraChargesAed: Number(ipcForm.contraChargesAed),
      }),
    });
    setShowIpc(false);
    setNotice(`${res.ipcNumber} certified with cumulative advance recovery, retention, VOs, and 5% VAT.`);
    await load();
  };

  const handleCreateVo = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiRequest<{ voNumber: string }>('/api/v1/billing/variations', {
      method: 'POST',
      body: JSON.stringify({
        projectId: voForm.projectId,
        title: voForm.title,
        amountExVatAed: Number(voForm.amountExVatAed),
        scheduleImpactDays: Number(voForm.scheduleImpactDays),
      }),
    });
    setShowVo(false);
    setVoForm({ ...voForm, title: '' });
    setNotice(`${res.voNumber} logged for client approval.`);
    await load();
  };

  const emitInvoice = async (ipcId: string) => {
    const inv = await apiRequest<{ invoiceNumber: string }>('/api/v1/billing/invoices', {
      method: 'POST',
      body: JSON.stringify({ ipcId, dueDays: 30 }),
    });
    setNotice(`${inv.invoiceNumber} issued with Peppol PINT-AE draft XML ready.`);
    setTab('invoices');
    await load();
  };

  const recordPay = async (invId: string, balance: number) => {
    await apiRequest(`/api/v1/billing/invoices/${invId}/payments`, {
      method: 'POST',
      body: JSON.stringify({ amountAed: balance, reference: 'Bank transfer receipt' }),
    });
    setNotice('Payment receipt recorded.');
    await load();
  };

  return (
    <AppShell
      title="Payment certs & invoices"
      actions={
        <div className="inline-group no-print">
          <Button size="sm" onClick={() => window.print()}><Printer size={14} /> Print A3 summary</Button>
          {can('canManageBilling') || can('canEditQuotePricing') ? (
            <>
              <Button size="sm" onClick={() => setShowVo(true)}>New VO</Button>
              <Button size="sm" variant="primary" onClick={() => setShowIpc(true)}>New IPC</Button>
            </>
          ) : null}
        </div>
      }
    >
      {notice ? (
        <div className="alert-banner alert-success no-print">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}

      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <div className="stack">
          <div className="kpi-grid">
            <Card compact>
              <div className="kpi-label">Certified ex. VAT (IPC)</div>
              <div className="kpi-value">{formatAed(data.summary.totalCertifiedExVat, 0)}</div>
              <div className="kpi-meta">Retention held: {formatAed(data.summary.totalRetentionHeld, 0)}</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Invoiced incl. VAT</div>
              <div className="kpi-value">{formatAed(data.summary.totalInvoicedInclVat, 0)}</div>
              <div className="kpi-meta">Collected: {formatAed(data.summary.totalCollected, 0)}</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Outstanding receivables</div>
              <div className="kpi-value">{formatAed(data.summary.outstandingReceivables, 0)}</div>
              <div className="kpi-meta">Pending client receipts</div>
            </Card>
            <Card compact>
              <div className="kpi-label">Committed POs (ex. VAT)</div>
              <div className="kpi-value">{formatAed(data.summary.totalCommittedPoExVat, 0)}</div>
              <div className="kpi-meta">External supplier exposure</div>
            </Card>
          </div>

          <Card compact className="no-print">
            <SegmentedControl
              value={tab}
              onChange={setTab}
              ariaLabel="Commercial document view"
              options={[
                { value: 'ipcs', label: 'Payment certificates (IPC)' },
                { value: 'invoices', label: 'Tax invoices (PINT-AE)' },
                { value: 'vos', label: 'Variation orders (VO)' },
              ]}
            />
          </Card>

          {tab === 'ipcs' ? (
            <Card>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>IPC</th>
                      <th>Project</th>
                      <th className="num">Progress</th>
                      <th className="num">Adv. recovery</th>
                      <th className="num">Retention</th>
                      <th className="num">Net payable incl. VAT</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.ipcs.map((ipc) => (
                      <tr key={ipc.id}>
                        <td><strong>{ipc.ipcNumber}</strong><div className="muted">{ipc.title}</div></td>
                        <td>{ipc.projectTitle}</td>
                        <td className="num">{formatPercent(ipc.progressPct, 0)}</td>
                        <td className="num">{formatAed(ipc.advanceRecoveryAed, 0)}</td>
                        <td className="num">{formatAed(ipc.retentionWithheldAed, 0)}</td>
                        <td className="num" style={{ fontWeight: 600 }}>{formatAed(ipc.netPayableInclVatAed)}</td>
                        <td><Badge tone={ipc.status === 'invoiced' ? 'success' : 'accent'}>{ipc.status.charAt(0).toLocaleUpperCase('en-AE') + ipc.status.slice(1)}</Badge></td>
                        <td className="num">
                          <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
                            <a href={`/api/v1/billing/ipcs/${ipc.id}/pdf`} target="_blank" rel="noreferrer">
                              <Button size="sm"><Download size={13} /> PDF</Button>
                            </a>
                            {ipc.status === 'certified' && can('canManageBilling') ? (
                              <Button size="sm" variant="primary" onClick={() => void emitInvoice(ipc.id)}>Issue invoice</Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === 'invoices' ? (
            <Card>
              <div className="alert-banner alert-warn" style={{ marginBottom: 12 }}>
                <span>Peppol PINT-AE reminder: Phase 1 (≥ AED 50M) go-live Jan 1, 2027 · Phase 2 SMEs ASP by Mar 31, 2027 / go-live Jul 1, 2027. Download draft XML below for ASP integration.</span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Client</th>
                      <th className="num">Ex. VAT</th>
                      <th className="num">VAT (5%)</th>
                      <th className="num">Balance due</th>
                      <th>Due</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td><strong>{inv.invoiceNumber}</strong><div className="muted">e-Invoice: {inv.einvoiceStatus === 'draft_pint_ae_ready' ? 'PINT-AE draft ready' : inv.einvoiceStatus.replaceAll('_', ' ')}</div></td>
                        <td>{inv.buyerName}</td>
                        <td className="num">{formatAed(inv.taxableAmountExVatAed)}</td>
                        <td className="num">{formatAed(inv.vatAmountAed)}</td>
                        <td className="num" style={{ fontWeight: 600 }}>{formatAed(inv.balanceDueAed)}</td>
                        <td className="muted">{formatDateDubai(inv.dueDate)}</td>
                        <td><Badge tone={inv.status === 'paid' ? 'success' : 'warn'}>{inv.status.charAt(0).toLocaleUpperCase('en-AE') + inv.status.slice(1).replaceAll('_', ' ')}</Badge></td>
                        <td className="num">
                          <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
                            <a href={`/api/v1/billing/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">
                              <Button size="sm"><Download size={13} /> PDF</Button>
                            </a>
                            <a href={`/api/v1/billing/invoices/${inv.id}/pint-ae-xml`} target="_blank" rel="noreferrer">
                              <Button size="sm">PINT-AE XML</Button>
                            </a>
                            {inv.balanceDueAed > 0 && can('canManageBilling') ? (
                              <Button size="sm" variant="primary" onClick={() => void recordPay(inv.id, inv.balanceDueAed)}>Mark paid</Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === 'vos' ? (
            <Card>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>VO</th>
                      <th>Project</th>
                      <th className="num">Amount ex. VAT</th>
                      <th className="num">EOT days</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.variations.map((vo) => (
                      <tr key={vo.id}>
                        <td><strong>{vo.voNumber}</strong><div className="muted">{vo.title}</div></td>
                        <td>{vo.projectTitle}</td>
                        <td className="num">{formatAed(vo.amountExVatAed)}</td>
                        <td className="num">+{vo.scheduleImpactDays}d</td>
                        <td><Badge tone={vo.status === 'approved' ? 'success' : vo.status === 'rejected' ? 'danger' : 'warn'}>{vo.status.charAt(0).toLocaleUpperCase('en-AE') + vo.status.slice(1).replaceAll('_', ' ')}</Badge></td>
                        <td className="num">
                          {vo.status === 'pending_client' && (can('canManageBilling') || can('canApproveMargins')) ? (
                            <Button size="sm" variant="primary" onClick={async () => {
                              await apiRequest(`/api/v1/billing/variations/${vo.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) });
                              await load();
                            }}>Mark approved</Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {showIpc ? (
        <Modal title="Generate Interim Payment Certificate (IPC)" onClose={() => setShowIpc(false)}>
          <form onSubmit={(e) => void handleCreateIpc(e)} className="form-grid">
            <Field label="Project" spanFull>
              <Select value={ipcForm.projectId} onChange={(e) => setIpcForm({ ...ipcForm, projectId: e.target.value })}>
                {data?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.title}</option>)}
              </Select>
            </Field>
            <Field label="Certificate title" spanFull>
              <Input required value={ipcForm.title} onChange={(e) => setIpcForm({ ...ipcForm, title: e.target.value })} />
            </Field>
            <Field label="Original contract sum ex. VAT"><Input type="number" value={ipcForm.originalContractSumExVatAed} onChange={(e) => setIpcForm({ ...ipcForm, originalContractSumExVatAed: e.target.value })} /></Field>
            <Field label="Cumulative progress (%)"><Input type="number" max="100" min="0" value={ipcForm.progressPct} onChange={(e) => setIpcForm({ ...ipcForm, progressPct: e.target.value })} /></Field>
            <Field label="Total advance paid (AED)"><Input type="number" value={ipcForm.advancePaymentTotalAed} onChange={(e) => setIpcForm({ ...ipcForm, advancePaymentTotalAed: e.target.value })} /></Field>
            <Field label="Retention (%)"><Input type="number" value={ipcForm.retentionPct} onChange={(e) => setIpcForm({ ...ipcForm, retentionPct: e.target.value })} /></Field>
            <Field label="Contra-charges (AED)"><Input type="number" value={ipcForm.contraChargesAed} onChange={(e) => setIpcForm({ ...ipcForm, contraChargesAed: e.target.value })} /></Field>
            <div className="form-span-full inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowIpc(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Compute & certify IPC</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {showVo ? (
        <Modal title="Create Variation Order (VO)" onClose={() => setShowVo(false)}>
          <form onSubmit={(e) => void handleCreateVo(e)} className="stack">
            <Field label="Project">
              <Select value={voForm.projectId} onChange={(e) => setVoForm({ ...voForm, projectId: e.target.value })}>
                {data?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.title}</option>)}
              </Select>
            </Field>
            <Field label="Variation title"><Input required value={voForm.title} onChange={(e) => setVoForm({ ...voForm, title: e.target.value })} /></Field>
            <div className="form-grid">
              <Field label="Amount ex. VAT (AED)"><Input type="number" value={voForm.amountExVatAed} onChange={(e) => setVoForm({ ...voForm, amountExVatAed: e.target.value })} /></Field>
              <Field label="Schedule impact (days)"><Input type="number" value={voForm.scheduleImpactDays} onChange={(e) => setVoForm({ ...voForm, scheduleImpactDays: e.target.value })} /></Field>
            </div>
            <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowVo(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Save VO</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
