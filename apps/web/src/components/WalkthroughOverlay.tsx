import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Modal } from './ui';

const STEPS = [
  {
    title: 'Welcome to your fit-out workspace',
    body: 'Every interior/fit-out company operates in an isolated workspace with its own offices, raw-material warehouses, plants, rates, approvals, and UAE TRN settings.',
    route: '/',
  },
  {
    title: 'Site surveys & offline capture',
    body: 'Field engineers capture rooms, dimensions, and site photos on mobile—even offline. Laya classifies trades and flags DM, DCD/Hassantuk, and DEWA permits automatically.',
    route: '/projects',
  },
  {
    title: 'Dual-level proposals & internal margins',
    body: 'Generate synchronized Layman visual proposals and Technical BOQ tender packs from one source of truth. Costs and margins remain hidden from engineers and clients.',
    route: '/quotes',
  },
  {
    title: 'Employee access levels (15 roles)',
    body: 'Assign granular access across owners, MDs, branch managers, QS, procurement, storekeepers, plant managers, site engineers, supervisors, accounts, HR, partners, and clients.',
    route: '/team',
  },
  {
    title: 'Channel connectors hub',
    body: 'Wire Google Drive, Gmail, Microsoft 365, Telegram, WhatsApp Business (TDRA opt-in only), accounting ERPs, and Peppol PINT-AE e-invoicing with encrypted secrets.',
    route: '/connectors',
  },
  {
    title: 'Job-dedicated chat & AI assistant',
    body: 'Every job has its own team channel and an RBAC-gated confidential commercial channel. Tag @Qiyas for grounded scope, permit, or authorized margin summaries.',
    route: '/chat',
  },
];

export function WalkthroughOverlay({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [step, setStep] = useState(0);
  const current = STEPS[step]!;

  const goStep = (next: number) => {
    setStep(next);
    navigate(STEPS[next]!.route);
  };

  const finish = async () => {
    try {
      await apiRequest('/api/v1/onboarding', {
        method: 'PATCH',
        body: JSON.stringify({ walkthroughCompleted: true }),
      });
      await refresh();
    } catch {
      // Allow closing gracefully even if offline
    }
    onClose();
  };

  return (
    <Modal title={`Workspace walkthrough (${step + 1}/${STEPS.length})`} onClose={onClose}>
      <div className="stack">
        <div style={{ display: 'flex', gap: 4 }}>
          {STEPS.map((_, idx) => (
            <div
              key={idx}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 2,
                background: idx <= step ? 'var(--accent)' : 'var(--border)',
              }}
            />
          ))}
        </div>
        <h3 style={{ margin: '6px 0 0', fontSize: 18 }}>{current.title}</h3>
        <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 14 }}>{current.body}</p>
        <div className="row-between" style={{ marginTop: 10 }}>
          <Button variant="ghost" size="sm" onClick={() => void finish()}>
            Skip guide
          </Button>
          <div className="inline-group">
            <Button size="sm" disabled={step === 0} onClick={() => goStep(step - 1)}>
              Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button variant="primary" size="sm" onClick={() => goStep(step + 1)}>
                Next
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => void finish()}>
                Finish walkthrough
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
