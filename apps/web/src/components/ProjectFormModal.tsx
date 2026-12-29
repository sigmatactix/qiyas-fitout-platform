import { useEffect, useState, type FormEvent } from 'react';
import {
  ASSET_CLASS_LABELS,
  BASE_BUILD_LABELS,
  EMIRATE_LABELS,
  FINISH_TIER_LABELS,
  JURISDICTION_LABELS,
  ROLE_LABELS,
  type AssetClass,
  type AuthorityJurisdiction,
  type BaseBuildCondition,
  type Emirate,
  type FinishTier,
  type UserRole,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

export interface EditableProject {
  id: string;
  code?: string;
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
  areaSqm?: number;
  isMallUnit?: boolean;
  referralSource?: string;
  status?: string;
  accountableUserId?: string | null;
  notes?: string;
}

interface DirectoryUser {
  id: string;
  fullName: string;
  role: string;
}

export function ProjectFormModal({
  mode,
  initial,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  initial?: EditableProject;
  onClose: () => void;
  onSaved: (saved: { id: string }) => void | Promise<void>;
}) {
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: initial?.title ?? '',
    clientName: initial?.clientName ?? '',
    clientContactName: initial?.clientContactName ?? '',
    clientEmail: initial?.clientEmail ?? '',
    clientPhone: initial?.clientPhone ?? '',
    locationAddress: initial?.locationAddress ?? '',
    emirate: (initial?.emirate ?? 'dubai') as Emirate,
    jurisdiction: (initial?.jurisdiction ?? 'dm') as AuthorityJurisdiction,
    assetClass: (initial?.assetClass ?? 'office') as AssetClass,
    finishTier: (initial?.finishTier ?? 'mid') as FinishTier,
    baseBuild: (initial?.baseBuild ?? 'shell_and_core') as BaseBuildCondition,
    areaValue: String(initial?.areaValue ?? initial?.areaSqm ?? 200),
    areaUnit: (initial?.areaUnit === 'sqft' ? 'sqft' : 'sqm') as 'sqm' | 'sqft',
    isMallUnit: Boolean(initial?.isMallUnit),
    referralSource: initial?.referralSource ?? '',
    status: initial?.status ?? 'survey',
    accountableUserId: initial?.accountableUserId ?? '',
    notes: initial?.notes ?? '',
  });

  useEffect(() => {
    void apiRequest<DirectoryUser[]>('/api/v1/team/directory')
      .then((rows) => setDirectory(rows))
      .catch(() => setDirectory([]));
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        ...form,
        areaValue: Number(form.areaValue) || 0,
        accountableUserId: form.accountableUserId || null,
        ...(mode === 'edit' ? { status: form.status } : {}),
      };
      const saved =
        mode === 'create'
          ? await apiRequest<{ id: string }>('/api/v1/projects', { method: 'POST', body: JSON.stringify(payload) })
          : await apiRequest<{ id: string }>(`/api/v1/projects/${initial!.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      await onSaved(saved);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={mode === 'create' ? 'New fit-out project' : `Edit project — ${initial?.code ?? initial?.title ?? ''}`}
      onClose={onClose}
    >
      {formError ? (
        <div className="alert-banner alert-danger" style={{ marginBottom: 12 }}>
          <span>{formError}</span>
        </div>
      ) : null}
      <form onSubmit={(e) => void handleSubmit(e)} className="form-grid">
        <Field label="Project title" htmlFor="pf-title" spanFull>
          <Input id="pf-title" required placeholder="e.g. Marina retail unit fit-out" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Field label="Client company / owner" htmlFor="pf-client">
          <Input id="pf-client" required value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} />
        </Field>
        <Field label="Contact person" htmlFor="pf-contact">
          <Input id="pf-contact" value={form.clientContactName} onChange={(e) => setForm({ ...form, clientContactName: e.target.value })} />
        </Field>
        <Field label="Client email" htmlFor="pf-email">
          <Input id="pf-email" type="email" value={form.clientEmail} onChange={(e) => setForm({ ...form, clientEmail: e.target.value })} />
        </Field>
        <Field label="Client phone" htmlFor="pf-phone">
          <Input id="pf-phone" value={form.clientPhone} onChange={(e) => setForm({ ...form, clientPhone: e.target.value })} />
        </Field>
        <Field label="Site address" htmlFor="pf-addr" spanFull>
          <Input id="pf-addr" value={form.locationAddress} onChange={(e) => setForm({ ...form, locationAddress: e.target.value })} />
        </Field>
        <Field label="Emirate" htmlFor="pf-emirate">
          <Select id="pf-emirate" value={form.emirate} onChange={(e) => setForm({ ...form, emirate: e.target.value as Emirate })}>
            {Object.entries(EMIRATE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Building authority" htmlFor="pf-jur">
          <Select id="pf-jur" value={form.jurisdiction} onChange={(e) => setForm({ ...form, jurisdiction: e.target.value as AuthorityJurisdiction })}>
            {Object.entries(JURISDICTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Asset class" htmlFor="pf-asset">
          <Select id="pf-asset" value={form.assetClass} onChange={(e) => setForm({ ...form, assetClass: e.target.value as AssetClass })}>
            {Object.entries(ASSET_CLASS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Finish tier" htmlFor="pf-tier">
          <Select id="pf-tier" value={form.finishTier} onChange={(e) => setForm({ ...form, finishTier: e.target.value as FinishTier })}>
            {Object.entries(FINISH_TIER_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Base build condition" htmlFor="pf-base">
          <Select id="pf-base" value={form.baseBuild} onChange={(e) => setForm({ ...form, baseBuild: e.target.value as BaseBuildCondition })}>
            {Object.entries(BASE_BUILD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <div className="form-grid" style={{ gap: 8 }}>
          <Field label="Area" htmlFor="pf-area">
            <Input id="pf-area" type="number" min="0" step="0.1" value={form.areaValue} onChange={(e) => setForm({ ...form, areaValue: e.target.value })} />
          </Field>
          <Field label="Unit" htmlFor="pf-unit">
            <Select id="pf-unit" value={form.areaUnit} onChange={(e) => setForm({ ...form, areaUnit: e.target.value as 'sqm' | 'sqft' })}>
              <option value="sqm">sqm</option>
              <option value="sqft">sqft</option>
            </Select>
          </Field>
        </div>
        <Field label="Accountable owner (for this job)" htmlFor="pf-owner">
          <Select id="pf-owner" value={form.accountableUserId} onChange={(e) => setForm({ ...form, accountableUserId: e.target.value })}>
            <option value="">Unassigned</option>
            {directory.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName} ({ROLE_LABELS[u.role as UserRole] ?? u.role})</option>
            ))}
          </Select>
        </Field>
        {mode === 'edit' ? (
          <Field label="Project status" htmlFor="pf-status">
            <Select id="pf-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="survey">Site survey</option>
              <option value="quoting">Quoting</option>
              <option value="sent">Sent to client</option>
              <option value="won">Awarded</option>
              <option value="lost">Lost</option>
              <option value="archived">Archived</option>
            </Select>
          </Field>
        ) : (
          <Field label="Referral source" htmlFor="pf-ref">
            <Input id="pf-ref" placeholder="Optional design partner / broker" value={form.referralSource} onChange={(e) => setForm({ ...form, referralSource: e.target.value })} />
          </Field>
        )}
        {mode === 'edit' ? (
          <Field label="Referral source" htmlFor="pf-ref-edit">
            <Input id="pf-ref-edit" placeholder="Optional design partner / broker" value={form.referralSource} onChange={(e) => setForm({ ...form, referralSource: e.target.value })} />
          </Field>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 8 }}>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.isMallUnit} onChange={(e) => setForm({ ...form, isMallUnit: e.target.checked })} />
            Mall unit (night-shift / hoarding premium)
          </label>
        </div>
        <Field label="Brief / requirement change notes" htmlFor="pf-notes" spanFull>
          <Textarea id="pf-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
        <div className="form-span-full inline-group" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Saving…' : mode === 'create' ? 'Create project & open survey' : 'Save changes & recalculate score'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
