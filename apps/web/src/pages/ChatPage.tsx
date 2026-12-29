import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bot, Lock, Send } from 'lucide-react';
import { ROLE_LABELS, formatDateTimeDubai, type UserRole } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState } from '../components/ui';

interface ChannelRow {
  id: string;
  name: string;
  kind: string;
  projectId: string | null;
  isConfidential: boolean;
}

interface MessageRow {
  id: string;
  senderLabel: string;
  senderRole: string;
  isAiAgent: boolean;
  body: string;
  createdAt: string;
  aiMetadata?: {
    intent?: string;
    engine?: string;
    confidence?: number;
    deniedDueToRbac?: boolean;
    suggestedActions?: Array<{ label: string; to: string }>;
  } | null;
}

export function ChatPage() {
  const { can } = useAuth();
  const [params] = useSearchParams();
  const initialProjectId = params.get('projectId') ?? '';

  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [draft, setDraft] = useState('');
  const [askAi, setAskAi] = useState(false);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadChannels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (initialProjectId) {
        await apiRequest(`/api/v1/projects/${initialProjectId}/chat/ensure`, { method: 'POST' });
      }
      const list = await apiRequest<ChannelRow[]>('/api/v1/chat/channels');
      setChannels(list);
      const preferred = initialProjectId
        ? list.find((c) => c.projectId === initialProjectId && !c.isConfidential)
        : list[0];
      setActiveId((prev) => prev || preferred?.id || list[0]?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load job chat channels.');
    } finally {
      setLoading(false);
    }
  }, [initialProjectId]);

  const loadMessages = useCallback(async (chId: string) => {
    if (!chId) return;
    try {
      setMessages(await apiRequest<MessageRow[]>(`/api/v1/chat/channels/${chId}/messages`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load messages.');
    }
  }, []);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  useEffect(() => {
    if (activeId) void loadMessages(activeId);
  }, [activeId, loadMessages]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeId || !draft.trim()) return;
    setSending(true);
    try {
      await apiRequest(`/api/v1/chat/channels/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim(), invokeAi: askAi }),
      });
      setDraft('');
      await loadMessages(activeId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const activeChannel = channels.find((c) => c.id === activeId);

  return (
    <AppShell title="Job chat & AI agent">
      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void loadChannels()} /> : null}

      {!loading && !error ? (
        <div className="chat-layout">
          <Card compact>
            <h2 className="card-title" style={{ marginBottom: 10 }}>Channels</h2>
            <div className="stack" style={{ gap: 4 }}>
              {channels.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveId(ch.id)}
                  className={`nav-link ${activeId === ch.id ? 'active' : ''}`}
                  style={{ width: '100%', textAlign: 'left', border: 0, cursor: 'pointer' }}
                >
                  {ch.isConfidential ? <Lock size={14} /> : null}
                  <span># {ch.name}</span>
                </button>
              ))}
            </div>
            <div className="muted" style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              Confidential commercial channels and AI cost lookups are strictly filtered by your role permissions.
            </div>
          </Card>

          <Card className="chat-pane">
            {!activeChannel ? (
              <EmptyState title="Select a channel" description="Choose a project or company channel to message teammates or ask @Qiyas." />
            ) : (
              <>
                <div className="row-between" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10, marginBottom: 12 }}>
                  <div className="inline-group">
                    {activeChannel.isConfidential ? <Lock size={15} /> : null}
                    <strong style={{ fontSize: 15 }}># {activeChannel.name}</strong>
                    {activeChannel.isConfidential ? (
                      <Badge tone="warn">Confidential</Badge>
                    ) : (
                      <Badge tone="neutral">{activeChannel.kind.replace('_', ' ')}</Badge>
                    )}
                  </div>
                  {activeChannel.projectId ? (
                    <Link to={`/projects/${activeChannel.projectId}/survey`}>
                      <Button size="sm">Open project survey</Button>
                    </Link>
                  ) : null}
                </div>

                <div className="stack" style={{ flex: 1, overflowY: 'auto', marginBottom: 14, maxHeight: 420 }}>
                  {messages.length === 0 ? (
                    <EmptyState
                      title="No messages yet"
                      description="Post an update for your team or toggle Ask AI Assistant (@Qiyas) for live BOQ, permit, or margin answers."
                    />
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        style={{
                          padding: 12,
                          borderRadius: 'var(--radius-md)',
                          border: m.isAiAgent ? '1px solid #b9dada' : '1px solid var(--border)',
                          background: m.isAiAgent ? 'var(--accent-muted)' : 'var(--bg-canvas)',
                        }}
                      >
                        <div className="row-between" style={{ marginBottom: 4 }}>
                          <div className="inline-group">
                            <strong style={{ fontSize: 13 }}>{m.senderLabel}</strong>
                            <Badge tone={m.isAiAgent ? 'accent' : 'neutral'}>
                              {m.isAiAgent ? 'AI Agent' : (ROLE_LABELS[m.senderRole as UserRole] ?? m.senderRole)}
                            </Badge>
                            {m.aiMetadata?.deniedDueToRbac ? <Badge tone="warn">RBAC filtered</Badge> : null}
                          </div>
                          <span className="muted">{formatDateTimeDubai(m.createdAt)}</span>
                        </div>
                        <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{m.body.replace(/\*\*/g, '')}</div>
                        {m.aiMetadata?.suggestedActions?.length ? (
                          <div className="inline-group" style={{ marginTop: 8 }}>
                            {m.aiMetadata.suggestedActions.map((act) => (
                              <Link key={act.to} to={act.to}>
                                <Button size="sm">{act.label}</Button>
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={(e) => void handleSend(e)} className="stack" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                  <div className="inline-group" style={{ justifyContent: 'space-between' }}>
                    {can('canUseAiAgent') ? (
                      <label className="checkbox-row">
                        <input type="checkbox" checked={askAi} onChange={(e) => setAskAi(e.target.checked)} />
                        <Bot size={14} aria-hidden="true" /> Ask Qiyas AI Agent (or type @Qiyas)
                      </label>
                    ) : <span className="muted">AI Assistant disabled for your role</span>}
                    <span className="muted">RBAC-enforced retrieval</span>
                  </div>
                  <div className="inline-group" style={{ flexWrap: 'nowrap' }}>
                    <Input
                      placeholder={askAi ? 'Ask e.g. "What permits are flagged?" or "Check margin"' : 'Write an update to the job team…'}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                    <Button type="submit" variant="primary" disabled={sending || !draft.trim()}>
                      <Send size={14} /> {sending ? 'Sending…' : 'Send'}
                    </Button>
                  </div>
                </form>
              </>
            )}
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
