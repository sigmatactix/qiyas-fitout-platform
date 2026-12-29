import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Info, Pencil } from 'lucide-react';
import {
  ASSET_CLASS_LABELS,
  EMIRATE_LABELS,
  FINISH_TIER_LABELS,
  JURISDICTION_LABELS,
  formatNumber,
  type AssetClass,
  type AuthorityJurisdiction,
  type BidScoreBreakdown,
  type Emirate,
  type FinishTier,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { ProjectFormModal, type EditableProject } from '../components/ProjectFormModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  StatusBadge,
} from '../components/ui';

interface ProjectRow extends EditableProject {
  code: string;
  areaSqm: number;
  status: string;
  bidScore: number | null;
  accountableName?: string;
  bidScoreBreakdown?: BidScoreBreakdown;
}

export function ProjectsPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<ProjectRow | null>(null);
  const [scoreModal, setScoreModal] = useState<ProjectRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await apiRequest<ProjectRow[]>('/api/v1/projects');
      setProjects(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell
      title="Projects & surveys"
      actions={
        <div className="inline-group">
          <Link to="/legend">
            <Button size="sm" variant="ghost">
              <Info size={14} aria-hidden="true" /> Bid score legend
            </Button>
          </Link>
          {can('canCreateProject') ? (
            <Button variant="primary" onClick={() => setShowCreate(true)}>
              New project
            </Button>
          ) : null}
        </div>
      }
    >
      {notice ? (
        <div className="alert-banner alert-success" role="status">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}
      <Card>
        {loading ? <LoadingState /> : null}
        {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
        {!loading && !error && projects.length === 0 ? (
          <EmptyState
            title="No projects yet"
            description="Create a project with emirate, jurisdiction, and area to begin capturing room-by-room surveys."
            action={
              can('canCreateProject') ? (
                <Button variant="primary" onClick={() => setShowCreate(true)}>
                  Create first project
                </Button>
              ) : null
            }
          />
        ) : null}
        {!loading && !error && projects.length > 0 ? (
          <div className="table-wrap" role="region" tabIndex={0} aria-label="Projects list">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code / title</th>
                  <th>Client</th>
                  <th>Accountable owner</th>
                  <th>Jurisdiction</th>
                  <th className="num">Area</th>
                  <th className="num">Bid score</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.title}</div>
                      <div className="muted">
                        {p.code} · {ASSET_CLASS_LABELS[p.assetClass as AssetClass] ?? p.assetClass} · {FINISH_TIER_LABELS[p.finishTier as FinishTier] ?? p.finishTier}
                      </div>
                    </td>
                    <td>{p.clientName}</td>
                    <td className="muted">{p.accountableName ?? 'Unassigned'}</td>
                    <td>
                      <div>{EMIRATE_LABELS[p.emirate as Emirate] ?? p.emirate}</div>
                      <div className="muted">{JURISDICTION_LABELS[p.jurisdiction as AuthorityJurisdiction] ?? p.jurisdiction}</div>
                    </td>
                    <td className="num">{formatNumber(p.areaSqm, 1)} sqm</td>
                    <td className="num">
                      <button
                        type="button"
                        className="chip-btn"
                        aria-label={`View bid score breakdown for ${p.title}`}
                        onClick={() => setScoreModal(p)}
                      >
                        {p.bidScore ?? '—'}/100
                      </button>
                    </td>
                    <td><StatusBadge status={p.status} /></td>
                    <td className="num">
                      <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
                        {can('canCreateProject') || can('canEditSurvey') ? (
                          <Button size="sm" onClick={() => setEditing(p)}>
                            <Pencil size={13} aria-hidden="true" /> Edit
                          </Button>
                        ) : null}
                        <Link to={`/projects/${p.id}/survey`}>
                          <Button size="sm" variant="primary">Open survey</Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      {showCreate ? (
        <ProjectFormModal
          mode="create"
          onClose={() => setShowCreate(false)}
          onSaved={(created) => {
            setShowCreate(false);
            navigate(`/projects/${created.id}/survey`);
          }}
        />
      ) : null}

      {editing ? (
        <ProjectFormModal
          mode="edit"
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setNotice('Project updated — bid score and permit triggers recalculated.');
            await load();
          }}
        />
      ) : null}

      {scoreModal && scoreModal.bidScoreBreakdown ? (
        <Modal title={`Bid score breakdown — ${scoreModal.code}`} onClose={() => setScoreModal(null)}>
          <div className="stack">
            <div className="row-between">
              <strong style={{ fontSize: 18 }}>{scoreModal.bidScoreBreakdown.score} / 100</strong>
              <Badge tone={scoreModal.bidScoreBreakdown.band === 'high_priority' ? 'success' : scoreModal.bidScoreBreakdown.band === 'qualified' ? 'accent' : 'warn'}>
                {scoreModal.bidScoreBreakdown.bandLabel}
              </Badge>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Factor</th>
                    <th>Reason</th>
                    <th className="num">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {scoreModal.bidScoreBreakdown.factors.map((f) => (
                    <tr key={f.code}>
                      <td style={{ fontWeight: 600 }}>{f.label}</td>
                      <td className="muted">{f.reason}</td>
                      <td className="num" style={{ fontWeight: 600, color: f.points < 0 ? 'var(--danger)' : f.points > 0 ? 'var(--success)' : 'var(--ink-muted)' }}>
                        {f.points > 0 ? `+${f.points}` : f.points}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row-between">
              <span className="muted">Clamped between {scoreModal.bidScoreBreakdown.minPossible} and {scoreModal.bidScoreBreakdown.maxPossible}.</span>
              <Link to="/legend"><Button size="sm">Open full legend</Button></Link>
            </div>
          </div>
        </Modal>
      ) : null}
    </AppShell>
  );
}
