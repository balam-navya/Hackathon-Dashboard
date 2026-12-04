import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import BrandLogo from './BrandLogo';

function NavIcon({ name }) {
  if (name === 'dashboard') {
    return (
      <svg className="nav-item-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="2.75" y="2.75" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
        <rect x="11.25" y="2.75" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
        <rect x="2.75" y="11.25" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
        <rect x="11.25" y="11.25" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  if (name === 'leaderboard') {
    return (
      <svg className="nav-item-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path
          d="M3.5 16.5V10.5H7.25V16.5H3.5ZM8.25 16.5V4.5H12V16.5H8.25ZM13 16.5V8H16.75V16.5H13Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (name === 'mails') {
    return (
      <svg className="nav-item-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="2.75" y="4.25" width="14.5" height="11.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M3.5 5.5L10 10.5L16.5 5.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (name === 'users') {
    return (
      <svg className="nav-item-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="8" cy="7" r="3" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M3 16c0-2.5 2.2-4.25 5-4.25s5 1.75 5 4.25M14 9.5a2.25 2.25 0 1 0 0-4.5M17.25 16c0-1.9-1.15-3.35-2.9-3.9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg className="nav-item-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.5 17H16.5M5 17V5.5C5 4.67 5.67 4 6.5 4H13.5C14.33 4 15 4.67 15 5.5V17M8 7.5H9.5M10.5 7.5H12M8 10.5H9.5M10.5 10.5H12M9 17V13.5H11V17"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg className="nav-logout-svg" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M7.5 16.5H4.75C3.78 16.5 3 15.72 3 14.75V5.25C3 4.28 3.78 3.5 4.75 3.5H7.5M12.5 13.75L16.5 10M16.5 10L12.5 6.25M16.5 10H7.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function RefreshIcon({ spinning = false }) {
  return (
    <svg
      className={`nav-refresh-svg ${spinning ? 'spinning' : ''}`}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16.25 4.75V8.5H12.5M3.75 15.25V11.5H7.5M4.58 8A6 6 0 0 1 14.94 6.06L16.25 8.5M15.42 12A6 6 0 0 1 5.06 13.94L3.75 11.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BackArrowIcon() {
  return (
    <svg className="page-back-svg" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M15.75 10H4.5M4.5 10L9.5 5M4.5 10L9.5 15"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function getNavConfig(role) {
  if (role === 'Super Admin') {
    return {
      homePath: '/dashboard',
      items: [
        {
          label: 'Dashboard Overview',
          to: '/dashboard',
          icon: 'dashboard',
          match: ['/dashboard', '/colleges/']
        },
        {
          label: 'Mail Management',
          to: '/admin/mails',
          icon: 'mails',
          match: ['/admin/mails']
        },
        {
          label: 'User Control',
          to: '/super-admin/users',
          icon: 'users',
          match: ['/super-admin/users']
        }
      ]
    };
  }

  if (role === 'Admin') {
    return {
      homePath: '/dashboard',
      items: [
        {
          label: 'Dashboard Overview',
          to: '/dashboard',
          icon: 'dashboard',
          match: ['/dashboard', '/colleges/']
        },
        {
          label: 'Mail Management',
          to: '/admin/mails',
          icon: 'mails',
          match: ['/admin/mails']
        }
      ]
    };
  }

  return {
    homePath: '/dashboard',
    items: [
      { label: 'Dashboard Overview', to: '/dashboard', icon: 'dashboard', match: ['/dashboard'] },
      { label: 'College Profile', to: '/college-profile', icon: 'profile', match: ['/college-profile'] }
    ]
  };
}

export default function Layout({
  title,
  subtitle,
  onRefresh = null,
  headerActions = null,
  backTo = '',
  backLabel = 'Back to Dashboard Overview',
  children
}) {
  const { user, college, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const navConfig = getNavConfig(user?.role);

  useEffect(() => {
    if (!confirmLogoutOpen) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape' && !signingOut) {
        setConfirmLogoutOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [confirmLogoutOpen, signingOut]);

  function isItemActive(item) {
    if (item.to === '/dashboard' && location.pathname.startsWith('/colleges/')) {
      return true;
    }
    return location.pathname === item.to;
  }

  async function handleRefresh() {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh({ force: true });
      showToast('Data refreshed successfully.');
    } catch (err) {
      showToast(err.message || 'Unable to refresh data. Please try again.', 'error');
    } finally {
      setRefreshing(false);
    }
  }

  async function confirmLogout() {
    setSigningOut(true);
    try {
      await logout();
      setConfirmLogoutOpen(false);
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  const userInitial = (user?.fullName || user?.email || 'U').trim().charAt(0).toUpperCase();

  return (
    <div className="app-shell">
      <header className="top-navbar">
        <div className="navbar-inner">
          <div className="navbar-left">
            <Link to={navConfig.homePath} className="navbar-brand" aria-label="Portal Home">
              <BrandLogo variant="full" className="navbar-brand-logo" />
              <BrandLogo variant="mark" className="navbar-brand-mark" />
            </Link>
          </div>

          <nav className="navbar-nav" aria-label="Primary Navigation">
            {navConfig.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={() => `nav-link ${isItemActive(item) ? 'active' : ''}`}
              >
                <NavIcon name={item.icon} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="navbar-right">
            {headerActions}

            <div className="navbar-user-chip" title={user?.email || ''}>
              <span className="navbar-user-avatar" aria-hidden="true">
                {userInitial}
              </span>
              <div className="navbar-user-text">
                <span className="navbar-user-name">{user?.fullName}</span>
                <span className="navbar-user-role">
                  {college
                    ? `${user?.role} · ${college.code || college.shortName}`
                    : user?.id === 'USR-DEMO-VIEWER'
                    ? user?.designation || 'Portal Preview'
                    : user?.role}
                </span>
              </div>
            </div>

            {onRefresh && (
              <button
                type="button"
                className="nav-refresh-icon-btn"
                title="Refresh Data"
                aria-label="Refresh Data"
                disabled={refreshing}
                onClick={handleRefresh}
              >
                <RefreshIcon spinning={refreshing} />
              </button>
            )}

            <button
              type="button"
              className="nav-logout-icon-btn"
              title="Sign Out"
              aria-label="Sign Out"
              onClick={() => setConfirmLogoutOpen(true)}
            >
              <LogoutIcon />
            </button>

            <button
              type="button"
              className="mobile-menu-btn"
              aria-expanded={mobileOpen}
              aria-label="Toggle navigation menu"
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              {mobileOpen ? 'Close' : 'Menu'}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="mobile-nav-drawer">
            <nav className="mobile-nav-links" aria-label="Mobile Navigation">
              {navConfig.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={() => `nav-link ${isItemActive(item) ? 'active' : ''}`}
                  onClick={() => setMobileOpen(false)}
                >
                  <NavIcon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="mobile-nav-footer">
              <div>
                <div className="navbar-user-name">{user?.fullName}</div>
                <div className="mobile-nav-email">{user?.email}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {onRefresh && (
                  <button
                    type="button"
                    className="nav-refresh-icon-btn"
                    title="Refresh Data"
                    aria-label="Refresh Data"
                    disabled={refreshing}
                    onClick={handleRefresh}
                  >
                    <RefreshIcon spinning={refreshing} />
                  </button>
                )}
                <button
                  type="button"
                  className="nav-logout-icon-btn"
                  title="Sign Out"
                  aria-label="Sign Out"
                  onClick={() => {
                    setMobileOpen(false);
                    setConfirmLogoutOpen(true);
                  }}
                >
                  <LogoutIcon />
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      <div className="main-area">
        {(title || subtitle || backTo) && (
          <div className="page-header-bar">
            <div className="page-header-title-row">
              {backTo && (
                <button
                  type="button"
                  className="page-back-btn"
                  title={backLabel}
                  aria-label={backLabel}
                  onClick={() => navigate(backTo)}
                >
                  <BackArrowIcon />
                </button>
              )}
              <div>
                {title && <h1 className="page-title">{title}</h1>}
                {subtitle && <p className="page-subtitle">{subtitle}</p>}
              </div>
            </div>
          </div>
        )}

        <main className="page-content">{children}</main>
      </div>

      {confirmLogoutOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!signingOut) setConfirmLogoutOpen(false);
          }}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logoutDialogTitle"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-modal-icon" aria-hidden="true">
              <LogoutIcon />
            </div>
            <h2 id="logoutDialogTitle" className="confirm-modal-title">
              Confirm Sign Out
            </h2>
            <p className="confirm-modal-text">
              Are you sure you want to sign out from{' '}
              <strong>{user?.email || 'your account'}</strong>?
            </p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={signingOut}
                onClick={() => setConfirmLogoutOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn confirm-signout-btn"
                disabled={signingOut}
                onClick={confirmLogout}
              >
                {signingOut ? 'Signing Out...' : 'Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
