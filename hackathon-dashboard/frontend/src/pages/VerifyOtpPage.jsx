import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { getHomePathForRole, useAuth } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';
import ChristmasBackdrop from '../components/ChristmasBackdrop';
import { useChristmasTheme } from '../hooks/useChristmasTheme';

export default function VerifyOtpPage() {
  const { user, loading: authLoading, pendingAuth, setPendingAuth, completeLogin } = useAuth();
  const { isChristmasTheme, toggleChristmasTheme } = useChristmasTheme();
  const navigate = useNavigate();

  const isRegistered2faUser = Boolean(
    pendingAuth?.totpEnabled || pendingAuth?.requiresAuthenticator || pendingAuth?.authMethod === 'totp'
  );

  const [loginStep, setLoginStep] = useState(() => {
    if (pendingAuth?.updatedQrDataUrl) return 'confirm_updated_qr';
    if (pendingAuth?.authMethod === 'email_otp' || pendingAuth?.emailSent) return 'email_otp';
    if (isRegistered2faUser) return 'authenticator';
    return 'email_otp';
  });

  const [otp, setOtp] = useState('');
  const [showManualKey, setShowManualKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingMailOtp, setSendingMailOtp] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [alert, setAlert] = useState(() => {
    if (!pendingAuth?.email) return null;
    if (pendingAuth?.updatedQrDataUrl) {
      return {
        message:
          'Email OTP verified. Scan your updated QR code using Google Authenticator or Microsoft Authenticator and enter the 6-digit code.',
        isError: false
      };
    }
    if (pendingAuth?.authMethod === 'email_otp' || pendingAuth?.emailSent) {
      return {
        message: `A 6-digit verification code has been sent to ${pendingAuth.email}. Please check your inbox.`,
        isError: false
      };
    }
    return {
      message:
        'Scan this QR code or check your Google Authenticator / Microsoft Authenticator app for your 6-digit code, or choose Send Mail OTP below.',
      isError: false
    };
  });

  useEffect(() => {
    if (!pendingAuth?.resendAvailableAt) {
      setCooldownSec(0);
      return undefined;
    }

    function updateRemaining() {
      const diff = Math.ceil((pendingAuth.resendAvailableAt - Date.now()) / 1000);
      setCooldownSec(diff > 0 ? diff : 0);
    }

    updateRemaining();
    const timer = setInterval(updateRemaining, 500);
    return () => clearInterval(timer);
  }, [pendingAuth?.resendAvailableAt]);

  if (!authLoading && user) {
    return <Navigate to={getHomePathForRole(user.role)} replace />;
  }

  if (!pendingAuth?.email) {
    return <Navigate to="/login" replace />;
  }

  async function handleVerify(e) {
    e.preventDefault();
    setAlert(null);

    const code = otp.trim();
    if (!/^\d{6}$/.test(code)) {
      setAlert({
        message:
          loginStep === 'email_otp'
            ? 'Please enter a valid 6-digit email OTP.'
            : 'Please enter a valid 6-digit code from Google Authenticator or Microsoft Authenticator.',
        isError: true
      });
      return;
    }

    setSubmitting(true);
    try {
      if (loginStep === 'email_otp' && isRegistered2faUser) {
        const res = await api.verifyLoginEmailOtp(pendingAuth.email, code);
        setPendingAuth({
          ...pendingAuth,
          updatedQrDataUrl: res.qrDataUrl,
          updatedManualKey: res.manualKey
        });
        setOtp('');
        setShowManualKey(false);
        setLoginStep('confirm_updated_qr');
        setAlert({
          message:
            'Email OTP confirmed! Scan this updated QR code in Google Authenticator or Microsoft Authenticator and enter the 6-digit code to login.',
          isError: false
        });
        return;
      }

      if (loginStep === 'confirm_updated_qr') {
        const result = await api.confirmLogin2fa(pendingAuth.email, code);
        completeLogin(result);
        navigate(getHomePathForRole(result.user.role), { replace: true });
        return;
      }

      const result = await api.verifyOtp(pendingAuth.email, code);
      completeLogin(result);
      navigate(getHomePathForRole(result.user.role), { replace: true });
    } catch (err) {
      setAlert({ message: err.message || 'Verification failed.', isError: true });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchToMailOtp() {
    setAlert(null);
    setSendingMailOtp(true);
    try {
      const result = await api.sendOtp(pendingAuth.email, { forceEmailOtp: true });
      setPendingAuth({
        ...pendingAuth,
        authMethod: 'email_otp',
        emailSent: Boolean(result.emailSent),
        resendAvailableAt: Date.now() + (result.resendCooldownSeconds || 30) * 1000
      });
      setOtp('');
      setShowManualKey(false);
      setLoginStep('email_otp');
      setAlert({
        message: `A 6-digit verification OTP has been sent to ${pendingAuth.email}. Enter it below to get your updated 2FA QR code.`,
        isError: false
      });
    } catch (err) {
      setAlert({ message: err.message || 'Unable to send mail OTP.', isError: true });
      if (err.details?.retryAfterSeconds) {
        setPendingAuth({
          ...pendingAuth,
          resendAvailableAt: Date.now() + err.details.retryAfterSeconds * 1000
        });
      }
    } finally {
      setSendingMailOtp(false);
    }
  }

  async function handleResend() {
    setAlert(null);
    setResending(true);
    try {
      const result = await api.sendOtp(pendingAuth.email, {
        forceEmailOtp: isRegistered2faUser
      });
      setPendingAuth({
        ...pendingAuth,
        emailSent: Boolean(result.emailSent),
        resendAvailableAt: Date.now() + (result.resendCooldownSeconds || 30) * 1000
      });
      setAlert({
        message: `A new 6-digit verification code has been sent to ${pendingAuth.email}.`,
        isError: false
      });
    } catch (err) {
      setAlert({ message: err.message || 'Unable to resend OTP.', isError: true });
      if (err.details?.retryAfterSeconds) {
        setPendingAuth({
          ...pendingAuth,
          resendAvailableAt: Date.now() + err.details.retryAfterSeconds * 1000
        });
      }
    } finally {
      setResending(false);
    }
  }

  function handleBackToAuthenticator() {
    setAlert({
      message:
        'Scan this QR code or check your Google Authenticator / Microsoft Authenticator app for your 6-digit code.',
      isError: false
    });
    setOtp('');
    setShowManualKey(false);
    setPendingAuth({
      ...pendingAuth,
      authMethod: 'totp',
      emailSent: false,
      updatedQrDataUrl: '',
      updatedManualKey: ''
    });
    setLoginStep('authenticator');
  }

  const activeQrDataUrl =
    loginStep === 'confirm_updated_qr' ? pendingAuth.updatedQrDataUrl : pendingAuth.qrDataUrl;
  const activeManualKey =
    loginStep === 'confirm_updated_qr' ? pendingAuth.updatedManualKey : pendingAuth.manualKey;

  const pageTitle =
    loginStep === 'confirm_updated_qr'
      ? 'Confirm Updated 2FA QR'
      : loginStep === 'authenticator'
      ? 'Authenticator Verification'
      : 'Verify Institutional Email';

  const pageSubtitle =
    loginStep === 'confirm_updated_qr'
      ? 'Scan your updated QR code using only Google Authenticator or Microsoft Authenticator, then enter the 6-digit code to login.'
      : loginStep === 'authenticator'
      ? 'Use Google Authenticator or Microsoft Authenticator to scan or view your 6-digit login code, or choose Send Mail OTP.'
      : isRegistered2faUser
      ? 'Enter the 6-digit OTP sent to your email to confirm your account and view your updated 2FA QR code.'
      : 'Enter the 6-digit verification code delivered to your institutional inbox.';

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

            <h1 className="auth-form-title">{pageTitle}</h1>
            <p className="auth-form-subtitle">{pageSubtitle}</p>

            <div className="pending-account-chip">
              <div>
                <strong>
                  {pendingAuth.fullName} · {pendingAuth.role}
                </strong>
              </div>
              <div>{pendingAuth.email}</div>
            </div>

            {alert && (
              <div className={`alert ${alert.isError ? 'alert-error' : 'alert-info'}`} role="alert">
                {alert.message}
              </div>
            )}

            <form onSubmit={handleVerify} className="auth-form" noValidate>
              {(loginStep === 'authenticator' || loginStep === 'confirm_updated_qr') &&
                activeQrDataUrl && (
                  <div className="auth-qr-card">
                    <div className="auth-qr-frame">
                      <img
                        src={activeQrDataUrl}
                        alt={
                          loginStep === 'confirm_updated_qr'
                            ? 'Updated 2FA QR code for Google Authenticator or Microsoft Authenticator'
                            : '2FA QR code for Google Authenticator or Microsoft Authenticator'
                        }
                        className="auth-qr-img"
                      />
                    </div>
                    <p className="auth-qr-instructions">
                      {loginStep === 'confirm_updated_qr' ? (
                        <>
                          <strong>Updated 2FA QR Code:</strong> Scan using only{' '}
                          <strong>Google Authenticator</strong> or{' '}
                          <strong>Microsoft Authenticator</strong>, then enter the 6-digit code below.
                        </>
                      ) : (
                        <>
                          Use only <strong>Google Authenticator</strong> or{' '}
                          <strong>Microsoft Authenticator</strong> to scan this QR code or view your
                          6-digit code.
                        </>
                      )}
                    </p>
                    {activeManualKey && (
                      <>
                        <button
                          type="button"
                          className="auth-qr-key-toggle"
                          onClick={() => setShowManualKey((prev) => !prev)}
                        >
                          {showManualKey ? 'Hide setup key' : "Can't scan? Show setup key"}
                        </button>
                        {showManualKey && (
                          <div className="auth-qr-manual">
                            <code>{activeManualKey}</code>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

              <div className="auth-line-field">
                <label htmlFor="otpInput" className="auth-line-label" style={{ marginBottom: 4 }}>
                  {loginStep === 'email_otp'
                    ? '6-Digit Email Verification OTP'
                    : '6-Digit Code (Google / Microsoft Authenticator)'}
                </label>
                <input
                  type="text"
                  id="otpInput"
                  className="otp-input"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </div>

              <button type="submit" className="auth-primary-cta" disabled={submitting}>
                <span>
                  {submitting
                    ? 'Verifying...'
                    : loginStep === 'email_otp' && isRegistered2faUser
                    ? 'Confirm OTP & Show Updated QR'
                    : loginStep === 'confirm_updated_qr'
                    ? 'Confirm & Login to Dashboard'
                    : 'Verify & Login to Dashboard'}
                </span>
              </button>

              {loginStep === 'authenticator' && (
                <>
                  <div className="auth-divider">OR</div>
                  <button
                    type="button"
                    className="auth-outline-cta"
                    disabled={sendingMailOtp}
                    onClick={handleSwitchToMailOtp}
                  >
                    {sendingMailOtp ? 'Sending Mail OTP...' : 'Send Mail OTP'}
                  </button>
                </>
              )}

              <div className="otp-actions-row">
                {loginStep === 'email_otp' && (
                  <button
                    type="button"
                    className="auth-secondary-btn"
                    disabled={resending || cooldownSec > 0}
                    onClick={handleResend}
                  >
                    {resending
                      ? 'Sending...'
                      : cooldownSec > 0
                      ? `Resend in ${cooldownSec}s`
                      : 'Resend Mail OTP'}
                  </button>
                )}
                {loginStep === 'email_otp' && isRegistered2faUser && (
                  <button
                    type="button"
                    className="auth-secondary-btn"
                    onClick={handleBackToAuthenticator}
                  >
                    Use Authenticator QR
                  </button>
                )}
                <Link
                  to="/login"
                  className={`auth-secondary-btn ${
                    loginStep !== 'email_otp' ? 'auth-full-btn' : ''
                  }`}
                >
                  Change Email
                </Link>
              </div>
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
