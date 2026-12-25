import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { getToken } from './lib/api';
import { ActivityLogsPage } from './pages/ActivityLogsPage';
import { DashboardPage } from './pages/DashboardPage';
import { HotspotActivePage } from './pages/HotspotActivePage';
import { HotspotProfilesPage } from './pages/HotspotProfilesPage';
import { HotspotUsersPage } from './pages/HotspotUsersPage';
import { LoginPage } from './pages/LoginPage';
import { NetworkToolsPage } from './pages/NetworkToolsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { OltPage } from './pages/OltPage';
import { PlatformSaasPage } from './pages/PlatformSaasPage';
import { PppPage } from './pages/PppPage';
import { AutoIsolirPage } from './pages/AutoIsolirPage';
import { FinancePage } from './pages/FinancePage';
import { FinanceMasterPage } from './pages/FinanceMasterPage';
import { PublicStatusPage } from './pages/PublicStatusPage';
import { QuickPrintPage } from './pages/QuickPrintPage';
import { RbacPage } from './pages/RbacPage';
import { RegisterPage } from './pages/RegisterPage';
import { ReportsPage } from './pages/ReportsPage';
import { SessionsPage } from './pages/SessionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SubscriptionPage } from './pages/SubscriptionPage';
import { VlanPage } from './pages/VlanPage';
import { VoucherBatchesPage } from './pages/VoucherBatchesPage';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (!getToken()) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/status-check" element={<PublicStatusPage />} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="/sessions" replace />} />
          <Route path="sessions" element={<SessionsPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="finance/master" element={<FinanceMasterPage />} />
          <Route path="olts" element={<OltPage />} />
          <Route path="vlans" element={<VlanPage />} />
          <Route path="rbac" element={<RbacPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="activity-logs" element={<ActivityLogsPage />} />
          <Route path="platform/saas" element={<PlatformSaasPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="r/:routerId/dashboard" element={<DashboardPage />} />
          <Route path="r/:routerId/users" element={<HotspotUsersPage />} />
          <Route path="r/:routerId/profiles" element={<HotspotProfilesPage />} />
          <Route path="r/:routerId/quick-print" element={<QuickPrintPage />} />
          <Route path="r/:routerId/vouchers" element={<VoucherBatchesPage />} />
          <Route path="r/:routerId/active" element={<HotspotActivePage />} />
          <Route path="r/:routerId/ppp" element={<PppPage />} />
          <Route path="r/:routerId/olts" element={<OltPage />} />
          <Route path="r/:routerId/vlans" element={<VlanPage />} />
          <Route path="r/:routerId/auto-isolir" element={<AutoIsolirPage />} />
          <Route path="r/:routerId/finance" element={<FinancePage />} />
          <Route path="r/:routerId/network" element={<NetworkToolsPage />} />
          <Route path="r/:routerId/reports" element={<ReportsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
