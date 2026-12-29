import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { Camera, CloudOff, Copy, ImagePlus, Pencil, Plus, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import {
  EMIRATE_LABELS,
  JURISDICTION_LABELS,
  PERMIT_TRIGGER_LABELS,
  TRADE_LABELS,
  formatDateTimeDubai,
  formatNumber,
  type AuthorityJurisdiction,
  type BidScoreBreakdown,
  type Emirate,
  type FitOutTrade,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  enqueueSurveyItem,
  listQueuedSurveyItems,
  removeQueuedSurveyItem,
  type QueuedSurveyItem,
} from '../lib/offline-queue';
import { AppShell } from '../components/AppShell';
import { ProjectFormModal } from '../components/ProjectFormModal';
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
  StatusBadge,
  Textarea,
} from '../components/ui';

interface ProjectDetail {
  project: {
    id: string;
    code: string;
    title: string;
    clientName: string;
    clientContactName?: string;
    clientEmail?: string;
    clientPhone?: string;
    locationAddress?: string;
    emirate: string;
    jurisdiction: string;
    assetClass: string;
    finishTier: string;
    baseBuild?: string;
    areaValue?: number;
    areaUnit?: string;
    areaSqm: number;
    isMallUnit?: boolean;
    referralSource?: string;
    status: string;
    accountableUserId?: string | null;
    notes?: string;
    permitTriggers: string[];
    bidScore: number | null;
  };
  bidScoreBreakdown?: BidScoreBreakdown;
  zones: Array<{ id: string; name: string; floorLabel: string; ceilingHeightM: number | null }>;
  items: Array<{
    id: string;
    zoneId: string;
    title: string;
    trade: string;
    costCode: string;
    description: string;
    quantity: number;
    unit: string;
    conditionFlag: string;
    layaConfidence: number | null;
    layaNeedsReview: boolean;
    layaEngine: string | null;
  }>;
  photos: Array<{
    id: string;
    url: string;
    surveyItemId: string | null;
    photoRole: string;
    caption: string;
    isConceptIllustrative: boolean;
  }>;
  quotes: Array<{
    id: string;
    quoteNumber: string;
    revision: number;
    status: string;
    title: string;
  }>;
}

const UNITS = ['sqm', 'sqft', 'lm', 'nos', 'lot', 'set', 'm3', 'kg'];

