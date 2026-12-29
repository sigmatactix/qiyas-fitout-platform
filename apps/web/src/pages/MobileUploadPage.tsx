import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Camera, CheckCircle2, ImagePlus } from 'lucide-react';
import { formatDateTimeDubai } from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { Badge, Card, ErrorState, Field, Input, LoadingState, Select } from '../components/ui';

interface UploadContext {
  project: { id: string; code: string; title: string; clientName: string };
  zones: Array<{ id: string; name: string; floorLabel: string }>;
  items: Array<{ id: string; title: string; zoneId: string }>;
  expiresAt: string;
  uploadsCount: number;
}

export function MobileUploadPage() {
  const { token } = useParams<{ token: string }>();
  const [ctx, setCtx] = useState<UploadContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [photoRole, setPhotoRole] = useState('existing');
  const [surveyItemId, setSurveyItemId] = useState('');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded] = useState<Array<{ name: string; preview: string }>>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<UploadContext>(`/api/v1/photo-upload/${token}`);
      setCtx(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This upload link is invalid or expired.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !token) return;
    setUploading(true);
    setUploadError(null);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('photoRole', photoRole);
        fd.append('caption', caption);
        if (surveyItemId) fd.append('surveyItemId', surveyItemId);
        const res = await fetch(`/api/v1/photo-upload/${token}`, { method: 'POST', body: fd });
        const json = (await res.json()) as { ok: boolean; error?: { message: string }; data?: { uploadsCount: number } };
        if (!res.ok || !json.ok) {
          throw new Error(json.error?.message || 'Upload failed. Allow camera/photos permission and try again.');
        }
        const preview = URL.createObjectURL(file);
        setUploaded((prev) => [{ name: file.name, preview }, ...prev]);
        setCtx((prev) => (prev ? { ...prev, uploadsCount: json.data?.uploadsCount ?? prev.uploadsCount + 1 } : prev));
      }
      setCaption('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-canvas)', padding: 16 }}>
      <div style={{ maxWidth: 480, margin: '0 auto' }} className="stack">
        <div className="row-between">
          <div className="inline-group">
            <span className="brand-square">Q</span>
            <strong>Qiyas site capture</strong>
          </div>
          {ctx ? <Badge tone="success">{ctx.uploadsCount} uploaded</Badge> : null}
        </div>

        {loading ? <LoadingState label="Validating upload link…" /> : null}
        {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

        {!loading && !error && ctx ? (
          <>
            <Card compact>
              <div className="muted">{ctx.project.code} · {ctx.project.clientName}</div>
              <h1 style={{ margin: '4px 0 6px', fontSize: 18, fontWeight: 600 }}>{ctx.project.title}</h1>
              <div className="muted">Link expires {formatDateTimeDubai(ctx.expiresAt)}. Photos attach directly to the live site survey.</div>
            </Card>

            <Card>
              <div className="stack">
                <Field label="Photo role" htmlFor="mu-role">
                  <Select id="mu-role" value={photoRole} onChange={(e) => setPhotoRole(e.target.value)}>
                    <option value="existing">Existing site condition</option>
                    <option value="proposed">Proposed finish / sample</option>
                    <option value="reference">Reference inspiration</option>
                  </Select>
                </Field>
                {ctx.items.length > 0 ? (
                  <Field label="Tag to scope item (optional)" htmlFor="mu-item">
                    <Select id="mu-item" value={surveyItemId} onChange={(e) => setSurveyItemId(e.target.value)}>
                      <option value="">General project photo</option>
                      {ctx.items.map((it) => (
                        <option key={it.id} value={it.id}>{it.title}</option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
                <Field label="Short note / caption (optional)" htmlFor="mu-cap">
                  <Input id="mu-cap" placeholder="e.g. Existing ceiling plenum / DB wall" value={caption} onChange={(e) => setCaption(e.target.value)} />
                </Field>

                {uploadError ? (
                  <div className="alert-banner alert-danger" role="alert"><span>{uploadError}</span></div>
                ) : null}

                <label
                  className="btn btn-primary"
                  style={{ minHeight: 52, fontSize: 15, cursor: uploading ? 'wait' : 'pointer' }}
                >
                  <Camera size={18} aria-hidden="true" />
                  {uploading ? 'Uploading…' : 'Take photo with camera'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    disabled={uploading}
                    onChange={(e) => {
                      void handleFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>

                <label
                  className="btn btn-secondary"
                  style={{ minHeight: 48, fontSize: 15, cursor: uploading ? 'wait' : 'pointer' }}
                >
                  <ImagePlus size={18} aria-hidden="true" />
                  Choose from phone gallery
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    disabled={uploading}
                    onChange={(e) => {
                      void handleFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>

                <p className="muted" style={{ margin: 0 }}>
                  Tip: Allow camera or photo library access when prompted by your browser. Images upload securely over the encrypted token link without logging in.
                </p>
              </div>
            </Card>

            {uploaded.length > 0 ? (
              <Card compact>
                <div className="inline-group" style={{ marginBottom: 8 }}>
                  <CheckCircle2 size={16} style={{ color: 'var(--success)' }} aria-hidden="true" />
                  <strong>Uploaded this session</strong>
                </div>
                <div className="photo-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                  {uploaded.map((u, idx) => (
                    <div key={`${u.name}-${idx}`} className="photo-card">
                      <div className="photo-frame" style={{ height: 110 }}>
                        <img src={u.preview} alt={u.name} />
                      </div>
                      <div className="photo-meta">
                        <span className="muted" style={{ wordBreak: 'break-all' }}>{u.name}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
