import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { TRADE_LABELS, formatAed, formatDateDubai, formatDateTimeDubai, formatNumber, type FitOutTrade } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { Badge, Button, Card, ErrorState, Field, Input, LoadingState, SegmentedControl, Textarea } from '../components/ui';

interface PublicProposal {
  tenant: { companyName: string; trn: string; phone: string; email: string };
  project: { title: string; clientName: string; areaSqm: number };
  quote: {
    quoteNumber: string;
    revision: number;
    title: string;
    createdAt: string;
    validityDays: number;
    taxableAmountExVatAed: number;
    vatTotalAed: number;
    grandTotalInclVatAed: number;
    laymanIntro: string;
    exclusions: string;
    paymentTermsSummary: string;
  };
  lines: Array<{
    id: string;
    zoneName: string;
    trade: string;
    costCode: string;
    title: string;
    technicalSpec: string;
    laymanDescription: string;
    unit: string;
    netQty: number;
    unitRateExVatAed: number;
    lineSubtotalExVatAed: number;
    lineVatAed: number;
  }>;
  photos: Array<{
    id: string;
    url: string;
    quoteLineId: string | null;
    photoRole: string;
    caption: string;
    isConceptIllustrative: boolean;
  }>;
  share: {
    viewMode: 'both' | 'layman' | 'technical';
    expiresAt: string;
    acknowledgedAt: string | null;
    signerName: string | null;
    documentHash: string;
  };
}

