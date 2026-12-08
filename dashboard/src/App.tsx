import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
import { REFERRAL_ROLES, REPORT_ROLES, TOOL_ROLES, USER_ADMIN_ROLES } from './lib/roles';
import { ActivityPage } from './pages/ActivityPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { ConsentPage } from './pages/ConsentPage';
import { ConsentVersionPage } from './pages/ConsentVersionPage';
import { HomePage } from './pages/HomePage';
import { LocationsPage } from './pages/LocationsPage';
import { LoginPage } from './pages/LoginPage';
import { ReferralDetailPage } from './pages/ReferralDetailPage';
import { ReferralsPage } from './pages/ReferralsPage';
import { ToolsPage } from './pages/ToolsPage';
import { ToolVersionPage } from './pages/ToolVersionPage';
import { UsersPage } from './pages/UsersPage';
import { RequestsPage } from './pages/Requests';
import { RequestDetailPage } from './pages/RequestDetail';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/change-password"
        element={
          <RequireAuth>
            <ChangePasswordPage />
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<HomePage />} />
        <Route
          path="referrals"
          element={
            <RequireAuth roles={REFERRAL_ROLES}>
              <ReferralsPage />
            </RequireAuth>
          }
        />
        <Route
          path="referrals/:id"
          element={
            <RequireAuth roles={REFERRAL_ROLES}>
              <ReferralDetailPage />
            </RequireAuth>
          }
        />
        <Route path="/requests" element={<RequestsPage />} />
        <Route path="/requests/:id" element={<RequestDetailPage />} />
        <Route
          path="activity"
          element={
            <RequireAuth roles={REPORT_ROLES}>
              <ActivityPage />
            </RequireAuth>
          }
        />
        <Route
          path="users"
          element={
            <RequireAuth roles={USER_ADMIN_ROLES}>
              <UsersPage />
            </RequireAuth>
          }
        />
        <Route
          path="locations"
          element={
            <RequireAuth roles={USER_ADMIN_ROLES}>
              <LocationsPage />
            </RequireAuth>
          }
        />
        <Route
          path="locations/:id"
          element={
            <RequireAuth roles={USER_ADMIN_ROLES}>
              <LocationsPage />
            </RequireAuth>
          }
        />
        <Route
          path="tools"
          element={
            <RequireAuth roles={TOOL_ROLES}>
              <ToolsPage />
            </RequireAuth>
          }
        />
        <Route
          path="tools/versions/:versionId"
          element={
            <RequireAuth roles={TOOL_ROLES}>
              <ToolVersionPage />
            </RequireAuth>
          }
        />
        <Route
          path="consent"
          element={
            <RequireAuth roles={TOOL_ROLES}>
              <ConsentPage />
            </RequireAuth>
          }
        />
        <Route
          path="consent/:id"
          element={
            <RequireAuth roles={TOOL_ROLES}>
              <ConsentVersionPage />
            </RequireAuth>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}