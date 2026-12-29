import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Download } from 'lucide-react';
import {
  QUALITY_GRADE_LABELS,
  TEXTURE_PATTERN_LABELS,
  formatNumber,
  type HabitabilityIssue,
  type QualityGrade,
  type RoomGeometry,
  type RoomTakeoff,
  type TexturePattern,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Room3DViewer } from '../components/Room3DViewer';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  LoadingState,
  SegmentedControl,
  Select,
} from '../components/ui';

type DrawTab = 'plan2d' | 'view3d' | 'elevation' | 'rcp' | 'section' | 'materials' | 'prompt';
type WallSide = 'north' | 'east' | 'south' | 'west';

interface DrawingsPayload {
  project: { id: string; code: string; title: string; clientName: string };
  rooms: RoomGeometry[];
  takeoffs: RoomTakeoff[];
  habitabilityLint: HabitabilityIssue[];
  renderPrompt: string;
  svgs: {
    floorPlan: string;
    rcp: string;
    section: string;
    elevations: Record<WallSide, string>;
  };
  materials: Array<{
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
    thicknessSpec: string;
    dimensionsMm: string;
    fireRating: string;
    originCountry: string;
    swatchHex: string;
    availableQty: number;
    unit: string;
    lowStock: boolean;
  }>;
}

