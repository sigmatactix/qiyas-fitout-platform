import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  PERMISSION_LABELS,
  ROLE_DEFAULT_SCOPE,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  SCOPE_LABELS,
  USER_ROLES,
  type AccessScope,
  type RolePermissions,
  type UserRole,
} from '@qiyas/shared';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  SegmentedControl,
  Select,
} from '../components/ui';

interface TeamMember {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  accessScope: AccessScope;
  assignedBranchIds: string[];
  isActive: boolean;
}

interface BranchRow {
  id: string;
  name: string;
  kind: string;
  emirate: string;
}

const MATRIX_PERMS: Array<keyof RolePermissions> = [
  'canManageTenant',
  'canManageBranches',
  'canManageConnectors',
  'canEditSurvey',
  'canEditDrawings',
  'canEditQuotePricing',
  'canViewInternalMargins',
  'canApproveMargins',
  'canManageInventory',
  'canManagePOs',
  'canManageProduction',
  'canManageBilling',
  'canChatInternal',
  'canChatConfidential',
  'canUseAiAgent',
];

export function TeamPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'members' | 'matrix'>('members');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    role: 'site_engineer' as UserRole,
    accessScope: 'assigned_projects' as AccessScope,
    password: '',
  });

  const canManage = can('canManageTenant');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const b = await apiRequest<BranchRow[]>('/api/v1/branches');
      setBranches(b);
      if (canManage) {
        setMembers(await apiRequest<TeamMember[]>('/api/v1/team'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load team access data.');
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/team', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setShowInvite(false);
      setForm({ fullName: '', email: '', role: 'site_engineer', accessScope: 'assigned_projects', password: '' });
      setNotice('Employee account created.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not invite employee.');
    }
  };

  const handleRoleChange = async (memberId: string, role: UserRole) => {
    await apiRequest(`/api/v1/team/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role, accessScope: ROLE_DEFAULT_SCOPE[role] }),
    });
    setNotice('Access level updated.');
    await load();
  };

  const handleScopeChange = async (memberId: string, accessScope: AccessScope) => {
    await apiRequest(`/api/v1/team/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ accessScope }),
    });
    setNotice('Branch/project scope updated.');
    await load();
  };

  return (
    <AppShell
      title="Team & access levels"
      actions={
        canManage ? (
          <Button variant="primary" onClick={() => setShowInvite(true)}>Add employee</Button>
        ) : null
      }
    >
      {notice ? (
        <div className="alert-banner alert-info">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}

      <Card compact>
        <div className="row-between">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            ariaLabel="Team view"
            options={[
              { value: 'members', label: 'Employees' },
              { value: 'matrix', label: '15-role access matrix' },
            ]}
          />
          <span className="muted">{branches.length} office / warehouse / plant locations configured</span>
        </div>
      </Card>

      {loading ? <LoadingState /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!loading && !error && tab === 'members' ? (
        <Card>
          {!canManage ? (
            <p className="muted" style={{ margin: 0 }}>
              Only Owner / Partner, Managing Director, or HR / Admin accounts can manage employees. You can still review the 15-role access matrix tab.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role</th>
                    <th>Data scope</th>
                    <th>Confidential chat / margins</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{m.fullName}</div>
                        <div className="muted">{m.email}</div>
                      </td>
                      <td>
                        <Select
                          value={m.role}
                          onChange={(e) => void handleRoleChange(m.id, e.target.value as UserRole)}
                          style={{ minWidth: 190 }}
                        >
                          {USER_ROLES.map((r) => (
                            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                          ))}
                        </Select>
                      </td>
                      <td>
                        <Select
                          value={m.accessScope}
                          onChange={(e) => void handleScopeChange(m.id, e.target.value as AccessScope)}
                          style={{ minWidth: 170 }}
                        >
                          {(Object.keys(SCOPE_LABELS) as AccessScope[]).map((s) => (
                            <option key={s} value={s}>{SCOPE_LABELS[s]}</option>
                          ))}
                        </Select>
                      </td>
                      <td>
                        <Badge tone={ROLE_PERMISSIONS[m.role]?.canViewInternalMargins ? 'warn' : 'neutral'}>
                          {ROLE_PERMISSIONS[m.role]?.canViewInternalMargins ? 'Allowed' : 'Hidden'}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={m.isActive ? 'success' : 'danger'}>
                          {m.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {!loading && !error && tab === 'matrix' ? (
        <Card>
          <div className="card-header">
            <div>
              <h2 className="card-title">Complete employee RBAC & scope matrix</h2>
              <p className="card-subtitle">
                API responses and the Job AI Agent enforce these exact flags server-side before returning any record.
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Default scope</th>
                  {MATRIX_PERMS.map((p) => (
                    <th key={p} style={{ fontSize: 11 }}>{PERMISSION_LABELS[p]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {USER_ROLES.map((r) => (
                  <tr key={r}>
                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{ROLE_LABELS[r]}</td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{SCOPE_LABELS[ROLE_DEFAULT_SCOPE[r]]}</td>
                    {MATRIX_PERMS.map((p) => (
                      <td key={p} style={{ textAlign: 'center' }}>
                        {ROLE_PERMISSIONS[r][p] ? (
                          <Badge tone="success">Yes</Badge>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {showInvite ? (
        <Modal title="Add employee" onClose={() => setShowInvite(false)}>
          <form onSubmit={(e) => void handleInvite(e)} className="form-grid">
            <Field label="Full name / role title">
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label="Work email">
              <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Role">
              <Select
                value={form.role}
                onChange={(e) => {
                  const nextRole = e.target.value as UserRole;
                  setForm({ ...form, role: nextRole, accessScope: ROLE_DEFAULT_SCOPE[nextRole] });
                }}
              >
                {USER_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Access scope">
              <Select
                value={form.accessScope}
                onChange={(e) => setForm({ ...form, accessScope: e.target.value as AccessScope })}
              >
                {(Object.keys(SCOPE_LABELS) as AccessScope[]).map((s) => (
                  <option key={s} value={s}>{SCOPE_LABELS[s]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Temporary password (min 8 chars)" spanFull>
              <Input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <div className="form-span-full inline-group" style={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setShowInvite(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Create account</Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </AppShell>
  );
}
