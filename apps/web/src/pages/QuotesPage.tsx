import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EMIRATE_LABELS, formatAed, formatDateDubai, formatPercent, type Emirate } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import { Button, Card, EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/ui';

interface QuoteRow {
  id: string;
  projectId: string;
  projectTitle: string;
  clientName: string;
  emirate: string;
  quoteNumber: string;
  revision: number;
  title: string;
  status: string;
  taxableAmountExVatAed: number;
  vatTotalAed: number;
  grandTotalInclVatAed: number;
  grossMarginPct?: number;
  updatedAt: string;
}

export function QuotesPage() {
  const { can } = useAuth();
  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setQuotes(await apiRequest<QuoteRow[]>('/api/v1/quotes'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load quotations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = filter === 'all' ? quotes : quotes.filter((q) => q.status === filter);
  const showMargin = can('canViewInternalMargins');

  return (
    <AppShell
      title="Quotes & proposals"
      actions={
        <div className="chip-row">
          {(['all', 'draft', 'pending_approval', 'approved', 'sent'] as const).map((s) => (
            <button
              key={s}
              type="button"
              className={`chip-btn ${filter === s ? 'active' : ''}`}
              onClick={() => setFilter(s)}
            >
              {({ all: 'All', draft: 'Draft', pending_approval: 'Pending approval', approved: 'Approved', sent: 'Sent' })[s]}
            </button>
          ))}
        </div>
      }
    >
      <Card>
        {loading ? <LoadingState /> : null}
        {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
        {!loading && !error && filtered.length === 0 ? (
          <EmptyState
            title="No quotations found"
            description="Open a project survey and click Generate quotation to build a dual-level proposal."
            action={
              <Link to="/projects">
                <Button variant="primary">Open projects</Button>
              </Link>
            }
          />
        ) : null}
        {!loading && !error && filtered.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Quote</th>
                  <th>Client / emirate</th>
                  <th className="num">Ex. VAT</th>
                  <th className="num">Incl. VAT (5%)</th>
                  {showMargin ? <th className="num">Gross margin</th> : null}
                  <th>Status</th>
                  <th>Updated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((q) => (
                  <tr key={q.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{q.quoteNumber} Rev {q.revision}</div>
                      <div className="muted">{q.title}</div>
                    </td>
                    <td>
                      <div>{q.clientName}</div>
                      <div className="muted">{EMIRATE_LABELS[q.emirate as Emirate] ?? q.emirate}</div>
                    </td>
                    <td className="num">{formatAed(q.taxableAmountExVatAed)}</td>
                    <td className="num">{formatAed(q.grandTotalInclVatAed)}</td>
                    {showMargin ? (
                      <td className="num">{q.grossMarginPct !== undefined ? formatPercent(q.grossMarginPct) : '—'}</td>
                    ) : null}
                    <td><StatusBadge status={q.status} /></td>
                    <td className="muted">{formatDateDubai(q.updatedAt)}</td>
                    <td className="num">
                      <Link to={`/quotes/${q.id}`}>
                        <Button size="sm" variant="primary">Open</Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </AppShell>
  );
}
