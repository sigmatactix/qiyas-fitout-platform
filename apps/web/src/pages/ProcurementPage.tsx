import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { formatAed, formatDateDubai } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, ErrorState, Field, Input, LoadingState, Modal, Select } from '../components/ui';

interface VendorRow {
  id: string;
  name: string;
  tradeFocus: string;
  emirate: string;
  trn: string;
  paymentTerms: string;
  relationshipTier: string;
  reliabilityScore: number;
}

interface PoRow {
  id: string;
  poNumber: string;
  vendorName: string;
  inquiryType: string;
  costCode: string;
  status: string;
  subtotalExVatAed: number;
  vatTotalAed: number;
  grandTotalInclVatAed: number;
  createdAt: string;
  grns: Array<{ grnNumber: string; deliveryNoteRef: string; matchStatus: string }>;
}

interface MaterialBrief { id: string; sku: string; name: string; unit: string; unitCostAed?: number; }

export function ProcurementPage() {
  const { can } = useAuth();
  const [vendors, setVendors] = useState<VendorRow[]>([]);
  const [pos, setPos] = useState<PoRow[]>([]);
  const [materials, setMaterials] = useState<MaterialBrief[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPoModal, setShowPoModal] = useState(false);
  const [grnPoId, setGrnPoId] = useState<string | null>(null);
  const [dnRef, setDnRef] = useState('');
  const [supInvRef, setSupInvRef] = useState('');

  const [poForm, setPoForm] = useState({
    vendorId: '', materialId: '', description: '', quantity: '10', unit: 'sheet', unitPriceExVatAed: '120', costCode: 'CC-0800', inquiryType: 'job_in_hand' as 'job_in_hand' | 'tendering',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, inv] = await Promise.all([
        apiRequest<{ vendors: VendorRow[]; purchaseOrders: PoRow[] }>('/api/v1/procurement/overview'),
        apiRequest<{ materials: MaterialBrief[] }>('/api/v1/inventory/materials'),
      ]);
      setVendors(ov.vendors);
      setPos(ov.purchaseOrders);
      setMaterials(inv.materials);
      if (ov.vendors[0]) setPoForm((p) => ({ ...p, vendorId: p.vendorId || ov.vendors[0]!.id }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load procurement.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreatePo = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiRequest<{ po: { poNumber: string }; stockWarnings: string[] }>('/api/v1/procurement/purchase-orders', {
      method: 'POST',
      body: JSON.stringify({
        vendorId: poForm.vendorId,
        inquiryType: poForm.inquiryType,
        costCode: poForm.costCode,
        lines: [{
          materialId: poForm.materialId || null,
          description: poForm.description || 'Raw material supply',
          quantity: Number(poForm.quantity),
          unit: poForm.unit,
          unitPriceExVatAed: Number(poForm.unitPriceExVatAed),
        }],
      }),
    });
    setShowPoModal(false);
    setNotice(`${res.po.poNumber} issued.${res.stockWarnings.length ? ` Warning: ${res.stockWarnings.join(' ')}` : ''}`);
    await load();
  };

  const handleRecordGrn = async (e: FormEvent) => {
    e.preventDefault();
    if (!grnPoId) return;
    const grn = await apiRequest<{ grnNumber: string; matchStatus: string }>(`/api/v1/procurement/purchase-orders/${grnPoId}/grn`, {
      method: 'POST',
      body: JSON.stringify({ deliveryNoteRef: dnRef, supplierInvoiceRef: supInvRef }),
    });
    setGrnPoId(null);
    setDnRef('');
    setSupInvRef('');
    setNotice(`${grn.grnNumber} recorded (${grn.matchStatus.replaceAll('_', ' ')}). Stock updated automatically.`);
    await load();
  };

  return (
    <AppShell
      title="Procurement, PO & GRN"
      actions={can('canManagePOs') ? <Button variant="primary" onClick={() => setShowPoModal(true)}>New PO / LPO</Button> : null}
    >
      {notice ? (
        <div className="alert-banner alert-info">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}

      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error ? (
        <div className="stack">
          <Card>
            <div className="card-header">
              <div>
                <h2 className="card-title">Purchase Orders / LPOs</h2>
                <p className="card-subtitle">Checks internal warehouse stock before issuing external POs; supports 3-way match (PO ↔ GRN ↔ Supplier Bill).</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>PO number</th>
                    <th>Supplier</th>
                    <th>Cost code / type</th>
                    <th className="num">Total incl. VAT</th>
                    <th>Status / GRN</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pos.map((po) => (
                    <tr key={po.id}>
                      <td>
                        <strong>{po.poNumber}</strong>
                        <div className="muted">{formatDateDubai(po.createdAt)}</div>
                      </td>
                      <td>{po.vendorName}</td>
                      <td>
                        <div>{po.costCode}</div>
                        <div className="muted">{po.inquiryType === 'tendering' ? 'Tendering' : 'Job in hand'}</div>
                      </td>
                      <td className="num" style={{ fontWeight: 600 }}>{formatAed(po.grandTotalInclVatAed)}</td>
                      <td>
                        <Badge tone={po.status === 'received' ? 'success' : 'accent'}>{po.status.charAt(0).toLocaleUpperCase('en-AE') + po.status.slice(1).replaceAll('_', ' ')}</Badge>
                        {po.grns.map((g) => (
                          <div key={g.grnNumber} className="muted">{g.grnNumber} ({g.matchStatus.replaceAll('_', ' ')})</div>
                        ))}
                      </td>
                      <td className="num">
                        <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
                          <a href={`/api/v1/procurement/purchase-orders/${po.id}/pdf`} target="_blank" rel="noreferrer">
                            <Button size="sm"><Download size={13} /> PDF</Button>
                          </a>
                          {po.status !== 'received' && (can('canManageInventory') || can('canManagePOs')) ? (
                            <Button size="sm" variant="primary" onClick={() => setGrnPoId(po.id)}>Receive GRN</Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h2 className="card-title" style={{ marginBottom: 10 }}>Pre-qualified vendors</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Trade focus</th>
                    <th>Relationship tier</th>
                    <th>Payment terms</th>
                    <th className="num">Reliability</th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v.id}>
                      <td><strong>{v.name}</strong><div className="muted">TRN: {v.trn || 'Pending'}</div></td>
                      <td>{v.tradeFocus}</td>
                      <td><Badge tone={v.relationshipTier === 'preferred_tender' ? 'success' : 'neutral'}>{v.relationshipTier.charAt(0).toLocaleUpperCase('en-AE') + v.relationshipTier.slice(1).replaceAll('_', ' ')}</Badge></td>
                      <td className="muted">{v.paymentTerms}</td>
                      <td className="num">{v.reliabilityScore}/100</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {showPoModal ? (
        <Modal title="Issue purchase order (LPO)" onClose={() => setShowPoModal(false)}>
          <form onSubmit={(e) => void handleCreatePo(e)} className="form-grid">
            <Field label="Vendor">
              <Select value={poForm.vendorId} onChange={(e) => setPoForm({ ...poForm, vendorId: e.target.value })}>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </Field>
            <Field label="Inquiry type">
              <Select value={poForm.inquiryType} onChange={(e) => setPoForm({ ...poForm, inquiryType: e.target.value as 'job_in_hand' | 'tendering' })}>
                <option value="job_in_hand">Job in hand</option>
                <option value="tendering">Tendering (relationship priority)</option>
              </Select>
            </Field>
            <Field label="Link warehouse SKU (checks stock first)" spanFull>
              <Select value={poForm.materialId} onChange={(e) => {
                const m = materials.find((x) => x.id === e.target.value);
                setPoForm({ ...poForm, materialId: e.target.value, description: m?.name ?? poForm.description, unit: m?.unit ?? poForm.unit, unitPriceExVatAed: String(m?.unitCostAed ?? poForm.unitPriceExVatAed) });
              }}>
                <option value="">Non-stock buyout / subcontract</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.sku} — {m.name}</option>)}
              </Select>
            </Field>
            <Field label="Line description" spanFull>
              <Input required value={poForm.description} onChange={(e) => setPoForm({ ...poForm, description: e.target.value })} />
            </Field>
            <Field label="Cost code"><Input value={poForm.costCode} onChange={(e) => setPoForm({ ...poForm, costCode: e.target.value })} /></Field>
            <Field label="Quantity"><Input type="number" step="0.5" min="0.1" value={poForm.quantity} onChange={(e) => setPoForm({ ...poForm, quantity: e.target.value })} /></Field>
            <Field label="Unit"><Input value={poForm.unit} onChange={(e) => setPoForm({ ...poForm, unit: e.target.value })} /></Field>
            <Field label="Unit price ex. VAT (AED)"><Input type="number" step="1" min="0" value={poForm.unitPriceExVatAed} onChange={(e) => setPoForm({ ...poForm, unitPriceExVatAed: e.target.value })} /></Field>
            <div className="form-span-full inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowPoModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Issue PO (5% VAT)</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {grnPoId ? (
        <Modal title="Record Goods Received Note (GRN)" onClose={() => setGrnPoId(null)}>
          <form onSubmit={(e) => void handleRecordGrn(e)} className="stack">
            <Field label="Delivery note reference">
              <Input required placeholder="e.g. DN-9942" value={dnRef} onChange={(e) => setDnRef(e.target.value)} />
            </Field>
            <Field label="Supplier tax invoice ref (optional for 3-way match)">
              <Input placeholder="e.g. SUP-INV-442" value={supInvRef} onChange={(e) => setSupInvRef(e.target.value)} />
            </Field>
            <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setGrnPoId(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Confirm receipt & update stock</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
