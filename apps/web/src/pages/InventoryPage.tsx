import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  QUALITY_GRADE_LABELS,
  TEXTURE_PATTERN_LABELS,
  formatAed,
  formatDateTimeDubai,
  formatNumber,
  type QualityGrade,
  type SheetCutResult,
  type TexturePattern,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, ErrorState, Field, Input, LoadingState, Modal, Select } from '../components/ui';

interface MaterialRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  collectionCode: string;
  qualityGrade: string;
  finishType: string;
  texturePattern: string;
  warrantyYears: number;
  acousticRating: string;
  leadTimeDays: number;
  fireRating: string;
  originCountry: string;
  thicknessSpec: string;
  dimensionsMm: string;
  unit: string;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  reorderThreshold: number;
  lowStock: boolean;
  isOffcut: boolean;
  branchId: string | null;
  branchName: string;
  unitCostAed?: number;
  swatchHex: string;
}

interface BranchRow { id: string; name: string; kind: string; }
interface TransferRow { id: string; transferNumber: string; quantity: number; requiresInterCompanyInvoice: boolean; notes: string; createdAt: string; }

export function InventoryPage() {
  const { can } = useAuth();
  const [materials, setMaterials] = useState<MaterialRow[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showTransfer, setShowTransfer] = useState(false);

  const [nestInput, setNestInput] = useState({ sheetWidthMm: '3210', sheetHeightMm: '2250', pieceWidthMm: '1100', pieceHeightMm: '2200', pieceCount: '6', kerfMm: '4' });
  const [nestResult, setNestResult] = useState<SheetCutResult | null>(null);

  const [trForm, setTrForm] = useState({ materialId: '', fromBranchId: '', toBranchId: '', quantity: '1', notes: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ materials: MaterialRow[]; branches: BranchRow[]; transfers: TransferRow[] }>('/api/v1/inventory/materials');
      setMaterials(res.materials);
      setBranches(res.branches);
      setTransfers(res.transfers);
      if (res.materials[0] && res.branches.length >= 2) {
        setTrForm((prev) => ({
          ...prev,
          materialId: prev.materialId || res.materials[0]!.id,
          fromBranchId: prev.fromBranchId || res.branches[0]!.id,
          toBranchId: prev.toBranchId || res.branches[1]!.id,
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load warehouse stock.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleNest = async (e: FormEvent) => {
    e.preventDefault();
    const res = await apiRequest<SheetCutResult>('/api/v1/inventory/nesting-calc', {
      method: 'POST',
      body: JSON.stringify({
        sheetWidthMm: Number(nestInput.sheetWidthMm),
        sheetHeightMm: Number(nestInput.sheetHeightMm),
        pieceWidthMm: Number(nestInput.pieceWidthMm),
        pieceHeightMm: Number(nestInput.pieceHeightMm),
        pieceCount: Number(nestInput.pieceCount),
        kerfMm: Number(nestInput.kerfMm),
      }),
    });
    setNestResult(res);
  };

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest<{ transferNumber: string; requiresInterCompanyInvoice: boolean }>('/api/v1/inventory/transfers', {
        method: 'POST',
        body: JSON.stringify({ ...trForm, quantity: Number(trForm.quantity) }),
      });
      setShowTransfer(false);
      setNotice(
        `${created.transferNumber} logged.${created.requiresInterCompanyInvoice ? ' Inter-company tax invoice required (different TRNs).' : ' Internal IBT (shared TRN).'}`,
      );
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Transfer failed.');
    }
  };

  const logBreakage = async (matId: string, sku: string) => {
    await apiRequest(`/api/v1/inventory/materials/${matId}/movements`, {
      method: 'POST',
      body: JSON.stringify({ movementType: 'breakage_wastage', quantity: 1, reason: 'Handling / loading breakage logged' }),
    });
    setNotice(`Logged 1 unit breakage against ${sku}.`);
    await load();
  };

  return (
    <AppShell
      title="Raw materials & warehouse"
      actions={
        can('canManageInventory') && branches.length >= 2 ? (
          <Button variant="primary" onClick={() => setShowTransfer(true)}>Inter-branch transfer (IBT)</Button>
        ) : null
      }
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
                <h2 className="card-title">Live raw-material & offcut ledger</h2>
                <p className="card-subtitle">Check internal warehouse stock and reusable offcuts before raising external supplier POs.</p>
              </div>
              <Badge tone="warn">{materials.filter((m) => m.lowStock).length} low-stock SKU(s)</Badge>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU / brand & material</th>
                    <th>Quality & texture</th>
                    <th>Branch</th>
                    <th>Size / spec</th>
                    <th className="num">On hand</th>
                    <th className="num">Reserved</th>
                    <th className="num">Available</th>
                    {can('canViewInternalMargins') || can('canManagePOs') ? <th className="num">Unit cost</th> : null}
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {materials.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <div className="inline-group">
                          <span className="swatch-dot" style={{ background: m.swatchHex, width: 16, height: 16 }} />
                          <strong>{m.sku}</strong>
                          {m.isOffcut ? <Badge tone="accent">Offcut</Badge> : null}
                        </div>
                        <div className="muted">{m.brand ? `${m.brand} ${m.collectionCode} — ` : ''}{m.name}</div>
                      </td>
                      <td className="muted">
                        <div>
                          <Badge tone={m.qualityGrade === 'premium' || m.qualityGrade === 'luxury' ? 'accent' : 'neutral'}>
                            {QUALITY_GRADE_LABELS[m.qualityGrade as QualityGrade] ?? m.qualityGrade}
                          </Badge>
                        </div>
                        <div>{m.finishType} · {TEXTURE_PATTERN_LABELS[m.texturePattern as TexturePattern] ?? m.texturePattern}</div>
                        <div>{m.warrantyYears} yr warranty · {m.originCountry || 'UAE'}</div>
                      </td>
                      <td className="muted">{m.branchName}</td>
                      <td className="muted">
                        <div>{m.dimensionsMm} · {m.thicknessSpec}</div>
                        <div>{m.fireRating || 'Standard'} · {m.acousticRating || '—'} · Lead {m.leadTimeDays}d</div>
                      </td>
                      <td className="num">{formatNumber(m.onHandQty, 1)} {m.unit}</td>
                      <td className="num">{formatNumber(m.reservedQty, 1)}</td>
                      <td className="num" style={{ fontWeight: 600 }}>{formatNumber(m.availableQty, 1)}</td>
                      {can('canViewInternalMargins') || can('canManagePOs') ? (
                        <td className="num">{m.unitCostAed !== undefined ? formatAed(m.unitCostAed, 0) : '—'}</td>
                      ) : null}
                      <td>
                        <Badge tone={m.lowStock ? 'warn' : 'success'}>
                          {m.lowStock ? 'Reorder PO' : 'OK'}
                        </Badge>
                      </td>
                      <td className="num">
                        {can('canManageInventory') ? (
                          <Button size="sm" variant="ghost" onClick={() => void logBreakage(m.id, m.sku)}>
                            Log breakage (-1)
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="split-2">
            <Card>
              <h2 className="card-title" style={{ marginBottom: 10 }}>Sheet / glass cut-list nesting calculator</h2>
              <form onSubmit={(e) => void handleNest(e)} className="form-grid-3">
                <Field label="Sheet W (mm)"><Input type="number" value={nestInput.sheetWidthMm} onChange={(e) => setNestInput({ ...nestInput, sheetWidthMm: e.target.value })} /></Field>
                <Field label="Sheet H (mm)"><Input type="number" value={nestInput.sheetHeightMm} onChange={(e) => setNestInput({ ...nestInput, sheetHeightMm: e.target.value })} /></Field>
                <Field label="Kerf (mm)"><Input type="number" value={nestInput.kerfMm} onChange={(e) => setNestInput({ ...nestInput, kerfMm: e.target.value })} /></Field>
                <Field label="Piece W (mm)"><Input type="number" value={nestInput.pieceWidthMm} onChange={(e) => setNestInput({ ...nestInput, pieceWidthMm: e.target.value })} /></Field>
                <Field label="Piece H (mm)"><Input type="number" value={nestInput.pieceHeightMm} onChange={(e) => setNestInput({ ...nestInput, pieceHeightMm: e.target.value })} /></Field>
                <Field label="Quantity"><Input type="number" value={nestInput.pieceCount} onChange={(e) => setNestInput({ ...nestInput, pieceCount: e.target.value })} /></Field>
                <div className="form-span-full"><Button type="submit" variant="primary">Calculate yield & wastage</Button></div>
              </form>
              {nestResult ? (
                <div style={{ marginTop: 12, padding: 12, background: 'var(--bg-canvas)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
                  <div className="row-between">
                    <strong>{nestResult.sheetsRequired} sheets required</strong>
                    <Badge tone={nestResult.wastagePct > 25 ? 'warn' : 'success'}>
                      Yield {nestResult.utilizationPct}% · Waste {nestResult.wastagePct}%
                    </Badge>
                  </div>
                  <div className="muted" style={{ marginTop: 4 }}>
                    {nestResult.piecesPerSheet} pcs/sheet ({nestResult.orientation}) · Net piece area {nestResult.totalPieceAreaSqm} sqm vs. sheet area {nestResult.totalSheetAreaSqm} sqm
                  </div>
                </div>
              ) : null}
            </Card>

            <Card>
              <h2 className="card-title" style={{ marginBottom: 10 }}>Recent inter-branch transfers</h2>
              {transfers.length === 0 ? (
                <div className="muted">No inter-branch transfers logged yet.</div>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {transfers.map((t) => (
                    <div key={t.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 10 }}>
                      <div className="row-between">
                        <strong>{t.transferNumber}</strong>
                        <Badge tone={t.requiresInterCompanyInvoice ? 'warn' : 'neutral'}>
                          {t.requiresInterCompanyInvoice ? 'Inter-company invoice' : 'IBT'}
                        </Badge>
                      </div>
                      <div className="muted">{t.quantity} units · {formatDateTimeDubai(t.createdAt)}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : null}

      {showTransfer ? (
        <Modal title="Inter-branch transfer (IBT)" onClose={() => setShowTransfer(false)}>
          <form onSubmit={(e) => void handleTransfer(e)} className="stack">
            <Field label="Raw material SKU">
              <Select value={trForm.materialId} onChange={(e) => setTrForm({ ...trForm, materialId: e.target.value })}>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.sku} — {m.name}</option>)}
              </Select>
            </Field>
            <div className="form-grid">
              <Field label="From branch">
                <Select value={trForm.fromBranchId} onChange={(e) => setTrForm({ ...trForm, fromBranchId: e.target.value })}>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="To branch">
                <Select value={trForm.toBranchId} onChange={(e) => setTrForm({ ...trForm, toBranchId: e.target.value })}>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Quantity">
              <Input type="number" step="0.5" min="0.1" value={trForm.quantity} onChange={(e) => setTrForm({ ...trForm, quantity: e.target.value })} />
            </Field>
            <Field label="Transfer note">
              <Input value={trForm.notes} onChange={(e) => setTrForm({ ...trForm, notes: e.target.value })} />
            </Field>
            <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowTransfer(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Create transfer note</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