export function SurveyPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();

  const [data, setData] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeZoneId, setActiveZoneId] = useState<string>('');
  const [queued, setQueued] = useState<QueuedSurveyItem[]>([]);
  const [syncing, setSyncing] = useState(false);

  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneFloor, setNewZoneFloor] = useState('GF');
  const [itemForm, setItemForm] = useState({
    title: '',
    trade: '',
    quantity: '1',
    unit: 'sqm',
    conditionFlag: 'new_work',
    description: '',
    laymanSummary: '',
  });
  const [savingItem, setSavingItem] = useState(false);
  const [generatingQuote, setGeneratingQuote] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoRole, setPhotoRole] = useState('existing');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoItemId, setPhotoItemId] = useState('');
  const [photoIllustrative, setPhotoIllustrative] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState(false);
  const [showScoreModal, setShowScoreModal] = useState(false);
  const [qrState, setQrState] = useState<{ url: string; dataUrl: string; expiresAt: string } | null>(null);
  const [creatingQr, setCreatingQr] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await apiRequest<ProjectDetail>(`/api/v1/projects/${id}`);
      setData(detail);
      setActiveZoneId((prev) => prev || detail.zones[0]?.id || '');
      setQueued(await listQueuedSurveyItems(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load survey.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddZone = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !newZoneName.trim()) return;
    const zone = await apiRequest<{ id: string }>(`/api/v1/projects/${id}/zones`, {
      method: 'POST',
      body: JSON.stringify({ name: newZoneName.trim(), floorLabel: newZoneFloor.trim() }),
    });
    setNewZoneName('');
    setActiveZoneId(zone.id);
    await load();
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !activeZoneId || !itemForm.title.trim()) return;
    setSavingItem(true);
    setNotice(null);
    const clientRefId = `mob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const payload = {
      zoneId: activeZoneId,
      title: itemForm.title.trim(),
      trade: itemForm.trade || undefined,
      description: itemForm.description.trim(),
      laymanSummary: itemForm.laymanSummary.trim(),
      quantity: Number(itemForm.quantity) || 1,
      unit: itemForm.unit,
      conditionFlag: itemForm.conditionFlag,
      clientRefId,
    };

    try {
      if (!navigator.onLine) {
        throw new Error('offline');
      }
      await apiRequest(`/api/v1/projects/${id}/survey-items`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setItemForm({ ...itemForm, title: '', description: '', laymanSummary: '', trade: '' });
      setNotice('Survey item saved and classified.');
      await load();
    } catch {
      await enqueueSurveyItem({
        clientRefId,
        projectId: id,
        zoneId: activeZoneId,
        title: payload.title,
        trade: payload.trade,
        description: payload.description,
        laymanSummary: payload.laymanSummary,
        quantity: payload.quantity,
        unit: payload.unit,
        conditionFlag: payload.conditionFlag,
        queuedAt: new Date().toISOString(),
      });
      setQueued(await listQueuedSurveyItems(id));
      setItemForm({ ...itemForm, title: '', description: '', laymanSummary: '', trade: '' });
      setNotice('Saved locally in offline queue. Tap Sync when connected.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleSyncQueue = async () => {
    if (!id) return;
    setSyncing(true);
    try {
      const items = await listQueuedSurveyItems(id);
      for (const q of items) {
        await apiRequest(`/api/v1/projects/${id}/survey-items`, {
          method: 'POST',
          body: JSON.stringify({
            zoneId: q.zoneId,
            title: q.title,
            trade: q.trade,
            description: q.description,
            laymanSummary: q.laymanSummary,
            quantity: q.quantity,
            unit: q.unit,
            conditionFlag: q.conditionFlag,
            clientRefId: q.clientRefId,
          }),
        });
        await removeQueuedSurveyItem(q.clientRefId);
      }
      setQueued(await listQueuedSurveyItems(id));
      setNotice('Offline queue synced.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Sync failed; items remain safely queued.');
    } finally {
      setSyncing(false);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !id) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('photoRole', photoRole);
        fd.append('caption', photoCaption);
        fd.append('isConceptIllustrative', String(photoIllustrative));
        if (photoItemId) fd.append('surveyItemId', photoItemId);
        await apiRequest(`/api/v1/projects/${id}/photos`, { method: 'POST', body: fd });
      }
      setPhotoCaption('');
      setNotice(files.length > 1 ? `${files.length} site photos uploaded.` : 'Site photo uploaded.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenQrUpload = async () => {
    if (!id) return;
    setCreatingQr(true);
    try {
      const link = await apiRequest<{ uploadPath: string; expiresAt: string }>(`/api/v1/projects/${id}/photo-upload-link`, {
        method: 'POST',
        body: JSON.stringify({ expiresInHours: 24 }),
      });
      const fullUrl = `${window.location.origin}${link.uploadPath}`;
      const dataUrl = await QRCode.toDataURL(fullUrl, { width: 240, margin: 2 });
      setQrState({ url: fullUrl, dataUrl, expiresAt: link.expiresAt });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not create QR upload link.');
    } finally {
      setCreatingQr(false);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    await apiRequest(`/api/v1/survey-items/${itemId}`, { method: 'DELETE' });
    await load();
  };

  const handleGenerateQuote = async () => {
    if (!id) return;
    setGeneratingQuote(true);
    try {
      const created = await apiRequest<{ quote: { id: string } }>(`/api/v1/projects/${id}/quotes`, {
        method: 'POST',
      });
      navigate(`/quotes/${created.quote.id}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not generate quotation.');
    } finally {
      setGeneratingQuote(false);
    }
  };

  const activeItems = data?.items.filter((i) => !activeZoneId || i.zoneId === activeZoneId) ?? [];

  return (
    <AppShell
      title={data ? data.project.title : 'Site survey'}
      actions={
        <div className="inline-group">
          {data && (can('canCreateProject') || can('canEditSurvey')) ? (
            <Button size="sm" onClick={() => setEditingProject(true)}>
              <Pencil size={14} aria-hidden="true" /> Edit project
            </Button>
          ) : null}
          {id ? (
            <>
              <Link to={`/projects/${id}/drawings`}>
                <Button size="sm">2D / 3D drawings</Button>
              </Link>
              <Link to={`/chat?projectId=${id}`}>
                <Button size="sm">Job chat</Button>
              </Link>
            </>
          ) : null}
          {data?.quotes[0] ? (
            <Link to={`/quotes/${data.quotes[0].id}`}>
              <Button size="sm">Open latest quote</Button>
            </Link>
          ) : null}
          {can('canEditQuotePricing') && data && data.items.length > 0 ? (
            <Button size="sm" variant="primary" disabled={generatingQuote} onClick={() => void handleGenerateQuote()}>
              {generatingQuote ? 'Generating…' : 'Generate quotation'}
            </Button>
          ) : null}
        </div>
      }
    >
      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <>
          {queued.length > 0 ? (
            <div className="alert-banner alert-warn">
              <span className="inline-group">
                <CloudOff size={16} />
                {queued.length} survey item(s) waiting in offline queue.
              </span>
              <Button size="sm" disabled={syncing} onClick={() => void handleSyncQueue()}>
                <RefreshCw size={14} />
                {syncing ? 'Syncing…' : 'Sync now'}
              </Button>
            </div>
          ) : null}

          {notice ? (
            <div className="alert-banner alert-info">
              <span>{notice}</span>
              <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
            </div>
          ) : null}

          <Card compact>
            <div className="row-between">
              <div>
                <div className="muted">
                  {data.project.code} / {data.project.clientName}
                </div>
                <div style={{ fontSize: 13, marginTop: 2 }}>
                  {EMIRATE_LABELS[data.project.emirate as Emirate] ?? data.project.emirate} ·{' '}
                  {JURISDICTION_LABELS[data.project.jurisdiction as AuthorityJurisdiction] ?? data.project.jurisdiction} ·{' '}
                  {formatNumber(data.project.areaSqm, 1)} sqm
                </div>
              </div>
              <div className="inline-group">
                {data.project.bidScore !== null ? (
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => setShowScoreModal(true)}
                  >
                    Bid score {data.project.bidScore}/100 (why?)
                  </button>
                ) : null}
                <StatusBadge status={data.project.status} />
              </div>
            </div>
            {data.project.permitTriggers.length > 0 ? (
              <div className="chip-row" style={{ marginTop: 10 }}>
                {data.project.permitTriggers.map((t) => (
                  <Badge key={t} tone="warn">{PERMIT_TRIGGER_LABELS[t] ?? t}</Badge>
                ))}
              </div>
            ) : null}
          </Card>

          <Card compact>
            <div className="row-between">
              <div className="chip-row" role="tablist" aria-label="Survey zones">
                {data.zones.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    role="tab"
                    aria-selected={activeZoneId === z.id}
                    className={`chip-btn ${activeZoneId === z.id ? 'active' : ''}`}
                    onClick={() => setActiveZoneId(z.id)}
                  >
                    {z.name} {z.floorLabel ? `(${z.floorLabel})` : ''}
                  </button>
                ))}
              </div>
              {can('canEditSurvey') ? (
                <form onSubmit={(e) => void handleAddZone(e)} className="inline-group">
                  <Input
                    placeholder="New zone name"
                    value={newZoneName}
                    onChange={(e) => setNewZoneName(e.target.value)}
                    style={{ width: 170 }}
                  />
                  <Input
                    placeholder="Floor"
                    value={newZoneFloor}
                    onChange={(e) => setNewZoneFloor(e.target.value)}
                    style={{ width: 72 }}
                  />
                  <Button type="submit" size="sm">
                    <Plus size={14} /> Add zone
                  </Button>
                </form>
              ) : null}
            </div>
          </Card>

          <div className="split-wide">
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Captured scope items</h2>
                  <p className="card-subtitle">
                    Leave trade on Auto-detect to let Laya classify cost code and flag permit triggers.
                  </p>
                </div>
              </div>

              {activeItems.length === 0 ? (
                <EmptyState
                  title="No items in this zone"
                  description="Add measurements, finishes, or MEP notes using the form."
                />
              ) : (
                <div className="stack">
                  {activeItems.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        padding: 12,
                      }}
                    >
                      <div className="row-between">
                        <strong style={{ fontSize: 14 }}>{item.title}</strong>
                        <div className="inline-group">
                          <span className="tabular" style={{ fontSize: 13, fontWeight: 600 }}>
                            {formatNumber(item.quantity, 2)} {item.unit}
                          </span>
                          {can('canEditSurvey') ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete ${item.title}`}
                              onClick={() => void handleDeleteItem(item.id)}
                            >
                              <Trash2 size={14} />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      {item.description ? <div className="muted" style={{ marginTop: 4 }}>{item.description}</div> : null}
                      <div className="chip-row" style={{ marginTop: 8 }}>
                        <Badge tone="accent">{item.costCode} {TRADE_LABELS[item.trade as FitOutTrade] ?? item.trade}</Badge>
                        {item.layaConfidence !== null ? (
                          <Badge tone={item.layaNeedsReview ? 'warn' : 'neutral'}>
                            {item.layaEngine === 'laya-serve' ? 'Laya' : 'Rule'} {Math.round(item.layaConfidence * 100)}%
                            {item.layaNeedsReview ? ' — review' : ''}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div className="stack">
              {can('canEditSurvey') && data.zones.length > 0 ? (
                <Card>
                  <h2 className="card-title" style={{ marginBottom: 12 }}>Add survey item</h2>
                  <form onSubmit={(e) => void handleAddItem(e)} className="stack">
                    <Field label="Scope item title" htmlFor="si-title">
                      <Input
                        id="si-title"
                        required
                        placeholder="e.g. Frameless 12mm glass door to boardroom"
                        value={itemForm.title}
                        onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })}
                      />
                    </Field>
                    <div className="form-grid-3">
                      <Field label="Qty" htmlFor="si-qty">
                        <Input
                          id="si-qty"
                          type="number"
                          step="0.01"
                          min="0"
                          value={itemForm.quantity}
                          onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })}
                        />
                      </Field>
                      <Field label="Unit" htmlFor="si-unit">
                        <Select
                          id="si-unit"
                          value={itemForm.unit}
                          onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
                        >
                          {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                        </Select>
                      </Field>
                      <Field label="Condition" htmlFor="si-cond">
                        <Select
                          id="si-cond"
                          value={itemForm.conditionFlag}
                          onChange={(e) => setItemForm({ ...itemForm, conditionFlag: e.target.value })}
                        >
                          <option value="new_work">New work</option>
                          <option value="replace">Replace</option>
                          <option value="poor">Poor</option>
                          <option value="fair">Fair</option>
                          <option value="good">Good</option>
                        </Select>
                      </Field>
                    </div>
                    <Field label="Trade division" htmlFor="si-trade">
                      <Select
                        id="si-trade"
                        value={itemForm.trade}
                        onChange={(e) => setItemForm({ ...itemForm, trade: e.target.value })}
                      >
                        <option value="">Auto-detect with Laya</option>
                        {Object.entries(TRADE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Technical field note" htmlFor="si-desc">
                      <Textarea
                        id="si-desc"
                        placeholder="Dimensions, MEP tie-in, access constraints"
                        value={itemForm.description}
                        onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                      />
                    </Field>
                    <Field label="Plain-language summary (optional)" htmlFor="si-lay">
                      <Input
                        id="si-lay"
                        placeholder="Client-facing description"
                        value={itemForm.laymanSummary}
                        onChange={(e) => setItemForm({ ...itemForm, laymanSummary: e.target.value })}
                      />
                    </Field>
                    <Button type="submit" variant="primary" disabled={savingItem}>
                      {savingItem ? 'Saving…' : 'Save item'}
                    </Button>
                  </form>
                </Card>
              ) : null}

              <Card>
                <h2 className="card-title" style={{ marginBottom: 12 }}>Site photos</h2>
                {can('canEditSurvey') ? (
                  <div className="stack" style={{ marginBottom: 14 }}>
                    <div className="form-grid">
                      <Field label="Photo role" htmlFor="ph-role">
                        <Select id="ph-role" value={photoRole} onChange={(e) => setPhotoRole(e.target.value)}>
                          <option value="existing">Existing condition</option>
                          <option value="proposed">Proposed option</option>
                          <option value="reference">Reference image</option>
                          <option value="concept_render">Concept render</option>
                        </Select>
                      </Field>
                      <Field label="Tag to item" htmlFor="ph-item">
                        <Select id="ph-item" value={photoItemId} onChange={(e) => setPhotoItemId(e.target.value)}>
                          <option value="">Unassigned</option>
                          {data.items.map((it) => (
                            <option key={it.id} value={it.id}>{it.title}</option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                    <Field label="Caption" htmlFor="ph-cap">
                      <Input id="ph-cap" value={photoCaption} onChange={(e) => setPhotoCaption(e.target.value)} />
                    </Field>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={photoIllustrative}
                        onChange={(e) => setPhotoIllustrative(e.target.checked)}
                      />
                      Mark with "Illustrative — Not for Construction" watermark
                    </label>
                    <div className="inline-group">
                      <label className="btn btn-primary btn-sm" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
                        <Camera size={14} aria-hidden="true" />
                        {uploading ? 'Uploading…' : 'Take photo'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="sr-only"
                          disabled={uploading}
                          onChange={(e) => {
                            void handleUploadFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className="btn btn-secondary btn-sm" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
                        <ImagePlus size={14} aria-hidden="true" />
                        Gallery
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="sr-only"
                          disabled={uploading}
                          onChange={(e) => {
                            void handleUploadFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <Button size="sm" disabled={creatingQr} onClick={() => void handleOpenQrUpload()}>
                        <QrCode size={14} aria-hidden="true" />
                        {creatingQr ? 'Generating…' : 'Phone QR'}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {data.photos.length === 0 ? (
                  <div className="muted">No photos uploaded yet.</div>
                ) : (
                  <div className="photo-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
                    {data.photos.map((ph) => (
                      <div key={ph.id} className="photo-card">
                        <div className="photo-frame" style={{ height: 110 }}>
                          <img src={ph.url} alt={ph.caption || ph.photoRole} />
                          {ph.isConceptIllustrative ? (
                            <span className="photo-watermark">Illustrative — Not for Construction</span>
                          ) : null}
                        </div>
                        <div className="photo-meta">
                          <Badge tone="neutral">{ph.photoRole.replace('_', ' ')}</Badge>
                          {ph.caption ? <span className="muted">{ph.caption}</span> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      ) : null}

      {editingProject && data ? (
        <ProjectFormModal
          mode="edit"
          initial={data.project}
          onClose={() => setEditingProject(false)}
          onSaved={async () => {
            setEditingProject(false);
            setNotice('Project updated — bid score and permit triggers recalculated.');
            await load();
          }}
        />
      ) : null}

      {showScoreModal && data?.bidScoreBreakdown ? (
        <Modal title={`Bid score breakdown — ${data.project.code}`} onClose={() => setShowScoreModal(false)}>
          <div className="stack">
            <div className="row-between">
              <strong style={{ fontSize: 18 }}>{data.bidScoreBreakdown.score} / 100</strong>
              <Badge tone={data.bidScoreBreakdown.band === 'high_priority' ? 'success' : data.bidScoreBreakdown.band === 'qualified' ? 'accent' : 'warn'}>
                {data.bidScoreBreakdown.bandLabel}
              </Badge>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Factor</th>
                    <th>Detail</th>
                    <th className="num">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bidScoreBreakdown.factors.map((f) => (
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
              <span className="muted">Range {data.bidScoreBreakdown.minPossible}–{data.bidScoreBreakdown.maxPossible}</span>
              <Link to="/legend"><Button size="sm">Open full legend</Button></Link>
            </div>
          </div>
        </Modal>
      ) : null}

      {qrState && data ? (
        <Modal title="Scan QR to upload site photos from phone" onClose={() => setQrState(null)}>
          <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
            <img
              src={qrState.dataUrl}
              alt={`QR code for mobile photo upload to ${data.project.title}`}
              style={{ width: 220, height: 220, borderRadius: 8, border: '1px solid var(--border)', background: '#fff' }}
            />
            <div className="muted">
              Scan with your phone camera (on the same Wi-Fi/domain) to open the camera &amp; gallery uploader directly — no login needed. Expires {formatDateTimeDubai(qrState.expiresAt)}.
            </div>
            <div className="inline-group" style={{ width: '100%' }}>
              <Input readOnly value={qrState.url} aria-label="Mobile upload URL" />
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(qrState.url);
                    setNotice('Mobile upload link copied.');
                  } catch {
                    setNotice('Select and copy the upload link manually.');
                  }
                }}
              >
                <Copy size={14} aria-hidden="true" /> Copy link
              </Button>
            </div>
            <div className="inline-group">
              <a href={qrState.url} target="_blank" rel="noreferrer">
                <Button size="sm" variant="primary">Open uploader in browser</Button>
              </a>
              <Button size="sm" onClick={() => void load()}>Refresh photos</Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </AppShell>
  );
}
