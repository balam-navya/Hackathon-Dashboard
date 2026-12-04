import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { getHomePathForRole, useAuth } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';
import ChristmasBackdrop from '../components/ChristmasBackdrop';
import { useChristmasTheme } from '../hooks/useChristmasTheme';

export default function LoginPage() {
  const { user, loading, setPendingAuth } = useAuth();
  const { isChristmasTheme, toggleChristmasTheme } = useChristmasTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const inviteToken = searchParams.get('invite') || '';

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [alert, setAlert] = useState(() => {
    const reason = searchParams.get('reason');
    if (reason === 'session_expired') {
      return { message: 'Your session has expired. Please sign in again.', isError: false };
    }
    return null;
  });

  useEffect(() => {
    if (!inviteToken) return;
    let active = true;
    api
      .getInviteDetails(inviteToken)
      .then((res) => {
        if (!active || !res) return;
        setEmail(res.email || '');
        setAlert({
          message: `Invited as ${res.role}${
            res.isCollegeScoped && res.collegeName
              ? ` (${res.collegeName} only)`
              : ' (Role-scoped portal access)'
          }. Continue to verify and sign in.`,
          isError: false
        });
      })
      .catch((err) => {
        if (!active) return;
        setAlert({
          message: err.message || 'This invitation link is invalid or has expired.',
          isError: true
        });
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!loading && user) {
      navigate(getHomePathForRole(user.role), { replace: true });
    }
  }, [loading, user, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setAlert(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setAlert({
        message: 'Please enter your registered institutional email address.',
        isError: true
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.sendOtp(trimmed);
      setPendingAuth({
        email: result.email,
        role: result.role,
        fullName: result.fullName,
        authMethod: result.authMethod || (result.requiresAuthenticator ? 'totp' : 'email_otp'),
        requiresAuthenticator: Boolean(result.requiresAuthenticator),
        totpEnabled: Boolean(result.totpEnabled),
        qrDataUrl: result.qrDataUrl || '',
        manualKey: result.manualKey || '',
        emailSent: Boolean(result.emailSent),
        resendAvailableAt: result.emailSent
          ? Date.now() + (result.resendCooldownSeconds || 30) * 1000
          : 0
      });
      navigate('/verify-otp');
    } catch (err) {
      setAlert({ message: err.message || 'Unable to send OTP.', isError: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`auth-page ${isChristmasTheme ? 'auth-page-christmas' : 'auth-page-normal'}`}>
      <ChristmasBackdrop active={isChristmasTheme} />

      <button
        type="button"
        className={`auth-theme-toggle-btn ${isChristmasTheme ? 'is-christmas' : ''}`}
        onClick={toggleChristmasTheme}
      >
        <span aria-hidden="true">{isChristmasTheme ? '☀️' : '❄️'}</span>
        <span>{isChristmasTheme ? 'Standard Theme' : 'Christmas Theme'}</span>
      </button>

      <div className="auth-layout-frame">
        <aside className="auth-lavender-aside" aria-hidden={isChristmasTheme}>
          <div className="auth-aside-header">
            <div className="auth-aside-mark">
              <BrandLogo variant="mark" className="auth-aside-mark-img" />
            </div>
            <p className="auth-aside-tagline">
              Track Verified College Standings &amp; Live Registrations
            </p>
          </div>
          <div className="auth-aside-visual-wrap">
            <img
              src="/assets/standard-3d-cubes-hd.png"
              alt="3D geometric cube sculpture"
              className="auth-lavender-cubes-img"
            />
          </div>
        </aside>

        <main className="auth-single-card">
          <div className="auth-form-container">
            <div className="auth-brand-header">
              <BrandLogo variant="full" className="auth-brand-img" />
            </div>

            <h1 className="auth-form-title">College Registration &amp; Ranking Portal</h1>
            <p className="auth-form-subtitle">
              Sign in with your institutional email to view college standings and verified registration metrics.
            </p>

            <div className="auth-divider">Institutional Sign In</div>

            {alert && (
              <div className={`alert ${alert.isError ? 'alert-error' : 'alert-info'}`} role="alert">
                {alert.message}
              </div>
            )}

            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              <div className="auth-line-field">
                <label htmlFor="emailInput" className="auth-line-label">
                  Institutional Email Address
                </label>
                <input
                  type="email"
                  id="emailInput"
                  className="auth-line-input"
                  placeholder="name@institution.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>

              <button type="submit" className="auth-primary-cta" disabled={submitting}>
                <span>{submitting ? 'Checking Account...' : 'Continue to Verification'}</span>
              </button>

              <div className="auth-divider">New Member?</div>

              <Link to="/register" className="auth-outline-cta">
                Register with Email &amp; 2FA
              </Link>
            </form>
          </div>

          <div className="auth-sheet-footer">
            Spheronix Technology Private Limited · Institutional Portal
          </div>
        </main>
      </div>
    </div>
  );
}
