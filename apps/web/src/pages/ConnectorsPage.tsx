import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatDateTimeDubai } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, ErrorState, Field, Input, LoadingState, Modal } from '../components/ui';

interface ConnectorEntry {
  provider: string;
  name: string;
  category: string;
  description: string;
  authType: string;
  complianceNote: string;
  configFields: Array<{ key: string; label: string; placeholder: string; secret?: boolean }>;
  saved: {
    id: string;
    status: string;
    enabled: boolean;
    configPublic: Record<string, string>;
    hasSecret: boolean;
    lastSyncedAt: string | null;
    lastStatusMessage: string;
  } | null;
}

interface SyncLog {
  id: string;
  direction: string;
  status: string;
  summary: string;
  createdAt: string;
}

export function ConnectorsPage() {
  const { can } = useAuth();
  const [catalog, setCatalog] = useState<ConnectorEntry[]>([]);
  const [logs, setLogs] = useState<SyncLog[]>([]);
  const [catFilter, setCatFilter] = useState('All');
  const [editing, setEditing] = useState<ConnectorEntry | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canManage = can('canManageConnectors');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ catalog: ConnectorEntry[]; logs: SyncLog[] }>('/api/v1/connectors');
      setCatalog(res.catalog);
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load connectors.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const categories = ['All', ...Array.from(new Set(catalog.map((c) => c.category)))];
  const visible = catFilter === 'All' ? catalog : catalog.filter((c) => c.category === catFilter);

  const openConfig = (item: ConnectorEntry) => {
    setEditing(item);
    setEnabled(item.saved?.enabled ?? true);
    const next: Record<string, string> = {};
    for (const f of item.configFields) {
      next[f.key] = f.secret ? '' : (item.saved?.configPublic?.[f.key] ?? '');
    }
    setFieldValues(next);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    await apiRequest(`/api/v1/connectors/${editing.provider}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled, config: fieldValues }),
    });
    setEditing(null);
    setNotice(`${editing.name} configuration saved securely (secrets encrypted with AES-256-GCM).`);
    await load();
  };

  const handleTest = async (provider: string) => {
    try {
      const res = await apiRequest<{ status: string; summary: string }>(`/api/v1/connectors/${provider}/test`, {
        method: 'POST',
      });
      setNotice(res.summary);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Connector test failed.');
    }
  };

  return (
    <AppShell title="Channel connectors">
      {notice ? (
        <div className="alert-banner alert-info">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}

      <div className="chip-row">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`chip-btn ${catFilter === cat ? 'active' : ''}`}
            onClick={() => setCatFilter(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error ? (
        <>
          <div className="split-2">
            {visible.map((item) => (
              <Card key={item.provider} compact>
                <div className="row-between">
                  <div>
                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                    <div className="muted">{item.category} / {item.authType}</div>
                  </div>
                  <Badge tone={item.saved?.enabled ? 'accent' : 'neutral'}>
                    {item.saved?.enabled ? 'Configured' : 'Not connected'}
                  </Badge>
                </div>
                <p style={{ fontSize: 13, color: 'var(--ink-secondary)', margin: '8px 0' }}>
                  {item.description}
                </p>
                <div className="muted" style={{ marginBottom: 10 }}>
                  Compliance: {item.complianceNote}
                </div>
                {item.saved?.lastStatusMessage ? (
                  <div className="muted" style={{ marginBottom: 10, padding: '6px 8px', background: 'var(--bg-canvas)', borderRadius: 'var(--radius-sm)' }}>
                    {item.saved.lastStatusMessage}
                  </div>
                ) : null}
                {canManage ? (
                  <div className="inline-group">
                    <Button size="sm" variant="primary" onClick={() => openConfig(item)}>
                      {item.saved ? 'Edit config' : 'Configure'}
                    </Button>
                    {item.saved ? (
                      <Button size="sm" onClick={() => void handleTest(item.provider)}>
                        Run dry-run test
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <span className="muted">Owner / MD access required to edit</span>
                )}
              </Card>
            ))}
          </div>

          <Card>
            <h2 className="card-title" style={{ marginBottom: 10 }}>Recent connector checks & sync logs</h2>
            {logs.length === 0 ? (
              <div className="muted">No connector sync or validation runs recorded yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>Summary</th>
                      <th>Time (Dubai)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td><Badge tone={l.status === 'dry_run_ok' ? 'success' : 'warn'}>{l.status}</Badge></td>
                        <td>{l.summary}</td>
                        <td className="muted">{formatDateTimeDubai(l.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}

      {editing ? (
        <Modal title={`Configure ${editing.name}`} onClose={() => setEditing(null)}>
          <form onSubmit={(e) => void handleSave(e)} className="stack">
            <div className="muted">{editing.complianceNote}</div>
            {editing.configFields.map((f) => (
              <Field key={f.key} label={f.secret && editing.saved?.hasSecret ? `${f.label} (saved — leave blank to keep)` : f.label}>
                <Input
                  type={f.secret ? 'password' : 'text'}
                  placeholder={f.placeholder}
                  value={fieldValues[f.key] ?? ''}
                  onChange={(e) => setFieldValues({ ...fieldValues, [f.key]: e.target.value })}
                />
              </Field>
            ))}
            <label className="checkbox-row">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Enable connector in workspace
            </label>
            <div className="inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Save encrypted config</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
