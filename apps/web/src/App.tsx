import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { LoadingState } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { SurveyPage } from './pages/SurveyPage';
import { QuotesPage } from './pages/QuotesPage';
import { QuoteWorkbenchPage } from './pages/QuoteWorkbenchPage';
import { RatesPage } from './pages/RatesPage';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { SettingsPage } from './pages/SettingsPage';
import { PublicSharePage } from './pages/PublicSharePage';
import { TeamPage } from './pages/TeamPage';
import { ConnectorsPage } from './pages/ConnectorsPage';
import { WorkspaceSetupPage } from './pages/WorkspaceSetupPage';
import { ChatPage } from './pages/ChatPage';
import { DrawingsPage } from './pages/DrawingsPage';
import { InventoryPage } from './pages/InventoryPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { BillingPage } from './pages/BillingPage';
import { SystemStackPage } from './pages/SystemStackPage';
import { LegendPage } from './pages/LegendPage';
import { MobileUploadPage } from './pages/MobileUploadPage';
import { WalkthroughOverlay } from './components/WalkthroughOverlay';
import { useState, type ReactNode } from 'react';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState label="Checking session…" />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  return (
    <AuthProvider>
      <BrowserRouter>
        {walkthroughOpen ? <WalkthroughOverlay onClose={() => setWalkthroughOpen(false)} /> : null}
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/share/:token" element={<PublicSharePage />} />
          <Route path="/upload/:token" element={<MobileUploadPage />} />
          <Route path="/" element={<RequireAuth><OverviewPage /></RequireAuth>} />
          <Route path="/projects" element={<RequireAuth><ProjectsPage /></RequireAuth>} />
          <Route path="/projects/:id/survey" element={<RequireAuth><SurveyPage /></RequireAuth>} />
          <Route path="/projects/:id/drawings" element={<RequireAuth><DrawingsPage /></RequireAuth>} />
          <Route path="/quotes" element={<RequireAuth><QuotesPage /></RequireAuth>} />
          <Route path="/quotes/:id" element={<RequireAuth><QuoteWorkbenchPage /></RequireAuth>} />
          <Route path="/inventory" element={<RequireAuth><InventoryPage /></RequireAuth>} />
          <Route path="/procurement" element={<RequireAuth><ProcurementPage /></RequireAuth>} />
          <Route path="/billing" element={<RequireAuth><BillingPage /></RequireAuth>} />
          <Route path="/rates" element={<RequireAuth><RatesPage /></RequireAuth>} />
          <Route path="/approvals" element={<RequireAuth><ApprovalsPage /></RequireAuth>} />
          <Route path="/team" element={<RequireAuth><TeamPage /></RequireAuth>} />
          <Route path="/connectors" element={<RequireAuth><ConnectorsPage /></RequireAuth>} />
          <Route path="/setup" element={<RequireAuth><WorkspaceSetupPage onLaunchWalkthrough={() => setWalkthroughOpen(true)} /></RequireAuth>} />
          <Route path="/chat" element={<RequireAuth><ChatPage /></RequireAuth>} />
          <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
          <Route path="/architecture" element={<RequireAuth><SystemStackPage /></RequireAuth>} />
          <Route path="/legend" element={<RequireAuth><LegendPage /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
