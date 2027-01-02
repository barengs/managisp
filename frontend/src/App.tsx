import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { getAccountType, getToken } from './lib/api';
import { ActivityLogsPage } from './pages/ActivityLogsPage';
import { ClientPortalPage } from './pages/ClientPortalPage';
import { DashboardPage } from './pages/DashboardPage';
import { HotspotActivePage } from './pages/HotspotActivePage';
import { HotspotProfilesPage } from './pages/HotspotProfilesPage';
import { HotspotUsersPage } from './pages/HotspotUsersPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { NetworkToolsPage } from './pages/NetworkToolsPage';
import { NocOverviewPage } from './pages/NocOverviewPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { OltPage } from './pages/OltPage';
import { PlatformSaasPage } from './pages/PlatformSaasPage';
import { PppPage } from './pages/PppPage';
import { AutoIsolirPage } from './pages/AutoIsolirPage';
import { FinancePage } from './pages/FinancePage';
import { FinanceMasterPage } from './pages/FinanceMasterPage';
import { FinanceReportsPage } from './pages/FinanceReportsPage';
import { PayrollPage } from './pages/PayrollPage';
import { RegistrationsPage } from './pages/RegistrationsPage';
import { PublicStatusPage } from './pages/PublicStatusPage';
import { QuickPrintPage } from './pages/QuickPrintPage';
import { PrintersPage } from './pages/PrintersPage';
import { RbacPage } from './pages/RbacPage';
import { RegisterPage } from './pages/RegisterPage';
import { ReportsPage } from './pages/ReportsPage';
import { SessionsPage } from './pages/SessionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SubscriptionPage } from './pages/SubscriptionPage';
import { TopologyMapPage } from './pages/TopologyMapPage';
import { VlanPage } from './pages/VlanPage';
import { VoucherBatchesPage } from './pages/VoucherBatchesPage';

const RequireAdminAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (!getToken()) {
    return <Navigate to="/login" replace />;
  }
  if (getAccountType() === 'client') {
    return <Navigate to="/client" replace />;
  }
  return <>{children}</>;
};

const RequireClientAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (!getToken()) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const HomeRoute: React.FC = () => {
  if (getToken()) {
    return <Navigate to={getAccountType() === 'client' ? '/client' : '/noc'} replace />;
  }
  return <LandingPage />;
};

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/status-check" element={<PublicStatusPage />} />
        <Route
          path="/client"
          element={
            <RequireClientAuth>
              <ClientPortalPage />
            </RequireClientAuth>
          }
        />
        <Route
          element={
            <RequireAdminAuth>
              <Layout />
            </RequireAdminAuth>
          }
        >
          <Route path="noc" element={<NocOverviewPage />} />
          <Route path="topology" element={<TopologyMapPage />} />
          <Route path="sessions" element={<SessionsPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="finance/reports" element={<FinanceReportsPage />} />
          <Route path="finance/master" element={<FinanceMasterPage />} />
          <Route path="payroll" element={<PayrollPage />} />
          <Route path="registrations" element={<RegistrationsPage />} />
          <Route path="olts" element={<OltPage />} />
          <Route path="vlans" element={<VlanPage />} />
          <Route path="rbac" element={<RbacPage />} />
          <Route path="printers" element={<PrintersPage />} />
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
          <Route path="r/:routerId/finance/reports" element={<FinanceReportsPage />} />
          <Route path="r/:routerId/network" element={<NetworkToolsPage />} />
          <Route path="r/:routerId/reports" element={<ReportsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