export function DrawingsPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [tab, setTab] = useState<DrawTab>('plan2d');
  const [wallSide, setWallSide] = useState<WallSide>('north');
  const [data, setData] = useState<DrawingsPayload | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [geom, setGeom] = useState<RoomGeometry | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DrawingsPayload>(`/api/v1/projects/${id}/drawings`);
      setData(res);
      const first = res.rooms.find((r) => r.id === selectedZoneId) ?? res.rooms[0];
      if (first) {
        setSelectedZoneId(first.id);
        setGeom(first);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load drawings.');
    } finally {
      setLoading(false);
    }
  }, [id, selectedZoneId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveGeom = async (e: FormEvent) => {
    e.preventDefault();
    if (!geom || geom.id === 'default') return;
    setSaving(true);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/zones/${geom.id}/geometry`, {
        method: 'PATCH',
        body: JSON.stringify({
          widthM: Number(geom.widthM),
          lengthM: Number(geom.lengthM),
          ceilingHeightM: Number(geom.ceilingHeightM),
          doorCount: Number(geom.doorCount),
          windowCount: Number(geom.windowCount),
          glassPartitionM: Number(geom.glassPartitionM),
          joineryRunM: Number(geom.joineryRunM),
          floorSwatchHex: geom.floorSwatchHex,
          wallSwatchHex: geom.wallSwatchHex,
          floorMaterialLabel: geom.floorMaterialLabel,
          wallMaterialLabel: geom.wallMaterialLabel,
          floorTexturePattern: geom.floorTexturePattern ?? 'porcelain_matte',
          wallTexturePattern: geom.wallTexturePattern ?? 'lime_plaster',
        }),
      });
      setNotice('Dimensions and textures saved — 2D plan, elevations, RCP, section, DXF, 3D model, and takeoff updated.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not update dimensions.');
    } finally {
      setSaving(false);
    }
  };

  const copyPrompt = async () => {
    if (!data?.renderPrompt) return;
    try {
      await navigator.clipboard.writeText(data.renderPrompt);
      setNotice('Geometry-locked render prompt copied to clipboard.');
    } catch {
      setNotice('Select and copy the prompt text manually.');
    }
  };

  return (
    <AppShell
      title={data ? `${data.project.code} — 2D, 3D & working drawings` : 'Drawings'}
      actions={
        data ? (
          <div className="inline-group">
            <Link to={`/projects/${data.project.id}/survey`}>
              <Button size="sm">Back to survey</Button>
            </Link>
            <a href={`/api/v1/projects/${data.project.id}/drawings/dxf`} target="_blank" rel="noreferrer">
              <Button size="sm">
                <Download size={14} aria-hidden="true" /> DXF (CAD)
              </Button>
            </a>
            <a href={`/api/v1/projects/${data.project.id}/drawings/pdf`} target="_blank" rel="noreferrer">
              <Button size="sm" variant="primary">
                <Download size={14} aria-hidden="true" /> A3 PDF pack
              </Button>
            </a>
          </div>
        ) : null
      }
    >
      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <div className="stack">
          {notice ? (
            <div className="alert-banner alert-success" role="status">
              <span>{notice}</span>
              <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
            </div>
          ) : null}

          {data.habitabilityLint.length > 0 ? (
            <div className="alert-banner alert-warn" role="status">
              <span>
                <strong>Habitability check:</strong> {data.habitabilityLint.map((h) => `${h.roomName} — ${h.message}`).join(' ')}
              </span>
            </div>
          ) : null}

          <Card compact>
            <SegmentedControl
              value={tab}
              onChange={setTab}
              ariaLabel="Drawing sheet view"
              options={[
                { value: 'plan2d', label: '2D plan' },
                { value: 'view3d', label: '3D preview' },
                { value: 'elevation', label: 'Wall elevation' },
                { value: 'rcp', label: 'RCP ceiling' },
                { value: 'section', label: 'Section A–A' },
                { value: 'materials', label: 'Materials & takeoff' },
                { value: 'prompt', label: 'AI render prompt' },
              ]}
            />
          </Card>

          <Card>
            {tab === 'plan2d' ? (
              <div dangerouslySetInnerHTML={{ __html: data.svgs.floorPlan }} />
            ) : null}
            {tab === 'rcp' ? (
              <div dangerouslySetInnerHTML={{ __html: data.svgs.rcp }} />
            ) : null}
            {tab === 'section' ? (
              <div dangerouslySetInnerHTML={{ __html: data.svgs.section }} />
            ) : null}
            {tab === 'elevation' ? (
              <div className="stack">
                <div className="row-between">
                  <span className="muted">Derived strictly from plan geometry (MIT roomsmith pattern) — choose wall orientation:</span>
                  <div className="chip-row" role="group" aria-label="Wall side">
                    {(['north', 'east', 'south', 'west'] as WallSide[]).map((side) => (
                      <Button
                        key={side}
                        size="sm"
                        variant={wallSide === side ? 'primary' : 'secondary'}
                        aria-pressed={wallSide === side}
                        onClick={() => setWallSide(side)}
                      >
                        {side.charAt(0).toLocaleUpperCase('en-AE') + side.slice(1)} wall
                      </Button>
                    ))}
                  </div>
                </div>
                <div dangerouslySetInnerHTML={{ __html: data.svgs.elevations[wallSide] }} />
              </div>
            ) : null}
            {tab === 'view3d' ? (
              <Room3DViewer rooms={data.rooms} projectId={data.project.id} />
            ) : null}
            {tab === 'prompt' ? (
              <div className="stack">
                <div className="row-between">
                  <div>
                    <h2 className="card-title">Geometry-locked AI render prompt</h2>
                    <p className="card-subtitle">Hand this prompt alongside the 2D plan and wall elevation so external image models style mood and lighting without inventing openings.</p>
                  </div>
                  <Button size="sm" variant="primary" onClick={() => void copyPrompt()}>
                    <Copy size={14} aria-hidden="true" /> Copy prompt
                  </Button>
                </div>
                <pre className="prompt-pre">{data.renderPrompt}</pre>
              </div>
            ) : null}
            {tab === 'materials' ? (
              <div className="stack">
                <div>
                  <h2 className="card-title" style={{ marginBottom: 8 }}>Deterministic room-by-room takeoff & ergonomics</h2>
                  <div className="table-wrap" role="region" tabIndex={0} aria-label="Room takeoff table">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Zone</th>
                          <th className="num">Floor sqm</th>
                          <th className="num">Perimeter lm</th>
                          <th className="num">Net paint sqm</th>
                          <th className="num">Skirting lm</th>
                          <th>Ergonomic checks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.takeoffs.map((t) => (
                          <tr key={t.id}>
                            <td style={{ fontWeight: 600 }}>{t.name}</td>
                            <td className="num">{formatNumber(t.floorAreaSqm, 1)}</td>
                            <td className="num">{formatNumber(t.perimeterLm, 1)}</td>
                            <td className="num">{formatNumber(t.netPaintAreaSqm, 1)}</td>
                            <td className="num">{formatNumber(t.skirtingLm, 1)}</td>
                            <td>
                              {t.ergonomicsAlerts.length === 0 ? (
                                <Badge tone="success">Clearances OK</Badge>
                              ) : (
                                t.ergonomicsAlerts.map((a, i) => <div key={i} className="muted">{a}</div>)
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h2 className="card-title" style={{ marginBottom: 8 }}>Materials, brands, quality & warehouse schedule</h2>
                  <div className="table-wrap" role="region" tabIndex={0} aria-label="Materials schedule table">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Swatch</th>
                          <th>SKU / brand</th>
                          <th>Material, finish & grade</th>
                          <th>Dimensions & texture</th>
                          <th>Compliance / warranty</th>
                          <th>Warehouse / lead</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.materials.map((m) => (
                          <tr key={m.id}>
                            <td>
                              <span
                                className="swatch-dot"
                                style={{ background: m.swatchHex, width: 28, height: 28 }}
                                aria-label={`Color swatch ${m.swatchHex}`}
                              />
                            </td>
                            <td>
                              <strong>{m.sku}</strong>
                              <div className="muted">{m.brand || 'Standard'} {m.collectionCode}</div>
                            </td>
                            <td>
                              <div>{m.name}</div>
                              <div className="muted">
                                {m.finishType} · {m.thicknessSpec} ·{' '}
                                <Badge tone={m.qualityGrade === 'premium' || m.qualityGrade === 'luxury' ? 'accent' : 'neutral'}>
                                  {QUALITY_GRADE_LABELS[m.qualityGrade as QualityGrade] ?? m.qualityGrade}
                                </Badge>
                              </div>
                            </td>
                            <td className="muted">
                              <div>{m.dimensionsMm}</div>
                              <div>{TEXTURE_PATTERN_LABELS[m.texturePattern as TexturePattern] ?? m.texturePattern}</div>
                            </td>
                            <td className="muted">
                              <div>{m.fireRating || 'Standard'} · {m.acousticRating || '—'}</div>
                              <div>{m.originCountry || 'UAE'} · {m.warrantyYears} yr warranty</div>
                            </td>
                            <td>
                              <Badge tone={m.lowStock ? 'warn' : 'success'}>
                                {m.lowStock ? 'Low — PO needed' : 'In stock'} ({m.availableQty} {m.unit})
                              </Badge>
                              <div className="muted">Lead: {m.leadTimeDays} days</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </Card>

          {geom && geom.id !== 'default' && (can('canEditSurvey') || can('canEditDrawings')) ? (
            <Card>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Edit room geometry & textures</h2>
                  <p className="card-subtitle">All 2D plans, elevations, RCP, section cut, DXF export, 3D model, and takeoff recalculate deterministically.</p>
                </div>
                <div className="chip-row" role="group" aria-label="Select room zone">
                  {data.rooms.map((r) => (
                    <Button
                      key={r.id}
                      size="sm"
                      variant={r.id === geom.id ? 'primary' : 'secondary'}
                      onClick={() => {
                        setSelectedZoneId(r.id);
                        setGeom(r);
                      }}
                    >
                      {r.name}
                    </Button>
                  ))}
                </div>
              </div>
              <form onSubmit={(e) => void handleSaveGeom(e)} className="form-grid-3">
                <Field label="Width (m)">
                  <Input type="number" step="0.1" value={geom.widthM} onChange={(e) => setGeom({ ...geom, widthM: Number(e.target.value) })} />
                </Field>
                <Field label="Length (m)">
                  <Input type="number" step="0.1" value={geom.lengthM} onChange={(e) => setGeom({ ...geom, lengthM: Number(e.target.value) })} />
                </Field>
                <Field label="Ceiling slab height (m)">
                  <Input type="number" step="0.1" value={geom.ceilingHeightM} onChange={(e) => setGeom({ ...geom, ceilingHeightM: Number(e.target.value) })} />
                </Field>
                <Field label="Glass partition length (m)">
                  <Input type="number" step="0.1" value={geom.glassPartitionM} onChange={(e) => setGeom({ ...geom, glassPartitionM: Number(e.target.value) })} />
                </Field>
                <Field label="Bespoke joinery run (m)">
                  <Input type="number" step="0.1" value={geom.joineryRunM} onChange={(e) => setGeom({ ...geom, joineryRunM: Number(e.target.value) })} />
                </Field>
                <Field label="Doors">
                  <Input type="number" min="0" value={geom.doorCount} onChange={(e) => setGeom({ ...geom, doorCount: Number(e.target.value) })} />
                </Field>
                <Field label="Floor material label">
                  <Input value={geom.floorMaterialLabel} onChange={(e) => setGeom({ ...geom, floorMaterialLabel: e.target.value })} />
                </Field>
                <Field label="Floor texture pattern (3D)">
                  <Select
                    value={geom.floorTexturePattern ?? 'porcelain_matte'}
                    onChange={(e) => setGeom({ ...geom, floorTexturePattern: e.target.value })}
                  >
                    {Object.entries(TEXTURE_PATTERN_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Floor swatch hex">
                  <Input value={geom.floorSwatchHex} onChange={(e) => setGeom({ ...geom, floorSwatchHex: e.target.value })} />
                </Field>
                <Field label="Wall material label">
                  <Input value={geom.wallMaterialLabel} onChange={(e) => setGeom({ ...geom, wallMaterialLabel: e.target.value })} />
                </Field>
                <Field label="Wall texture pattern (3D)">
                  <Select
                    value={geom.wallTexturePattern ?? 'lime_plaster'}
                    onChange={(e) => setGeom({ ...geom, wallTexturePattern: e.target.value })}
                  >
                    {Object.entries(TEXTURE_PATTERN_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Wall swatch hex">
                  <Input value={geom.wallSwatchHex} onChange={(e) => setGeom({ ...geom, wallSwatchHex: e.target.value })} />
                </Field>
                <div className="form-span-full">
                  <Button type="submit" variant="primary" disabled={saving}>
                    {saving ? 'Updating drawings…' : 'Update geometry & regenerate'}
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}
        </div>
      ) : null}
    </AppShell>
  );
}
