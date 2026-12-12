import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  CalendarClock,
  ClipboardList,
  FileText,
  HandCoins,
  Home,
  Inbox,
  KeyRound,
  Landmark,
  LifeBuoy,
  LogOut,
  MapPin,
  Menu,
  Users,
  X,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { initialsOf } from '../lib/format';
import type { ReferralCounts } from '../lib/referrals';
import { fetchBenefitCounts } from '../lib/benefits';
import { fetchCouncilCounts } from '../lib/council';
import { fetchFollowUpCounts } from '../lib/followUps';
import { fetchRequestCounts } from '../lib/requests';
import {
  ACCESS_ROLES,
  BENEFIT_ROLES,
  COUNCIL_ROLES,
  FOLLOW_UP_ROLES,
  REFERRAL_ROLES,
  REPORT_ROLES,
  REQUEST_ROLES,
  ROLE_LABELS,
  TOOL_ROLES,
  USER_ADMIN_ROLES,
} from '../lib/roles';
import { Brand } from './Brand';
import { DemoSwitcher } from './DemoSwitcher';
import { HeartHandshake } from 'lucide-react';
import { KADCHMA_ROLES } from '../lib/roles';

export function Layout() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);

  const isUserAdmin = !!user?.roles.some((r) => USER_ADMIN_ROLES.includes(r));
  const canSeeTools = !!user?.roles.some((r) => TOOL_ROLES.includes(r));
  const canSeeActivity = !!user?.roles.some((r) => REPORT_ROLES.includes(r));
  const canSeeReferrals = !!user?.roles.some((r) => REFERRAL_ROLES.includes(r));
  const canSeeFollowUps = !!user?.roles.some((r) => FOLLOW_UP_ROLES.includes(r));
  const canSeeRequests = !!user?.roles.some((r) => REQUEST_ROLES.includes(r));
  const canSeeCouncil = !!user?.roles.some((r) => COUNCIL_ROLES.includes(r));
  const canSeeAccess = !!user?.roles.some((r) => ACCESS_ROLES.includes(r));
  const canSeeBenefits = !!user?.roles.some((r) => BENEFIT_ROLES.includes(r));
  const primaryRole = user?.roles[0] ? ROLE_LABELS[user.roles[0]] : '';

  const counts = useQuery({
    queryKey: ['referral-counts'],
    queryFn: () => api<ReferralCounts>('/referrals/counts'),
    enabled: canSeeReferrals,
    refetchInterval: 60_000,
  });
  const active = counts.data ? counts.data.urgentActive + counts.data.highActive : 0;
  const hasUrgent = (counts.data?.urgentActive ?? 0) > 0;

  const followUpCounts = useQuery({
    queryKey: ['follow-up-counts'],
    queryFn: fetchFollowUpCounts,
    enabled: canSeeFollowUps,
    refetchInterval: 60_000,
  });
  const followUpsDue = followUpCounts.data ? followUpCounts.data.dueToday + followUpCounts.data.overdue : 0;
  const followUpsOverdue = (followUpCounts.data?.overdue ?? 0) > 0;

  const requestCounts = useQuery({
    queryKey: ['request-counts'],
    queryFn: fetchRequestCounts,
    enabled: canSeeRequests,
    refetchInterval: 60_000,
  });
  const waitingRequests = requestCounts.data?.waiting ?? 0;

  const councilCounts = useQuery({
    queryKey: ['council-counts'],
    queryFn: fetchCouncilCounts,
    enabled: canSeeCouncil,
    refetchInterval: 60_000,
  });
  // Members see what still needs their own vote; facilitators see everything open.
  const councilBadge = user?.roles.includes('council_member')
    ? (councilCounts.data?.waitingForYou ?? 0)
    : (councilCounts.data?.open ?? 0);

  const benefitCounts = useQuery({
    queryKey: ['benefit-counts'],
    queryFn: fetchBenefitCounts,
    enabled: canSeeBenefits,
    refetchInterval: 60_000,
  });
  // Members see proposals still needing their vote; the host admin also sees approved spending to pay out.
  const benefitBadge =
    (user?.roles.includes('council_member') ? (benefitCounts.data?.waitingForYou ?? 0) : (benefitCounts.data?.open ?? 0)) +
    (benefitCounts.data?.toPayOut ?? 0);

  return (
    <div className={menuOpen ? 'shell menu-open' : 'shell'}>
      <header className="mobile-bar">
        <button
          type="button"
          className="icon-button"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <Menu size={20} />
        </button>
        <Brand />
      </header>

      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <Brand />
          <button type="button" className="icon-button sidebar-close" aria-label="Close menu" onClick={close}>
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-nav">
          <NavLink to="/" end onClick={close}>
            <Home size={18} aria-hidden="true" />
            Overview
          </NavLink>
          {canSeeReferrals && (
            <NavLink to="/referrals" onClick={close}>
              <LifeBuoy size={18} aria-hidden="true" />
              Referrals
              {active > 0 && (
                <span
                  className={hasUrgent ? 'nav-count urgent' : 'nav-count'}
                  aria-label={`${active} need action${hasUrgent ? ', including urgent' : ''}`}
                >
                  {active}
                </span>
              )}
            </NavLink>
          )}
          {canSeeFollowUps && (
            <NavLink to="/follow-ups" onClick={close}>
              <CalendarClock size={18} aria-hidden="true" />
              Follow-ups
              {followUpsDue > 0 && (
                <span
                  className={followUpsOverdue ? 'nav-count urgent' : 'nav-count'}
                  aria-label={`${followUpsDue} due${followUpsOverdue ? ', including overdue' : ''}`}
                >
                  {followUpsDue}
                </span>
              )}
            </NavLink>
          )}
          {canSeeRequests && (
            <NavLink to="/requests" onClick={close}>
              <Inbox size={18} aria-hidden="true" />
              Data requests
              {waitingRequests > 0 && (
                <span className="nav-count" aria-label={`${waitingRequests} waiting for safety review`}>
                  {waitingRequests}
                </span>
              )}
            </NavLink>
          )}
          {canSeeCouncil && (
            <NavLink to="/council" onClick={close}>
              <Landmark size={18} aria-hidden="true" />
              Council
              {councilBadge > 0 && (
                <span className="nav-count" aria-label={`${councilBadge} waiting for a vote`}>
                  {councilBadge}
                </span>
              )}
            </NavLink>
          )}
          {canSeeBenefits && (
            <NavLink to="/benefits" onClick={close}>
              <HandCoins size={18} aria-hidden="true" />
              Benefit fund
              {benefitBadge > 0 && (
                <span className="nav-count" aria-label={`${benefitBadge} need your attention`}>
                  {benefitBadge}
                </span>
              )}
            </NavLink>
          )}
          {canSeeAccess && (
            <NavLink to="/access" onClick={close}>
              <ShieldCheck size={18} aria-hidden="true" />
              Access
            </NavLink>
          )}
          {user?.roles.some((r) => KADCHMA_ROLES.includes(r)) && (
            <NavLink to="/kadchma" onClick={close}>
              <HeartHandshake size={18} aria-hidden="true" />
              KADCHMA
            </NavLink>
          )}
          {canSeeActivity && (
            <NavLink to="/activity" onClick={close}>
              <Activity size={18} aria-hidden="true" />
              Activity
            </NavLink>
          )}
          {canSeeTools && (
            <NavLink to="/tools" onClick={close}>
              <ClipboardList size={18} aria-hidden="true" />
              Screening tools
            </NavLink>
          )}
          {canSeeTools && (
            <NavLink to="/consent" onClick={close}>
              <FileText size={18} aria-hidden="true" />
              Consent wording
            </NavLink>
          )}
          {isUserAdmin && (
            <NavLink to="/locations" onClick={close}>
              <MapPin size={18} aria-hidden="true" />
              Locations
            </NavLink>
          )}
          {isUserAdmin && (
            <NavLink to="/users" onClick={close}>
              <Users size={18} aria-hidden="true" />
              Users
            </NavLink>
          )}
        </nav>

        <div className="sidebar-account">
          <div className="account-row">
            <span className="avatar" aria-hidden="true">
              {initialsOf(user?.fullName ?? '')}
            </span>
            <div className="account-text">
              <strong>{user?.fullName}</strong>
              <span>{primaryRole}</span>
            </div>
          </div>
          <NavLink to="/change-password" className="account-link" onClick={close}>
            <KeyRound size={16} aria-hidden="true" />
            Change password
          </NavLink>
          <button type="button" className="account-link" onClick={() => void logout()}>
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </div>
        <DemoSwitcher compact onSwitched={close} />
      </aside>

      {menuOpen && <div className="scrim" onClick={close} aria-hidden="true" />}

      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}