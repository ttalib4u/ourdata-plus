import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
import { BENEFIT_ROLES, ACCESS_ROLES, COUNCIL_ROLES, FOLLOW_UP_ROLES, REFERRAL_ROLES, REPORT_ROLES, REQUEST_ROLES, TOOL_ROLES, USER_ADMIN_ROLES } from './lib/roles';
import { ActivityPage } from './pages/ActivityPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { ConsentPage } from './pages/ConsentPage';
import { ConsentVersionPage } from './pages/ConsentVersionPage';
import { HomePage } from './pages/HomePage';
import { LocationsPage } from './pages/LocationsPage';
import { LoginPage } from './pages/LoginPage';
import { ReferralDetailPage } from './pages/ReferralDetailPage';
import { ReferralsPage } from './pages/ReferralsPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { ToolsPage } from './pages/ToolsPage';
import { ToolVersionPage } from './pages/ToolVersionPage';
import { UsersPage } from './pages/UsersPage';
import { RequestsPage } from './pages/Requests';
import { RequestDetailPage } from './pages/RequestDetail';
import { CouncilPage } from './pages/CouncilPage';
import { CouncilRequestPage } from './pages/CouncilRequestPage';
import { AccessPage } from './pages/AccessPage';
import { AccessDetailPage } from './pages/AccessDetailPage';
import { BenefitsPage } from './pages/BenefitsPage';
import { BenefitProposalPage } from './pages/BenefitProposalPage';
import { KadchmaPage } from './pages/KadchmaPage';
import { KADCHMA_ROLES } from './lib/roles';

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
        <Route
          path="follow-ups"
          element={
            <RequireAuth roles={FOLLOW_UP_ROLES}>
              <FollowUpsPage />
            </RequireAuth>
          }
        />
        <Route
          path="requests"
          element={
            <RequireAuth roles={REQUEST_ROLES}>
              <RequestsPage />
            </RequireAuth>
          }
        />
        <Route
          path="requests/:id"
          element={
            <RequireAuth roles={REQUEST_ROLES}>
              <RequestDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="council"
          element={
            <RequireAuth roles={COUNCIL_ROLES}>
              <CouncilPage />
            </RequireAuth>
          }
        />
        <Route
          path="council/:id"
          element={
            <RequireAuth roles={COUNCIL_ROLES}>
              <CouncilRequestPage />
            </RequireAuth>
          }
        />
        <Route
          path="access"
          element={
            <RequireAuth roles={ACCESS_ROLES}>
              <AccessPage />
            </RequireAuth>
          }
        />
        <Route
          path="access/:id"
          element={
            <RequireAuth roles={ACCESS_ROLES}>
              <AccessDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="benefits"
          element={
            <RequireAuth roles={BENEFIT_ROLES}>
              <BenefitsPage />
            </RequireAuth>
          }
        />
        <Route
          path="benefits/:id"
          element={
            <RequireAuth roles={BENEFIT_ROLES}>
              <BenefitProposalPage />
            </RequireAuth>
          }
        />
        <Route
          path="kadchma"
          element={
            <RequireAuth roles={KADCHMA_ROLES}>
              <KadchmaPage />
            </RequireAuth>
          }
        />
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