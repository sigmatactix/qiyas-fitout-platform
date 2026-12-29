import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Boxes,
  BookOpen,
  CheckSquare,
  Compass,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  Library,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Network,
  Plug,
  Receipt,
  Settings,
  ShoppingCart,
  Sun,
  Users,
} from 'lucide-react';
import { ROLE_LABELS } from '@qiyas/shared';
import { useAuth } from '../lib/auth';
import { useTheme, type ColorMode } from '../lib/theme';
import { Badge, Button } from './ui';
import { WalkthroughOverlay } from './WalkthroughOverlay';

export function AppShell({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { user, tenant, laya, logout } = useAuth();
  const { colorMode, setColorMode } = useTheme();
  const navigate = useNavigate();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    document.title = `${title} — Qiyas`;
  }, [title]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="nav-rail" aria-label="Main navigation">
        <NavLink to="/" className="brand-mark">
          <span className="brand-square">Q</span>
          <span>Qiyas</span>
        </NavLink>

        <nav className="nav-group">
          <div className="nav-group-label">Workspace</div>
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <LayoutDashboard size={16} />
            Overview
          </NavLink>
          <NavLink to="/projects" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <FolderKanban size={16} />
            Projects & surveys
          </NavLink>
          <NavLink to="/quotes" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <FileSpreadsheet size={16} />
            Quotes & proposals
          </NavLink>
          <NavLink to="/inventory" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Boxes size={16} />
            Raw materials
          </NavLink>
          <NavLink to="/procurement" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <ShoppingCart size={16} />
            PO & suppliers
          </NavLink>
          <NavLink to="/billing" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Receipt size={16} />
            IPC & invoices
          </NavLink>
          <NavLink to="/chat" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <MessageSquare size={16} />
            Job chat & AI
          </NavLink>

          <div className="nav-group-label">Controls</div>
          <NavLink to="/rates" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Library size={16} />
            Rate library
          </NavLink>
          <NavLink to="/approvals" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <CheckSquare size={16} />
            Approvals
          </NavLink>
          <NavLink to="/team" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Users size={16} />
            Team & access
          </NavLink>
          <NavLink to="/connectors" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Plug size={16} />
            Connectors
          </NavLink>
          <NavLink to="/setup" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Compass size={16} />
            Workspace setup
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Settings size={16} />
            Settings & Laya
          </NavLink>
          <NavLink to="/architecture" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Network size={16} />
            System & stack
          </NavLink>
          <NavLink to="/legend" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <BookOpen size={16} />
            Legend & glossary
          </NavLink>
        </nav>

        <div className="rail-footer">
          {tenant ? (
            <div className="muted" style={{ padding: '0 8px' }}>
              {tenant.companyName}
            </div>
          ) : null}
          {user ? (
            <div className="user-chip">
              <div className="user-chip-name">{user.fullName}</div>
              <div className="user-chip-role">{ROLE_LABELS[user.role]}</div>
            </div>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
            <LogOut size={14} />
            Sign out
          </Button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-title-group">
            <h1 className="page-title">{title}</h1>
            {laya ? (
              <Badge tone={laya.live ? 'success' : 'neutral'}>
                {laya.live ? 'Laya live' : 'Rule fallback'}
              </Badge>
            ) : null}
          </div>
          <div className="topbar-actions">
            <div className="mode-toggle" role="group" aria-label="Color appearance">
              {([
                { id: 'auto' as ColorMode, label: 'Auto', Icon: Monitor },
                { id: 'light' as ColorMode, label: 'Light', Icon: Sun },
                { id: 'dark' as ColorMode, label: 'Dark', Icon: Moon },
              ]).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`mode-btn ${colorMode === id ? 'active' : ''}`}
                  aria-pressed={colorMode === id}
                  aria-label={`${label} appearance`}
                  title={`${label} mode`}
                  onClick={() => setColorMode(id)}
                >
                  <Icon size={13} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" onClick={() => setShowGuide(true)}>
              Guide
            </Button>
            {actions}
          </div>
        </header>

        <main id="main-content" className="page-content" tabIndex={-1}>{children}</main>
      </div>

      {showGuide ? <WalkthroughOverlay onClose={() => setShowGuide(false)} /> : null}

      <nav className="bottom-nav" aria-label="Mobile navigation">
        <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
          <LayoutDashboard size={18} />
          Home
        </NavLink>
        <NavLink to="/projects" className={({ isActive }) => (isActive ? 'active' : '')}>
          <FolderKanban size={18} />
          Surveys
        </NavLink>
        <NavLink to="/quotes" className={({ isActive }) => (isActive ? 'active' : '')}>
          <FileSpreadsheet size={18} />
          Quotes
        </NavLink>
        <NavLink to="/approvals" className={({ isActive }) => (isActive ? 'active' : '')}>
          <CheckSquare size={18} />
          Approvals
        </NavLink>
      </nav>
    </div>
  );
}
