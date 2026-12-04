import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { getHomePathForRole, useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import BrandLogo from '../components/BrandLogo';
import ChristmasBackdrop from '../components/ChristmasBackdrop';
import { useChristmasTheme } from '../hooks/useChristmasTheme';

const STEPS = [
  { id: 'email', label: '1. Email' },
  { id: 'otp', label: '2. Email OTP' },
  { id: '2fa', label: '3. 2FA QR' }
];

function formatFullName(raw = '') {
  return String(raw)
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((word) => (/^[a-z]/.test(word) ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function isValidFullName(name) {
  if (!name || name.length < 2 || name.length > 80) return false;
  if (!/^[\p{L}][\p{L}\s.'-]{1,79}$/u.test(name)) return false;
  const letterCount = (name.match(/\p{L}/gu) || []).length;
  return letterCount >= 2;
}

function normalizePhoneInput(raw = '') {
  return String(raw || '')
    .trim()
    .replace(/[\s().-]+/g, '');
}

function isValidPhoneNumber(raw = '') {
  const cleaned = normalizePhoneInput(raw);
  if (!cleaned) return false;
  const digitsOnly = cleaned.replace(/^\+/, '');
  return /^\d{10,15}$/.test(digitsOnly);
}

export default function RegisterPage() {
  const { user, loading, completeLogin } = useAuth();
  const { showToast } = useToast();
  const { isChristmasTheme, toggleChristmasTheme } = useChristmasTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite') || '';

  const [inviteDetails, setInviteDetails] = useState(null);
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));

  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [customCollegeName, setCustomCollegeName] = useState('');
  const [colleges, setColleges] = useState([]);
  const [collegesLoading, setCollegesLoading] = useState(true);
  const [collegesError, setCollegesError] = useState('');

  const [otp, setOtp] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [manualKey, setManualKey] = useState('');
  const [showManualKey, setShowManualKey] = useState(false);

  const [regAccount, setRegAccount] = useState(null);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [alert, setAlert] = useState(null);

  useEffect(() => {
    if (!loading && user) {
      navigate(getHomePathForRole(user.role), { replace: true });
    }
  }, [loading, user, navigate]);

  const loadColleges = useCallback(async ({ forceRefresh = false } = {}) => {
    setCollegesLoading(true);
    setCollegesError('');
    try {
      let res = await api.getRegistrationColleges({ refresh: forceRefresh });
      let items = Array.isArray(res?.items) ? res.items : [];
      if (items.length === 0 && !forceRefresh) {
        res = await api.getRegistrationColleges({ refresh: true });
        items = Array.isArray(res?.items) ? res.items : [];
      }
      setColleges(items);
      if (items.length === 0) {
        setCollegesError('Institutions list is currently empty. Click Retry to reload.');
      }
    } catch (err) {
      setCollegesError(err.message || 'Unable to load participating institutions.');
    } finally {
      setCollegesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadColleges();
  }, [loadColleges]);

  useEffect(() => {
    if (!inviteToken) {
      setInviteDetails(null);
      setInviteLoading(false);
      return;
    }
    let active = true;
    setInviteLoading(true);
    api
      .getInviteDetails(inviteToken)
      .then((res) => {
        if (!active || !res) return;
        setInviteDetails(res);
        setEmail(res.email || '');
        if (res.fullName) setFullName(res.fullName);
        if (res.phone) setPhone(res.phone);
        if (res.isCollegeScoped && res.collegeId) {
          setCollegeId(res.collegeId);
          setCustomCollegeName('');
        } else {
          setCollegeId('');
          setCustomCollegeName('');
        }
        if (res.accountActivated && res.totpEnabled) {
          setAlert({
            message: `This ${res.role} account is already activated. Please sign in from the Login page.`,
            isError: false,
            showLoginLink: true
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setInviteDetails(null);
        setAlert({
          message: err.message || 'This invitation link is invalid or has expired.',
          isError: true,
          showLoginLink: true
        });
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!resendAvailableAt) {
      setCooldownSec(0);
      return undefined;
    }
    function updateRemaining() {
      const diff = Math.ceil((resendAvailableAt - Date.now()) / 1000);
      setCooldownSec(diff > 0 ? diff : 0);
    }
    updateRemaining();
    const timer = setInterval(updateRemaining, 500);
    return () => clearInterval(timer);
  }, [resendAvailableAt]);

  async function handleSendOtp(e) {
    e.preventDefault();
    setAlert(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setAlert({ message: 'Please enter your email address.', isError: true });
      return;
    }

    const formattedName = formatFullName(fullName);
    setFullName(formattedName);
    if (!formattedName) {
      setAlert({ message: 'Please enter your full name.', isError: true });
      return;
    }
    if (!isValidFullName(formattedName)) {
      setAlert({
        message:
          'Please enter a valid full name (at least 2 letters; only letters, spaces, dots, hyphens, and apostrophes are allowed).',
        isError: true
      });
      return;
    }

    const normalizedPhone = normalizePhoneInput(phone);
    setPhone(normalizedPhone);
    if (!normalizedPhone) {
      setAlert({ message: 'Please enter your phone number.', isError: true });
      return;
    }
    if (!isValidPhoneNumber(normalizedPhone)) {
      setAlert({
        message: 'Please enter a valid phone number (10 to 15 digits).',
        isError: true
      });
      return;
    }

    const isCollegeScoped = !inviteDetails || inviteDetails.isCollegeScoped;
    const effectiveCollegeId = inviteDetails
      ? inviteDetails.isCollegeScoped
        ? inviteDetails.collegeId
        : ''
      : collegeId;

    if (isCollegeScoped && !effectiveCollegeId) {
      setAlert({
        message: 'Please select your college / institution (or choose Others to enter your college name).',
        isError: true
      });
      return;
    }

    const trimmedCustom = customCollegeName.replace(/\s+/g, ' ').trim();
    if (!inviteDetails && effectiveCollegeId === '__OTHER__' && trimmedCustom.length < 3) {
      setAlert({
        message: 'Please enter your full college / institution name (at least 3 characters).',
        isError: true
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.registerSendOtp({
        email: trimmedEmail,
        fullName: formattedName,
        phone: normalizedPhone,
        collegeId: effectiveCollegeId,
        customCollegeName:
          !inviteDetails && effectiveCollegeId === '__OTHER__' ? trimmedCustom : '',
        inviteToken
      });
      setRegAccount(result);
      setResendAvailableAt(Date.now() + (result.resendCooldownSeconds || 30) * 1000);
      setOtp('');
      setStep('otp');
      setAlert({
        message: `A 6-digit verification OTP has been sent to ${result.email}. Please check your inbox.`,
        isError: false
      });
    } catch (err) {
      const errMsg = err.message || 'Unable to start registration.';
      const isAlreadyRegistered =
        err.code === 'EMAIL_ALREADY_REGISTERED' ||
        err.code === 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE';
      setAlert({
        message: errMsg,
        isError: true,
        showLoginLink: isAlreadyRegistered
      });
      showToast(errMsg, 'error');
      if (err.details?.retryAfterSeconds) {
        setResendAvailableAt(Date.now() + err.details.retryAfterSeconds * 1000);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendOtp() {
    if (!regAccount?.email) return;
    setAlert(null);
    setResending(true);
    try {
      const effectiveCollegeId = inviteDetails
        ? inviteDetails.isCollegeScoped
          ? inviteDetails.collegeId
          : ''
        : collegeId;
      const result = await api.registerSendOtp({
        email: regAccount.email,
        fullName: formatFullName(fullName),
        phone: normalizePhoneInput(phone),
        collegeId: effectiveCollegeId,
        customCollegeName:
          !inviteDetails && effectiveCollegeId === '__OTHER__'
            ? customCollegeName.replace(/\s+/g, ' ').trim()
            : '',
        inviteToken
      });
      setRegAccount(result);
      setResendAvailableAt(Date.now() + (result.resendCooldownSeconds || 30) * 1000);
      setAlert({
        message: `A new 6-digit verification OTP has been sent to ${result.email}. Please check your inbox.`,
        isError: false
      });
    } catch (err) {
      const errMsg = err.message || 'Unable to resend OTP.';
      setAlert({ message: errMsg, isError: true });
      showToast(errMsg, 'error');
      if (err.details?.retryAfterSeconds) {
        setResendAvailableAt(Date.now() + err.details.retryAfterSeconds * 1000);
      }
    } finally {
      setResending(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setAlert(null);

    const code = otp.trim();
    if (!/^\d{6}$/.test(code)) {
      setAlert({ message: 'Please enter a valid 6-digit email OTP.', isError: true });
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.registerVerifyOtp(regAccount.email, code);
      setRegAccount((prev) => ({ ...prev, ...result }));
      setQrDataUrl(result.qrDataUrl);
      setManualKey(result.manualKey);
      setTotpCode('');
      setStep('2fa');
      setAlert({
        message:
          'Email verified. Use only Google Authenticator or Microsoft Authenticator to scan the QR code and receive your 6-digit code.',
        isError: false
      });
    } catch (err) {
      setAlert({ message: err.message || 'OTP verification failed.', isError: true });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify2fa(e) {
    e.preventDefault();
    setAlert(null);

    const code = totpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setAlert({
        message: 'Please enter the 6-digit code from Google Authenticator or Microsoft Authenticator.',
        isError: true
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.registerVerify2fa(regAccount.email, code);
      completeLogin(result);
      navigate(getHomePathForRole(result.user.role), { replace: true });
    } catch (err) {
      const errMsg = err.message || 'Invalid 6-digit 2FA code.';
      setAlert({ message: errMsg, isError: true });
      showToast(errMsg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function handleChangeEmail() {
    setStep('email');
    setAlert(null);
    setOtp('');
    setTotpCode('');
    setQrDataUrl('');
    setManualKey('');
    setShowManualKey(false);
  }

  const activeIdx = STEPS.findIndex((s) => s.id === step);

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

            <h1 className="auth-form-title">Member Registration &amp; 2FA Setup</h1>
            <p className="auth-form-subtitle">
              Verify your email with OTP and link Google Authenticator or Microsoft Authenticator (only these apps are supported) to access the portal.
            </p>

            <div className="register-stepper" aria-label="Registration progress">
              {STEPS.map((item, idx) => (
                <div
                  key={item.id}
                  className={`register-step-pill ${
                    idx === activeIdx ? 'is-active' : idx < activeIdx ? 'is-done' : ''
                  }`}
                >
                  {item.label}
                </div>
              ))}
            </div>

            {alert && (
              <div className={`alert ${alert.isError ? 'alert-error' : 'alert-info'}`} role="alert">
                <div>{alert.message}</div>
                {alert.showLoginLink && (
                  <div style={{ marginTop: 6 }}>
                    <Link to="/login" style={{ fontWeight: 600, color: 'inherit', textDecoration: 'underline' }}>
                      Go to Sign In
                    </Link>
                  </div>
                )}
              </div>
            )}

            {inviteLoading && (
              <div className="alert alert-info" role="status">
                Verifying your invitation details...
              </div>
            )}

            {inviteDetails && (
              <div className="pending-account-chip" style={{ marginBottom: 14 }}>
                <div>
                  <strong>
                    Invited Role: {inviteDetails.role}
                  </strong>
                </div>
                <div className="pending-account-meta">
                  {inviteDetails.isCollegeScoped
                    ? `College Scope (Locked): ${inviteDetails.collegeCode ? `${inviteDetails.collegeCode} · ` : ''}${inviteDetails.collegeName}`
                    : `Portal Access: ${inviteDetails.role} Portal Only`}
                </div>
              </div>
            )}

            {step === 'email' && (
              <form onSubmit={handleSendOtp} className="auth-form" noValidate>
                <div className="auth-line-field">
                  <label htmlFor="regEmailInput" className="auth-line-label">
                    Email Address <span className="auth-required-mark" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="email"
                    id="regEmailInput"
                    className="auth-line-input"
                    placeholder="name@institution.edu"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    readOnly={Boolean(inviteDetails)}
                    autoComplete="email"
                    required
                  />
                </div>

                <div className="auth-line-field">
                  <label htmlFor="regNameInput" className="auth-line-label">
                    Full Name <span className="auth-required-mark" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="text"
                    id="regNameInput"
                    className="auth-line-input"
                    placeholder="Enter your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    onBlur={() => setFullName((prev) => formatFullName(prev))}
                    autoComplete="name"
                    maxLength={80}
                    required
                  />
                </div>

                <div className="auth-line-field">
                  <label htmlFor="regPhoneInput" className="auth-line-label">
                    Phone Number <span className="auth-required-mark" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="tel"
                    id="regPhoneInput"
                    className="auth-line-input"
                    inputMode="tel"
                    placeholder="Enter 10-digit mobile number"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s()-]/g, '').slice(0, 20))}
                    onBlur={() => setPhone((prev) => normalizePhoneInput(prev))}
                    autoComplete="tel"
                    maxLength={20}
                    required
                  />
                </div>

                {inviteDetails ? (
                  <div className="auth-line-field">
                    <label htmlFor="regLockedScope" className="auth-line-label">
                      {inviteDetails.isCollegeScoped ? 'Assigned Institution (Locked)' : 'Assigned Portal Access'}
                    </label>
                    <input
                      type="text"
                      id="regLockedScope"
                      className="auth-line-input"
                      value={
                        inviteDetails.isCollegeScoped
                          ? `${inviteDetails.collegeCode ? `${inviteDetails.collegeCode} · ` : ''}${inviteDetails.collegeName}`
                          : `${inviteDetails.role} Portal Only (No single-college restriction)`
                      }
                      readOnly
                    />
                  </div>
                ) : (
                  <>
                    <div className="auth-line-field">
                      <label htmlFor="regCollegeSelect" className="auth-line-label">
                        Institution <span className="auth-required-mark" aria-hidden="true">*</span>
                      </label>
                      <select
                        id="regCollegeSelect"
                        className="auth-line-select"
                        value={collegeId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCollegeId(val);
                          if (val !== '__OTHER__') {
                            setCustomCollegeName('');
                          }
                        }}
                        disabled={collegesLoading}
                        required
                      >
                        <option value="">
                          {collegesLoading
                            ? 'Loading participating institutions...'
                            : 'Select your college / institution...'}
                        </option>
                        {colleges.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.code} · {col.name}
                            {col.district ? ` (${col.district})` : ''}
                          </option>
                        ))}
                        <option value="__OTHER__">Others (Enter Your College Name)</option>
                      </select>
                      {collegesError && (
                        <div className="auth-field-retry-row">
                          <span className="auth-field-error-text">{collegesError}</span>
                          <button
                            type="button"
                            className="auth-qr-key-toggle"
                            onClick={() => loadColleges({ forceRefresh: true })}
                            disabled={collegesLoading}
                          >
                            Retry
                          </button>
                        </div>
                      )}
                    </div>

                    {collegeId === '__OTHER__' && (
                      <div className="auth-line-field">
                        <label htmlFor="regCustomCollegeInput" className="auth-line-label">
                          Write Your College Name
                        </label>
                        <textarea
                          id="regCustomCollegeInput"
                          className="auth-line-textarea"
                          rows={2}
                          placeholder="Enter your full college or institution name"
                          value={customCollegeName}
                          onChange={(e) => setCustomCollegeName(e.target.value)}
                          required
                        />
                      </div>
                    )}
                  </>
                )}

                <button type="submit" className="auth-primary-cta" disabled={submitting}>
                  <span>{submitting ? 'Sending Email OTP...' : 'Send Email OTP'}</span>
                </button>

                <div className="auth-footer-link-row">
                  <Link to="/login" className="auth-secondary-btn auth-full-btn">
                    Back to Login
                  </Link>
                </div>
              </form>
            )}

            {step === 'otp' && (
              <form onSubmit={handleVerifyOtp} className="auth-form" noValidate>
                {regAccount && (
                  <div className="pending-account-chip">
                    <div>
                      <strong>
                        {regAccount.fullName} · {regAccount.role}
                      </strong>
                    </div>
                    <div>{regAccount.email}</div>
                    {regAccount.college && (
                      <div className="pending-college-meta">
                        {regAccount.college.code} · {regAccount.college.name}
                      </div>
                    )}
                  </div>
                )}

                <div className="auth-line-field">
                  <label htmlFor="regOtpInput" className="auth-line-label">
                    6-Digit Email OTP
                  </label>
                  <input
                    type="text"
                    id="regOtpInput"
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
                  <span>{submitting ? 'Verifying OTP...' : 'Verify OTP & Show 2FA QR'}</span>
                </button>

                <div className="otp-actions-row">
                  <button
                    type="button"
                    className="auth-secondary-btn"
                    disabled={resending || cooldownSec > 0}
                    onClick={handleResendOtp}
                  >
                    {resending
                      ? 'Sending...'
                      : cooldownSec > 0
                      ? `Resend in ${cooldownSec}s`
                      : 'Resend OTP'}
                  </button>
                  <button type="button" className="auth-secondary-btn" onClick={handleChangeEmail}>
                    Change Email
                  </button>
                </div>
              </form>
            )}

            {step === '2fa' && (
              <form onSubmit={handleVerify2fa} className="auth-form" noValidate>
                <div className="auth-qr-card">
                  {qrDataUrl && (
                    <div className="auth-qr-frame">
                      <img
                        src={qrDataUrl}
                        alt="Scan this 2FA QR code using only Google Authenticator or Microsoft Authenticator"
                        className="auth-qr-img"
                      />
                    </div>
                  )}
                  <p className="auth-qr-instructions">
                    <strong>Use only Google Authenticator or Microsoft Authenticator</strong> to scan this QR code and receive your 6-digit verification code. Other authenticator apps are not supported.
                  </p>
                  <button
                    type="button"
                    className="auth-qr-key-toggle"
                    onClick={() => setShowManualKey((prev) => !prev)}
                  >
                    {showManualKey ? 'Hide setup key' : "Can't scan? Show setup key"}
                  </button>
                  {showManualKey && manualKey && (
                    <div className="auth-qr-manual">
                      <code>{manualKey}</code>
                    </div>
                  )}
                </div>

                <div className="auth-line-field">
                  <label htmlFor="totpCodeInput" className="auth-line-label">
                    6-Digit Code (Google / Microsoft Authenticator)
                  </label>
                  <input
                    type="text"
                    id="totpCodeInput"
                    className="otp-input"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="000000"
                    autoComplete="one-time-code"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                </div>

                <button type="submit" className="auth-primary-cta" disabled={submitting}>
                  <span>{submitting ? 'Verifying 2FA Code...' : 'Verify 2FA & Enter Dashboard'}</span>
                </button>

                <div className="auth-footer-link-row">
                  <button
                    type="button"
                    className="auth-secondary-btn auth-full-btn"
                    onClick={handleChangeEmail}
                  >
                    Start Over
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="auth-sheet-footer">
            Spheronix Technology Private Limited · Institutional Portal
          </div>
        </main>
      </div>
    </div>
  );
}