export function PublicSharePage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicProposal | null>(null);
  const [view, setView] = useState<'layman' | 'technical'>('layman');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [signerName, setSignerName] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [signerCompany, setSignerCompany] = useState('');
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [ackMsg, setAckMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<PublicProposal>(`/api/v1/share/${token}`);
      setData(res);
      setView(res.share.viewMode === 'technical' ? 'technical' : 'layman');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Proposal link could not be opened.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAck = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !consent) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/v1/share/${token}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({ signerName, signerEmail, signerCompany, notes, consentAccepted: true }),
      });
      setAckMsg('Acknowledgement recorded with SHA-256 document hash and timestamp.');
      await load();
    } catch (err) {
      setAckMsg(err instanceof Error ? err.message : 'Unable to submit acknowledgement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 980, margin: '0 auto', padding: '24px 16px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {loading ? <LoadingState label="Loading proposal…" /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && data ? (
        <>
          <div className="proposal-sheet">
            <div className="proposal-banner">
              <div>
                <div style={{ color: 'var(--accent)', fontWeight: 600 }}>{data.tenant.companyName}</div>
                <h1 style={{ margin: '4px 0', fontSize: 24 }}>{data.quote.title}</h1>
                <div className="muted">
                  For {data.project.clientName} · Issued {formatDateDubai(data.quote.createdAt)} · Link expires {formatDateTimeDubai(data.share.expiresAt)}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: 600 }}>{data.quote.quoteNumber} Rev {data.quote.revision}</div>
                <Badge tone="neutral">{formatAed(data.quote.grandTotalInclVatAed)} incl. VAT</Badge>
              </div>
            </div>

            {data.share.viewMode === 'both' ? (
              <div>
                <SegmentedControl
                  value={view}
                  onChange={setView}
                  ariaLabel="Proposal presentation mode"
                  options={[
                    { value: 'layman', label: 'Client summary' },
                    { value: 'technical', label: 'Technical BOQ' },
                  ]}
                />
              </div>
            ) : null}

            {view === 'layman' ? (
              <div className="stack">
                <p style={{ margin: 0 }}>{data.quote.laymanIntro}</p>
                {data.lines.map((ln) => {
                  const photos = data.photos.filter((p) => p.quoteLineId === ln.id);
                  return (
                    <div key={ln.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 12 }}>
                      <div className="row-between">
                        <strong>{ln.title}</strong>
                        <span className="tabular" style={{ fontWeight: 600 }}>{formatAed(ln.lineSubtotalExVatAed)}</span>
                      </div>
                      <div className="muted" style={{ marginTop: 4 }}>{ln.laymanDescription || ln.technicalSpec}</div>
                      {photos.length > 0 ? (
                        <div className="photo-grid" style={{ marginTop: 10 }}>
                          {photos.map((ph) => (
                            <div key={ph.id} className="photo-card">
                              <div className="photo-frame" style={{ height: 130 }}>
                                <img src={ph.url} alt={ph.caption || ph.photoRole} />
                                {ph.isConceptIllustrative ? (
                                  <span className="photo-watermark">Illustrative — Not for Construction</span>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Cost code</th>
                      <th>Specification</th>
                      <th className="num">Qty</th>
                      <th>Unit</th>
                      <th className="num">Rate ex. VAT</th>
                      <th className="num">Amount ex. VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lines.map((ln) => (
                      <tr key={ln.id}>
                        <td><strong>{ln.costCode}</strong><div className="muted">{TRADE_LABELS[ln.trade as FitOutTrade] ?? ln.trade}</div></td>
                        <td><strong>{ln.title}</strong><div className="muted">{ln.technicalSpec}</div></td>
                        <td className="num">{formatNumber(ln.netQty, 2)}</td>
                        <td>{ln.unit}</td>
                        <td className="num">{formatAed(ln.unitRateExVatAed)}</td>
                        <td className="num">{formatAed(ln.lineSubtotalExVatAed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={{ border: '1.5px solid var(--accent)', borderRadius: 'var(--radius-md)', padding: 14, maxWidth: 380, marginLeft: 'auto', width: '100%' }}>
              <div className="row-between"><span className="muted">Taxable total ex. VAT</span><span className="tabular">{formatAed(data.quote.taxableAmountExVatAed)}</span></div>
              <div className="row-between" style={{ marginTop: 4 }}><span className="muted">UAE VAT (5%)</span><span className="tabular">{formatAed(data.quote.vatTotalAed)}</span></div>
              <div className="row-between" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)', fontWeight: 700, color: 'var(--accent)', fontSize: 17 }}>
                <span>Total incl. VAT</span>
                <span className="tabular">{formatAed(data.quote.grandTotalInclVatAed)}</span>
              </div>
            </div>
          </div>

          <Card>
            <h2 className="card-title" style={{ marginBottom: 8 }}>Digital acknowledgement</h2>
            <p className="card-subtitle" style={{ marginBottom: 14 }}>
              Proposal reference hash: <code>{data.share.documentHash.slice(0, 20)}</code>
            </p>
            {ackMsg ? <div className="alert-banner alert-success" style={{ marginBottom: 12 }}><span>{ackMsg}</span></div> : null}
            {data.share.acknowledgedAt ? (
              <div className="alert-banner alert-success">
                <span>Acknowledged by {data.share.signerName} on {formatDateTimeDubai(data.share.acknowledgedAt)}.</span>
              </div>
            ) : (
              <form onSubmit={(e) => void handleAck(e)} className="form-grid">
                <Field label="Full name">
                  <Input required value={signerName} onChange={(e) => setSignerName(e.target.value)} />
                </Field>
                <Field label="Work email">
                  <Input type="email" required value={signerEmail} onChange={(e) => setSignerEmail(e.target.value)} />
                </Field>
                <Field label="Company name" spanFull>
                  <Input value={signerCompany} onChange={(e) => setSignerCompany(e.target.value)} />
                </Field>
                <Field label="Comments (optional)" spanFull>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
                <div className="form-span-full">
                  <label className="checkbox-row">
                    <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    I acknowledge receipt of this proposal revision and consent to recording my timestamped confirmation.
                  </label>
                </div>
                <div className="form-span-full">
                  <Button type="submit" variant="primary" disabled={submitting || !consent}>
                    {submitting ? 'Recording…' : 'Acknowledge proposal'}
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
