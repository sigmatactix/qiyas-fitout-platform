import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Clock, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { ROLE_LABELS, formatAed, formatDateTimeDubai, formatPercent, type UserRole } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, Select, StatusBadge } from '../components/ui';

interface TrackedApprovalRow {
  id: string;
  projectId: string;
  projectCode: string;
  projectTitle: string;
  clientName: string;
  quoteNumber: string;
  revision: number;
  title: string;
  status: string;
  taxableAmountExVatAed: number;
  grossMarginPct: number | null;
  projectedNetMarginPct: number | null;
  approvalReason: string | null;
  assignedToUserId: string | null;
  assignedToName: string;
  assignedToRole: string;
  projectAccountableName: string;
  approvalDueAt: string | null;
  openedByAssigneeAt: string | null;
  lastRemindedAt: string | null;
  reminderCount: number;
  isOverdue: boolean;
  approvedAt: string | null;
  approvedByName: string | null;
  approvalComment: string | null;
}

interface EventRow {
  id: string;
  eventType: string;
  actorName: string;
  targetName: string | null;
  note: string;
  createdAt: string;
}

interface DirectoryUser {
  id: string;
  fullName: string;
  role: string;
}

export function ApprovalsPage() {
  const { can } = useAuth();
  const [pending, setPending] = useState<TrackedApprovalRow[]>([]);
  const [history, setHistory] = useState<TrackedApprovalRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [reassignDraft, setReassignDraft] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        pending: TrackedApprovalRow[];
        history: TrackedApprovalRow[];
        events: EventRow[];
        directory: DirectoryUser[];
      }>('/api/v1/approvals/tracked');
      setPending(res.pending);
      setHistory(res.history);
      setEvents(res.events);
      setDirectory(res.directory);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load approvals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (quoteId: string, decision: 'approved' | 'declined') => {
    await apiRequest(`/api/v1/quotes/${quoteId}/approval`, {
      method: 'POST',
      body: JSON.stringify({ decision, comment: comments[quoteId] ?? '' }),
    });
    setNotice(`Quote ${decision}. Decision logged to timeline.`);
    await load();
  };

  const sendReminder = async (q: TrackedApprovalRow) => {
    const res = await apiRequest<{ reminderCount: number }>(`/api/v1/approvals/${q.id}/remind`, {
      method: 'POST',
      body: JSON.stringify({ note: `Nudge sent on ${q.quoteNumber} Rev ${q.revision}` }),
    });
    setNotice(`Reminder #${res.reminderCount} sent to ${q.assignedToName} and posted in job chat.`);
    await load();
  };

  const reassign = async (quoteId: string) => {
    const userId = reassignDraft[quoteId];
    if (!userId) return;
    await apiRequest(`/api/v1/approvals/${quoteId}/assign`, {
      method: 'POST',
      body: JSON.stringify({ assignedToUserId: userId, slaHours: 24 }),
    });
    setNotice('Accountable reviewer updated with a fresh 24h SLA. Read-receipt reset.');
    await load();
  };

  return (
    <AppShell
      title="Approvals & accountability"
      actions={
        <div className="inline-group">
          <Link to="/legend"><Button size="sm" variant="ghost">SLA legend</Button></Link>
          <Button size="sm" onClick={() => void load()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </Button>
        </div>
      }
    >
      {notice ? (
        <div className="alert-banner alert-success" role="status">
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
                <h2 className="card-title">Pending approvals with read-receipts & SLA timers</h2>
                <p className="card-subtitle">Track exactly who owns each job, whether the accountable reviewer opened the task, and send instant chat reminders.</p>
              </div>
              <div className="inline-group">
                <Badge tone="warn">{pending.filter((p) => !p.openedByAssigneeAt).length} unopened</Badge>
                <Badge tone="danger">{pending.filter((p) => p.isOverdue).length} SLA overdue</Badge>
              </div>
            </div>
            {pending.length === 0 ? (
              <EmptyState title="No pending approvals" description="Every quotation currently satisfies the configured gross margin floor." />
            ) : (
              <div className="stack">
                {pending.map((q) => (
                  <div
                    key={q.id}
                    style={{
                      border: `1px solid ${q.isOverdue ? 'var(--danger-border)' : 'var(--warn-border)'}`,
                      background: q.isOverdue ? 'var(--danger-bg)' : 'var(--warn-bg)',
                      borderRadius: 'var(--radius-md)',
                      padding: 16,
                    }}
                  >
                    <div className="row-between">
                      <div>
                        <strong>{q.quoteNumber} Rev {q.revision} — {q.title}</strong>
                        <div className="muted">{q.projectCode} · {q.clientName} · Job owner: <strong>{q.projectAccountableName}</strong></div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="tabular" style={{ fontWeight: 700 }}>{formatAed(q.taxableAmountExVatAed)}</div>
                        {q.grossMarginPct !== null ? (
                          <div className="muted">Gross {formatPercent(q.grossMarginPct)} / Net {formatPercent(q.projectedNetMarginPct ?? 0)}</div>
                        ) : null}
                      </div>
                    </div>

                    <div className="chip-row" style={{ marginTop: 10 }}>
                      <Badge tone="accent">Reviewer: {q.assignedToName}</Badge>
                      {q.openedByAssigneeAt ? (
                        <Badge tone="success">
                          <Eye size={12} aria-hidden="true" /> Opened {formatDateTimeDubai(q.openedByAssigneeAt)}
                        </Badge>
                      ) : (
                        <Badge tone="warn">
                          <EyeOff size={12} aria-hidden="true" /> Not opened yet
                        </Badge>
                      )}
                      {q.approvalDueAt ? (
                        <Badge tone={q.isOverdue ? 'danger' : 'neutral'}>
                          <Clock size={12} aria-hidden="true" /> {q.isOverdue ? 'Overdue' : 'Due'}: {formatDateTimeDubai(q.approvalDueAt)}
                        </Badge>
                      ) : null}
                      {q.reminderCount > 0 ? (
                        <Badge tone="neutral">{q.reminderCount} reminder(s) sent</Badge>
                      ) : null}
                    </div>

                    {q.approvalReason ? <div style={{ fontSize: 13, marginTop: 8 }}>{q.approvalReason}</div> : null}

                    <div className="row-between" style={{ marginTop: 12 }}>
                      <div className="inline-group">
                        <Link to={`/quotes/${q.id}`}><Button size="sm">Inspect quote</Button></Link>
                        <Button size="sm" onClick={() => void sendReminder(q)}>
                          <BellRing size={13} aria-hidden="true" /> Send reminder
                        </Button>
                        {can('canApproveMargins') || can('canManageTenant') ? (
                          <>
                            <Select
                              aria-label="Reassign accountable reviewer"
                              value={reassignDraft[q.id] ?? q.assignedToUserId ?? ''}
                              onChange={(e) => setReassignDraft({ ...reassignDraft, [q.id]: e.target.value })}
                              style={{ width: 200, minHeight: 30, padding: '4px 8px', fontSize: 12 }}
                            >
                              <option value="">Assign reviewer…</option>
                              {directory.map((u) => (
                                <option key={u.id} value={u.id}>{u.fullName} ({ROLE_LABELS[u.role as UserRole] ?? u.role})</option>
                              ))}
                            </Select>
                            <Button size="sm" onClick={() => void reassign(q.id)}>Assign</Button>
                          </>
                        ) : null}
                      </div>

                      {can('canApproveMargins') ? (
                        <div className="inline-group">
                          <Input
                            placeholder="Decision note"
                            value={comments[q.id] ?? ''}
                            onChange={(e) => setComments({ ...comments, [q.id]: e.target.value })}
                            style={{ width: 180, minHeight: 30, fontSize: 12 }}
                          />
                          <Button size="sm" variant="primary" onClick={() => void decide(q.id, 'approved')}>Approve</Button>
                          <Button size="sm" variant="danger" onClick={() => void decide(q.id, 'declined')}>Decline</Button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="split-2">
            <Card>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Decision history</h2>
              {history.length === 0 ? (
                <div className="muted">No past approval decisions recorded yet.</div>
              ) : (
                <div className="table-wrap" role="region" tabIndex={0} aria-label="Approval decision history">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Quote</th>
                        <th>Status</th>
                        <th>Approver</th>
                        <th className="num">Ex. VAT</th>
                        <th>Decided (Dubai)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={h.id}>
                          <td><Link to={`/quotes/${h.id}`}>{h.quoteNumber} Rev {h.revision}</Link><div className="muted">{h.approvalComment || ''}</div></td>
                          <td><StatusBadge status={h.status} /></td>
                          <td className="muted">{h.approvedByName ?? h.assignedToName}</td>
                          <td className="num">{formatAed(h.taxableAmountExVatAed)}</td>
                          <td className="muted">{h.approvedAt ? formatDateTimeDubai(h.approvedAt) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Real-time accountability timeline</h2>
              {events.length === 0 ? (
                <div className="muted">No assignment, read-receipt, or reminder events logged yet.</div>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {events.map((ev) => (
                    <div key={ev.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 10 }}>
                      <div className="row-between">
                        <Badge tone={ev.eventType === 'approved' ? 'success' : ev.eventType === 'reminded' ? 'warn' : ev.eventType === 'opened' ? 'accent' : 'neutral'}>
                          {ev.eventType.charAt(0).toLocaleUpperCase('en-AE') + ev.eventType.slice(1)}
                        </Badge>
                        <span className="muted">{formatDateTimeDubai(ev.createdAt)}</span>
                      </div>
                      <div style={{ fontSize: 13, marginTop: 4 }}>{ev.note}</div>
                      <div className="muted">By {ev.actorName}{ev.targetName ? ` → ${ev.targetName}` : ''}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
