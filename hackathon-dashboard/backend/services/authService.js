const crypto = require('crypto');
const config = require('../config/env');
const { ROLES, ADMIN_ROLES } = require('../config/constants');
const db = require('../config/db');
const dataStore = require('./dataStore');
const emailService = require('./emailService');
const { AppError } = require('../utils/responseUtils');
const { isValidEmail, normalizePhone, isValidPhone } = require('../utils/validationUtils');
const { normalizeCollegeDoc, normalizeCollegeNameKey, normalizeRole } = require('../config/mongoSchemaMap');
const { generateOtp, hashOtp, verifyOtpHash } = require('../utils/otpUtils');
const {
  generateTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri,
  generateQrDataUrl
} = require('../utils/totpUtils');
const {
  generateSessionId,
  signSessionToken,
  verifySessionToken
} = require('../utils/sessionUtils');

const DEMO_PORTAL_USER = {
  id: 'USR-DEMO-VIEWER',
  fullName: 'Demo Portal User',
  email: 'demo@spheronix.local',
  role: ROLES.ADMIN,
  collegeId: null,
  designation: 'Portal Preview',
  isActive: true
};

const otpStore = new Map();
const sessionStore = new Map();
const registrationStore = new Map();
const login2faStore = new Map();

function useMongoAuthStore() {
  return config.dataSource === 'mongodb';
}

function hashInvitationToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function isUserScopeValid(user) {
  if (!user || !user.isActive) return false;
  if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
    if (user.role === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(user.email)) {
      return false;
    }
    if (user.role === ROLES.ADMIN && !config.isAllowedAdminEmail(user.email)) {
      return false;
    }
  }
  if (!ADMIN_ROLES.includes(user.role) && !user.collegeId) {
    return false;
  }
  return true;
}

function assertUserAccessScope(user) {
  if (!user || !user.isActive) {
    throw new AppError(
      'This email is not registered as an authorized representative or administrator.',
      404,
      'UNAUTHORIZED_EMAIL'
    );
  }
  if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
    if (user.role === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(user.email)) {
      throw new AppError(
        'Access denied. Only Super Admin emails configured in .env can access the Super Admin portal.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
    if (user.role === ROLES.ADMIN && !config.isAllowedAdminEmail(user.email)) {
      throw new AppError(
        'Access denied. Only Admin emails configured in .env can access the Admin portal.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
  }
  if (!ADMIN_ROLES.includes(user.role) && !user.collegeId) {
    throw new AppError(
      `Your ${user.role} account is not assigned to an institution yet. Please contact an administrator.`,
      403,
      'COLLEGE_NOT_ASSIGNED'
    );
  }
}

async function getDashboardCollection(collectionName) {
  const dashboardDb = await db.getDb('dashboard');
  if (!dashboardDb) {
    throw new AppError(
      'Dashboard authentication database is not connected. Verify DASHBOARD_MONGODB_URI.',
      503,
      'DATABASE_UNAVAILABLE'
    );
  }
  return dashboardDb.collection(collectionName);
}

function toTimestampMs(val) {
  if (!val) return 0;
  return val instanceof Date ? val.getTime() : Number(val);
}

async function getOtpRecord(email) {
  if (!useMongoAuthStore()) {
    return otpStore.get(email) || null;
  }
  const col = await getDashboardCollection('otp_tokens');
  const doc = await col.findOne({ email });
  if (!doc) return null;
  return {
    otpHash: doc.otpHash,
    expiresAt: toTimestampMs(doc.expiresAt),
    attempts: Number(doc.attempts || 0),
    maxAttempts: Number(doc.maxAttempts || config.otpMaxAttempts),
    resendAvailableAt: toTimestampMs(doc.resendAvailableAt)
  };
}

async function saveOtpRecord(email, record) {
  if (!useMongoAuthStore()) {
    otpStore.set(email, record);
    return;
  }
  const col = await getDashboardCollection('otp_tokens');
  await col.updateOne(
    { email },
    {
      $set: {
        email,
        otpHash: record.otpHash,
        expiresAt: new Date(record.expiresAt),
        attempts: record.attempts,
        maxAttempts: record.maxAttempts,
        resendAvailableAt: new Date(record.resendAvailableAt),
        updatedAt: new Date()
      }
    },
    { upsert: true }
  );
}

async function incrementOtpAttempts(email, nextAttempts) {
  if (!useMongoAuthStore()) {
    const rec = otpStore.get(email);
    if (rec) rec.attempts = nextAttempts;
    return;
  }
  const col = await getDashboardCollection('otp_tokens');
  await col.updateOne({ email }, { $set: { attempts: nextAttempts } });
}

async function deleteOtpRecord(email) {
  if (!useMongoAuthStore()) {
    otpStore.delete(email);
    return;
  }
  const col = await getDashboardCollection('otp_tokens');
  await col.deleteOne({ email });
}

async function saveSessionRecord(sessionRecord) {
  if (!useMongoAuthStore()) {
    sessionStore.set(sessionRecord.sessionId, sessionRecord);
    return;
  }
  const col = await getDashboardCollection('user_sessions');
  await col.insertOne({
    sessionId: sessionRecord.sessionId,
    userId: sessionRecord.userId,
    email: sessionRecord.email,
    role: sessionRecord.role,
    collegeId: sessionRecord.collegeId,
    createdAt: new Date(sessionRecord.createdAt),
    expiresAt: new Date(sessionRecord.expiresAt)
  });
}

async function getSessionRecord(sessionId) {
  if (!useMongoAuthStore()) {
    return sessionStore.get(sessionId) || null;
  }
  const col = await getDashboardCollection('user_sessions');
  const doc = await col.findOne({ sessionId });
  if (!doc) return null;
  return {
    sessionId: doc.sessionId,
    userId: doc.userId,
    email: doc.email,
    role: doc.role,
    collegeId: doc.collegeId,
    createdAt: toTimestampMs(doc.createdAt),
    expiresAt: toTimestampMs(doc.expiresAt)
  };
}

async function deleteSessionRecord(sessionId) {
  if (!useMongoAuthStore()) {
    sessionStore.delete(sessionId);
    return;
  }
  const col = await getDashboardCollection('user_sessions');
  await col.deleteOne({ sessionId });
}

async function getRegistrationRecord(email) {
  if (!useMongoAuthStore()) {
    return registrationStore.get(email) || null;
  }
  const col = await getDashboardCollection('registration_requests');
  const doc = await col.findOne({ email });
  if (!doc) return null;
  return {
    email: doc.email,
    userId: doc.userId,
    fullName: doc.fullName,
    phone: doc.phone || '',
    role: doc.role,
    collegeId: doc.collegeId ?? null,
    customCollege: doc.customCollege || null,
    designation: doc.designation,
    otpHash: doc.otpHash,
    otpVerified: Boolean(doc.otpVerified),
    totpSecret: doc.totpSecret || '',
    otpExpiresAt: toTimestampMs(doc.otpExpiresAt),
    expiresAt: toTimestampMs(doc.expiresAt),
    attempts: Number(doc.attempts || 0),
    maxAttempts: Number(doc.maxAttempts || config.otpMaxAttempts),
    resendAvailableAt: toTimestampMs(doc.resendAvailableAt)
  };
}

async function refreshUsersCache() {
  if (typeof dataStore.refreshUsersOnly === 'function') {
    await dataStore.refreshUsersOnly();
  } else if (typeof dataStore.refresh === 'function') {
    await dataStore.refresh();
  }
}

async function saveRegistrationRecord(email, record) {
  if (!useMongoAuthStore()) {
    registrationStore.set(email, record);
    return;
  }
  const col = await getDashboardCollection('registration_requests');
  await col.updateOne(
    { email },
    {
      $set: {
        email,
        userId: record.userId,
        fullName: record.fullName,
        phone: record.phone || '',
        role: record.role,
        collegeId: record.collegeId ?? null,
        customCollege: record.customCollege || null,
        designation: record.designation,
        otpHash: record.otpHash,
        otpVerified: Boolean(record.otpVerified),
        totpSecret: record.totpSecret || '',
        otpExpiresAt: new Date(record.otpExpiresAt),
        expiresAt: new Date(record.expiresAt),
        attempts: record.attempts,
        maxAttempts: record.maxAttempts,
        resendAvailableAt: new Date(record.resendAvailableAt),
        updatedAt: new Date()
      }
    },
    { upsert: true }
  );
}

async function deleteRegistrationRecord(email) {
  if (!useMongoAuthStore()) {
    registrationStore.delete(email);
    return;
  }
  const col = await getDashboardCollection('registration_requests');
  await col.deleteOne({ email });
}

async function getLogin2faRecord(email) {
  if (!useMongoAuthStore()) {
    return login2faStore.get(email) || null;
  }
  const col = await getDashboardCollection('login_2fa_updates');
  const doc = await col.findOne({ email });
  if (!doc) return null;
  return {
    email: doc.email,
    totpSecret: doc.totpSecret || '',
    attempts: Number(doc.attempts || 0),
    maxAttempts: Number(doc.maxAttempts || config.otpMaxAttempts),
    expiresAt: toTimestampMs(doc.expiresAt)
  };
}

async function saveLogin2faRecord(email, record) {
  if (!useMongoAuthStore()) {
    login2faStore.set(email, record);
    return;
  }
  const col = await getDashboardCollection('login_2fa_updates');
  await col.updateOne(
    { email },
    {
      $set: {
        email,
        totpSecret: record.totpSecret,
        attempts: record.attempts,
        maxAttempts: record.maxAttempts,
        expiresAt: new Date(record.expiresAt),
        updatedAt: new Date()
      }
    },
    { upsert: true }
  );
}

async function deleteLogin2faRecord(email) {
  if (!useMongoAuthStore()) {
    login2faStore.delete(email);
    return;
  }
  const col = await getDashboardCollection('login_2fa_updates');
  await col.deleteOne({ email });
}

function sanitizeUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    collegeId: user.collegeId,
    designation: user.designation,
    totpEnabled: Boolean(user.totpEnabled)
  };
}

async function deliverOtpViaEmail({ email, fullName, role, otp, expiresInSeconds }) {
  const emailConfigured =
    typeof emailService.isEmailConfigured === 'function'
      ? emailService.isEmailConfigured()
      : emailService.isSmtpConfigured();

  if (!emailConfigured) {
    throw new AppError(
      'Email OTP delivery is not configured. Set RESEND_API_KEY or SMTP_HOST, SMTP_USER, and SMTP_PASS in .env to send verification codes by email.',
      503,
      'SMTP_NOT_CONFIGURED'
    );
  }

  let delivery;
  try {
    delivery = await emailService.sendOtpEmail({
      to: email,
      fullName,
      role,
      otp,
      expiresInMinutes: Math.max(1, Math.round(expiresInSeconds / 60))
    });
  } catch (err) {
    throw new AppError(
      `Failed to send OTP email: ${err.message}`,
      502,
      'EMAIL_DELIVERY_FAILED'
    );
  }

  if (!delivery || !delivery.sent) {
    throw new AppError(
      'Failed to deliver OTP email.',
      502,
      'EMAIL_DELIVERY_FAILED'
    );
  }

  return delivery;
}

async function sendOtp(rawEmail, { forceEmailOtp = false } = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const user = await dataStore.findUserByEmail(email);

  assertUserAccessScope(user);

  if (user.totpEnabled && user.totpSecret && !forceEmailOtp) {
    const otpauthUri = buildOtpAuthUri({ email: user.email, secret: user.totpSecret });
    const qrDataUrl = await generateQrDataUrl(otpauthUri);
    return {
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      authMethod: 'totp',
      requiresAuthenticator: true,
      totpEnabled: true,
      emailSent: false,
      deliveryMethod: 'authenticator',
      qrDataUrl,
      manualKey: user.totpSecret,
      otpauthUri
    };
  }

  const now = Date.now();
  const existing = await getOtpRecord(email);
  if (existing && now < existing.resendAvailableAt) {
    const retryAfterSeconds = Math.ceil((existing.resendAvailableAt - now) / 1000);
    throw new AppError(
      `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
      429,
      'OTP_RESEND_COOLDOWN',
      { retryAfterSeconds }
    );
  }

  const otp = generateOtp();
  const otpHash = hashOtp(email, otp);
  const expiresInSeconds = Math.floor(config.otpExpiryMs / 1000);

  const delivery = await deliverOtpViaEmail({
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    otp,
    expiresInSeconds
  });

  await saveOtpRecord(email, {
    otpHash,
    expiresAt: now + config.otpExpiryMs,
    attempts: 0,
    maxAttempts: config.otpMaxAttempts,
    resendAvailableAt: now + config.otpResendCooldownMs
  });

  return {
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    authMethod: 'email_otp',
    requiresAuthenticator: Boolean(user.totpEnabled),
    totpEnabled: Boolean(user.totpEnabled),
    willUpdateQr: Boolean(user.totpEnabled),
    expiresInSeconds,
    resendCooldownSeconds: Math.floor(config.otpResendCooldownMs / 1000),
    emailSent: true,
    deliveryMethod: delivery.method
  };
}

async function validateAndConsumeEmailOtp(email, otp, now = Date.now()) {
  const record = await getOtpRecord(email);
  if (!record) {
    throw new AppError(
      'No active OTP found for this email. Please request a new OTP.',
      400,
      'OTP_NOT_FOUND'
    );
  }

  if (now > record.expiresAt) {
    await deleteOtpRecord(email);
    throw new AppError(
      'Your OTP has expired. Please request a new verification code.',
      401,
      'OTP_EXPIRED'
    );
  }

  if (record.attempts >= record.maxAttempts) {
    await deleteOtpRecord(email);
    throw new AppError(
      'Maximum OTP verification attempts exceeded. Please request a new OTP.',
      429,
      'OTP_MAX_ATTEMPTS'
    );
  }

  const isEmailOtpMatch = verifyOtpHash(email, otp, record.otpHash);

  if (!isEmailOtpMatch) {
    const nextAttempts = record.attempts + 1;
    await incrementOtpAttempts(email, nextAttempts);
    const remainingAttempts = Math.max(0, record.maxAttempts - nextAttempts);

    if (remainingAttempts === 0) {
      await deleteOtpRecord(email);
      throw new AppError(
        'Incorrect OTP. Maximum verification attempts exceeded; please request a new OTP.',
        429,
        'OTP_MAX_ATTEMPTS',
        { remainingAttempts: 0 }
      );
    }

    throw new AppError(
      `Invalid OTP. ${remainingAttempts} attempt(s) remaining.`,
      401,
      'INVALID_OTP',
      { remainingAttempts }
    );
  }

  await deleteOtpRecord(email);
}

async function verifyOtp(rawEmail, rawOtp) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const otp = String(rawOtp || '').trim();

  const user = await dataStore.findUserByEmail(email);
  if (!user || !user.isActive) {
    throw new AppError('Authorized account not found for this email.', 404, 'UNAUTHORIZED_EMAIL');
  }
  assertUserAccessScope(user);

  const now = Date.now();

  if (user.totpEnabled && user.totpSecret) {
    const attemptKey = `totp:${email}`;
    const existingLock = await getOtpRecord(attemptKey);
    if (existingLock && now <= existingLock.expiresAt && existingLock.attempts >= existingLock.maxAttempts) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existingLock.expiresAt - now) / 1000));
      throw new AppError(
        `Too many invalid authenticator attempts. Please wait ${retryAfterSeconds} seconds before trying again.`,
        429,
        'TOTP_MAX_ATTEMPTS',
        { retryAfterSeconds }
      );
    }

    const isTotpMatch = verifyTotpCode(user.totpSecret, otp, { window: 1 });
    if (!isTotpMatch) {
      const prevAttempts = existingLock && now <= existingLock.expiresAt ? existingLock.attempts : 0;
      const nextAttempts = prevAttempts + 1;
      const maxAttempts = config.otpMaxAttempts;
      const remainingAttempts = Math.max(0, maxAttempts - nextAttempts);

      await saveOtpRecord(attemptKey, {
        otpHash: 'totp-attempt-lock',
        expiresAt: now + config.otpExpiryMs,
        attempts: nextAttempts,
        maxAttempts,
        resendAvailableAt: now
      });

      if (remainingAttempts === 0) {
        throw new AppError(
          'Incorrect authenticator code. Maximum verification attempts exceeded; please wait before trying again.',
          429,
          'TOTP_MAX_ATTEMPTS',
          { remainingAttempts: 0 }
        );
      }

      throw new AppError(
        `Invalid authenticator code. Enter the 6-digit code from Google Authenticator or Microsoft Authenticator (${remainingAttempts} attempt(s) remaining).`,
        401,
        'INVALID_2FA_CODE',
        { remainingAttempts }
      );
    }

    if (existingLock) {
      await deleteOtpRecord(attemptKey);
    }
    await recordUserLoginInDashboardDb(user, now);
    return createUserSession(user, now);
  }

  await validateAndConsumeEmailOtp(email, otp, now);
  await recordUserLoginInDashboardDb(user, now);
  return createUserSession(user, now);
}

async function verifyLoginEmailOtp(rawEmail, rawOtp) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const otp = String(rawOtp || '').trim();

  const user = await dataStore.findUserByEmail(email);
  if (!user || !user.isActive) {
    throw new AppError('Authorized account not found for this email.', 404, 'UNAUTHORIZED_EMAIL');
  }
  assertUserAccessScope(user);

  const now = Date.now();
  await validateAndConsumeEmailOtp(email, otp, now);

  const newTotpSecret = generateTotpSecret();
  const otpauthUri = buildOtpAuthUri({ email: user.email, secret: newTotpSecret });
  const qrDataUrl = await generateQrDataUrl(otpauthUri);

  await saveLogin2faRecord(email, {
    email: user.email,
    totpSecret: newTotpSecret,
    attempts: 0,
    maxAttempts: config.otpMaxAttempts,
    expiresAt: now + 15 * 60 * 1000
  });

  return {
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    qrDataUrl,
    manualKey: newTotpSecret,
    otpauthUri,
    updatedQr: true
  };
}

async function confirmLogin2fa(rawEmail, rawCode) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const code = String(rawCode || '').trim();

  const user = await dataStore.findUserByEmail(email);
  if (!user || !user.isActive) {
    throw new AppError('Authorized account not found for this email.', 404, 'UNAUTHORIZED_EMAIL');
  }
  assertUserAccessScope(user);

  const record = await getLogin2faRecord(email);
  if (!record || !record.totpSecret) {
    throw new AppError(
      'Please request and confirm your email OTP before verifying the updated 2FA QR code.',
      400,
      'LOGIN_2FA_NOT_READY'
    );
  }

  const now = Date.now();
  if (now > record.expiresAt) {
    await deleteLogin2faRecord(email);
    throw new AppError(
      'Your QR update session expired. Please request a new email OTP.',
      401,
      'LOGIN_2FA_EXPIRED'
    );
  }

  if (record.attempts >= record.maxAttempts) {
    await deleteLogin2faRecord(email);
    throw new AppError(
      'Maximum 2FA verification attempts exceeded. Please request a new email OTP.',
      429,
      'TOTP_MAX_ATTEMPTS'
    );
  }

  const isValid2fa = verifyTotpCode(record.totpSecret, code, { window: 1 });
  if (!isValid2fa) {
    const nextAttempts = record.attempts + 1;
    await saveLogin2faRecord(email, { ...record, attempts: nextAttempts });
    const remainingAttempts = Math.max(0, record.maxAttempts - nextAttempts);

    if (remainingAttempts === 0) {
      await deleteLogin2faRecord(email);
      throw new AppError(
        'Incorrect 6-digit 2FA code. Maximum attempts exceeded; please request a new email OTP.',
        429,
        'TOTP_MAX_ATTEMPTS',
        { remainingAttempts: 0 }
      );
    }

    throw new AppError(
      `Invalid 6-digit code. Enter the code from Google Authenticator or Microsoft Authenticator (${remainingAttempts} attempt(s) remaining).`,
      401,
      'INVALID_2FA_CODE',
      { remainingAttempts }
    );
  }

  await deleteLogin2faRecord(email);
  await deleteOtpRecord(`totp:${email}`);

  const updatedUser = {
    ...user,
    totpEnabled: true,
    totpSecret: record.totpSecret
  };

  if (useMongoAuthStore()) {
    const usersCol = await getDashboardCollection('users');
    const logsCol = await getDashboardCollection('login_logs');
    const existing = await usersCol.findOne({ email: user.email });
    const loginCount = Number(existing?.loginCount || 0) + 1;

    await usersCol.updateOne(
      { email: user.email },
      {
        $set: {
          id: existing?.id || user.id,
          fullName: existing?.fullName || user.fullName,
          email: user.email,
          role: existing?.role || user.role,
          collegeId: existing?.collegeId ?? user.collegeId ?? null,
          designation: existing?.designation || user.designation,
          isActive: existing?.isActive !== false,
          totpEnabled: true,
          totpSecret: record.totpSecret,
          lastLoginAt: new Date(now),
          loginCount,
          updatedAt: new Date(now)
        },
        $setOnInsert: {
          source: 'login-email-otp-updated-2fa',
          createdAt: new Date(now)
        }
      },
      { upsert: true }
    );

    await logsCol.insertOne({
      email: user.email,
      userId: existing?.id || user.id,
      role: existing?.role || user.role,
      collegeId: existing?.collegeId ?? user.collegeId ?? null,
      method: 'login-email-otp-updated-2fa',
      loggedInAt: new Date(now)
    });
  }

  await refreshUsersCache();

  return createUserSession(updatedUser, now);
}

async function recordUserLoginInDashboardDb(user, now = Date.now()) {
  if (!useMongoAuthStore() || !user || !user.email) {
    return;
  }
  const usersCol = await getDashboardCollection('users');
  const logsCol = await getDashboardCollection('login_logs');

  const existing = await usersCol.findOne({ email: user.email });
  const loginCount = Number(existing?.loginCount || 0) + 1;

  await usersCol.updateOne(
    { email: user.email },
    {
      $set: {
        id: existing?.id || user.id,
        fullName: existing?.fullName || user.fullName,
        email: user.email,
        role: existing?.role || user.role,
        collegeId: existing?.collegeId ?? user.collegeId ?? null,
        designation: existing?.designation || user.designation,
        isActive: existing?.isActive !== false,
        lastLoginAt: new Date(now),
        loginCount,
        updatedAt: new Date(now)
      },
      $setOnInsert: {
        source: String(user.id || '').startsWith('college:')
          ? 'external-college-sync'
          : 'external-user-sync',
        createdAt: new Date(now)
      }
    },
    { upsert: true }
  );

  await logsCol.insertOne({
    email: user.email,
    userId: existing?.id || user.id,
    role: existing?.role || user.role,
    collegeId: existing?.collegeId ?? user.collegeId ?? null,
    loggedInAt: new Date(now)
  });
}

async function listPortalUsers() {
  if (!useMongoAuthStore()) {
    return dataStore.getUsers();
  }
  const usersCol = await getDashboardCollection('users');
  const docs = await usersCol.find({}).toArray();
  return docs
    .map((u) => ({
      ...sanitizeUser(u),
      isActive: u.isActive !== false,
      source: u.source || 'dashboard',
      loginCount: Number(u.loginCount || 0),
      lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
      updatedAt: u.updatedAt ? new Date(u.updatedAt).toISOString() : null
    }))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

async function findExistingDashboardUser(email) {
  if (!useMongoAuthStore()) {
    return null;
  }
  const usersCol = await getDashboardCollection('users');
  const doc = await usersCol.findOne({ email });
  if (!doc) return null;
  return {
    id: doc.id || String(doc._id || ''),
    fullName: doc.fullName || email.split('@')[0],
    email: String(doc.email || email).trim().toLowerCase(),
    role: normalizeRole(doc.role) || ROLES.TPO,
    collegeId: doc.collegeId ?? null,
    designation: doc.designation && !/^(principal|college representative)$/i.test(doc.designation)
      ? doc.designation
      : 'TPO',
    isActive: doc.isActive !== false,
    totpEnabled: Boolean(doc.totpEnabled)
  };
}

function isSameCollegeReference(collegeA, collegeB, rawRefA = '', rawRefB = '') {
  const idA = String(collegeA?.id || rawRefA || '').trim().toLowerCase();
  const idB = String(collegeB?.id || rawRefB || '').trim().toLowerCase();
  if (idA && idB && idA === idB) return true;

  if (collegeA && Array.isArray(collegeA.aliasIds) && idB) {
    if (collegeA.aliasIds.some((aid) => String(aid).toLowerCase() === idB)) return true;
  }
  if (collegeB && Array.isArray(collegeB.aliasIds) && idA) {
    if (collegeB.aliasIds.some((aid) => String(aid).toLowerCase() === idA)) return true;
  }

  const nameA = normalizeCollegeNameKey(collegeA?.name || rawRefA);
  const nameB = normalizeCollegeNameKey(collegeB?.name || rawRefB);
  if (nameA && nameB && nameA === nameB) return true;

  const shortA = normalizeCollegeNameKey(collegeA?.shortName);
  const shortB = normalizeCollegeNameKey(collegeB?.shortName);
  if (shortA && nameB && shortA === nameB) return true;
  if (nameA && shortB && nameA === shortB) return true;

  const codeA = String(collegeA?.code || '').trim().toLowerCase();
  const codeB = String(collegeB?.code || '').trim().toLowerCase();
  if (codeA && codeB && codeA === codeB) return true;

  return false;
}

async function registerPortalUser({
  email: rawEmail,
  fullName,
  role = ROLES.TPO,
  collegeId = null,
  designation = '',
  isActive = true
} = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    throw new AppError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
  }

  const validRoles = Object.values(ROLES);
  if (!validRoles.includes(role)) {
    throw new AppError(
      `Invalid role. Allowed roles: ${validRoles.join(', ')}.`,
      400,
      'INVALID_ROLE'
    );
  }
  if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
    if (role === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(email)) {
      throw new AppError(
        'Super Admin access is restricted to emails listed in SUPER_ADMIN_EMAILS in .env.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
    if (role === ROLES.ADMIN && !config.isAllowedAdminEmail(email)) {
      throw new AppError(
        'Admin access is restricted to emails listed in ADMIN_EMAILS in .env.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
  }

  let resolvedCollege = null;
  if (role !== ROLES.ADMIN) {
    const requestedCollegeId = String(collegeId || '').trim();
    if (!requestedCollegeId) {
      throw new AppError(
        'collegeId is required for non-Admin institutional accounts.',
        400,
        'COLLEGE_REQUIRED'
      );
    }
    const colleges = await getAllLookupCollegesForAuth();
    const refLower = requestedCollegeId.toLowerCase();
    resolvedCollege =
      colleges.find(
        (c) =>
          c.id.toLowerCase() === refLower ||
          (Array.isArray(c.aliasIds) && c.aliasIds.some((aid) => aid.toLowerCase() === refLower)) ||
          c.code.toLowerCase() === refLower ||
          c.name.toLowerCase() === refLower
      ) || null;
    if (!resolvedCollege) {
      throw new AppError(
        `College "${requestedCollegeId}" not found in connected read-only databases.`,
        404,
        'COLLEGE_NOT_FOUND'
      );
    }
  }

  const usersCol = await getDashboardCollection('users');
  const existing = await usersCol.findOne({ email });
  const existingStoreUser = await dataStore.findUserByEmail(email);
  const existingCollegeId = existing?.collegeId ?? existingStoreUser?.collegeId ?? null;
  if (existingCollegeId && role !== ROLES.ADMIN && resolvedCollege) {
    const existingCollege = await dataStore.getCollegeById(existingCollegeId);
    if (!isSameCollegeReference(existingCollege, resolvedCollege, existingCollegeId, resolvedCollege.id)) {
      const existingLabel = existingCollege
        ? `${existingCollege.name}${existingCollege.code ? ` (${existingCollege.code})` : ''}`
        : existingCollegeId;
      throw new AppError(
        `This email (${email}) is already registered with ${existingLabel}. An already registered email cannot be registered with another college.`,
        409,
        'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE',
        { existingCollegeId, existingCollegeName: existingCollege?.name || existingCollegeId }
      );
    }
  }

  const now = new Date();
  const resolvedId =
    existing?.id ||
    `USR-${role === ROLES.ADMIN ? 'ADMIN' : 'REP'}-${Date.now().toString(36).toUpperCase()}`;

  const docToSave = {
    id: resolvedId,
    fullName: String(fullName || '').trim() || existing?.fullName || email.split('@')[0],
    email,
    role,
    collegeId: role === ROLES.ADMIN ? null : resolvedCollege.id,
    designation: String(designation || '').trim() || existing?.designation || role,
    isActive: isActive !== false,
    updatedAt: now
  };

  await usersCol.updateOne(
    { email },
    {
      $set: docToSave,
      $setOnInsert: {
        source: 'dashboard-registered',
        loginCount: 0,
        createdAt: now
      }
    },
    { upsert: true }
  );

  await refreshUsersCache();

  return {
    user: sanitizeUser(docToSave),
    college: resolvedCollege
  };
}

async function createUserSession(user, now = Date.now()) {
  const sessionId = generateSessionId();
  const expiresAt = now + config.sessionExpiryMs;
  await saveSessionRecord({
    sessionId,
    userId: user.id,
    email: user.email,
    role: user.role,
    collegeId: user.collegeId,
    createdAt: now,
    expiresAt
  });

  const signedToken = signSessionToken(sessionId);
  const college = user.collegeId ? await resolveAnyCollegeById(user.collegeId) : null;

  return {
    signedToken,
    expiresAt: new Date(expiresAt).toISOString(),
    user: sanitizeUser(user),
    college
  };
}

async function demoLogin() {
  if (
    process.env.DISABLE_DEMO_LOGIN === 'true' ||
    (typeof config.isStrictAdminAllowlistEnabled === 'function' &&
      config.isStrictAdminAllowlistEnabled() &&
      !config.isAllowedAdminEmail(DEMO_PORTAL_USER.email))
  ) {
    throw new AppError('Demo login is disabled in this environment.', 403, 'DEMO_LOGIN_DISABLED');
  }
  return createUserSession(DEMO_PORTAL_USER);
}

async function getAuthenticatedSession(signedToken) {
  const sessionId = verifySessionToken(signedToken);
  if (!sessionId) {
    return null;
  }

  const session = await getSessionRecord(sessionId);
  if (!session) {
    return null;
  }

  if (Date.now() > session.expiresAt) {
    await deleteSessionRecord(sessionId);
    return null;
  }

  let user =
    session.userId === DEMO_PORTAL_USER.id
      ? DEMO_PORTAL_USER
      : await dataStore.findUserById(session.userId);
  if (!user && session.email) {
    user = await dataStore.findUserByEmail(session.email);
  }
  if (!isUserScopeValid(user)) {
    await deleteSessionRecord(sessionId);
    return null;
  }

  const college = user.collegeId ? await resolveAnyCollegeById(user.collegeId) : null;

  return {
    sessionId,
    expiresAt: new Date(session.expiresAt).toISOString(),
    user: sanitizeUser(user),
    college
  };
}

async function logout(signedToken) {
  const sessionId = verifySessionToken(signedToken);
  if (sessionId) {
    await deleteSessionRecord(sessionId);
  }
}

async function getPublicRegistrationColleges() {
  const colleges = await getAllLookupCollegesForAuth();
  const deduped = [];
  const seenKeys = new Set();
  for (const c of colleges) {
    if (!c || !c.id) continue;
    const key = normalizeCollegeNameKey(c.name) || c.name.toLowerCase();
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push({
      id: c.id,
      code: c.code || '',
      name: c.name,
      district: c.district || '',
      state: c.state || ''
    });
  }
  return deduped.sort((a, b) => a.name.localeCompare(b.name));
}

async function getAllLookupCollegesForAuth() {
  const [curated, overall] = await Promise.all([
    dataStore.getColleges('curated'),
    dataStore.getColleges('cluster2')
  ]);
  const merged = [];
  const seenIds = new Set();
  for (const c of [...curated, ...overall]) {
    if (c && c.id && !seenIds.has(c.id)) {
      seenIds.add(c.id);
      merged.push(c);
    }
  }
  if (useMongoAuthStore()) {
    try {
      const customCol = await getDashboardCollection('custom_colleges');
      const customDocs = await customCol.find({}).toArray();
      for (const raw of customDocs) {
        const norm = normalizeCollegeDoc(raw);
        if (norm && norm.id && !seenIds.has(norm.id)) {
          seenIds.add(norm.id);
          merged.push(norm);
        }
      }
    } catch (_err) {
      // Ignore custom_colleges read fallback errors
    }
  }
  return merged;
}

async function resolveAnyCollegeById(collegeId) {
  const cleanId = String(collegeId || '').trim();
  if (!cleanId) return null;
  const direct = await dataStore.getCollegeById(cleanId);
  if (direct) return direct;
  return resolveCollegeMatch(cleanId);
}

async function resolveCollegeMatch(collegeId) {
  const ref = String(collegeId || '').trim();
  if (!ref) return null;
  const colleges = await getAllLookupCollegesForAuth();
  const refLower = ref.toLowerCase();
  const refKey = normalizeCollegeNameKey(ref);
  return (
    colleges.find(
      (c) =>
        c.id.toLowerCase() === refLower ||
        (Array.isArray(c.aliasIds) && c.aliasIds.some((aid) => aid.toLowerCase() === refLower)) ||
        c.code.toLowerCase() === refLower ||
        c.name.toLowerCase() === refLower ||
        c.shortName.toLowerCase() === refLower ||
        (refKey && normalizeCollegeNameKey(c.name) === refKey)
    ) || null
  );
}

function formatFullName(raw = '') {
  return String(raw || '')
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

function buildCustomCollegeRecord(rawName) {
  const cleanName = String(rawName || '').replace(/\s+/g, ' ').trim();
  const codeBase = cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
  return normalizeCollegeDoc({
    id: cleanName,
    name: cleanName,
    shortName: cleanName,
    code: codeBase || 'OTHER',
    type: 'Participating Institution'
  });
}

async function getInvitationDetails(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) {
    throw new AppError('Invitation token is required.', 400, 'INVITE_TOKEN_REQUIRED');
  }
  if (!useMongoAuthStore()) {
    throw new AppError('Invitation database is unavailable.', 503, 'DATABASE_UNAVAILABLE');
  }

  const usersCol = await getDashboardCollection('users');
  const tokenHash = hashInvitationToken(token);
  const doc = await usersCol.findOne({ invitationTokenHash: tokenHash });
  if (!doc) {
    throw new AppError(
      'This invitation link is invalid or has already been used.',
      404,
      'INVITE_INVALID'
    );
  }
  if (doc.isActive === false) {
    throw new AppError(
      'Access for this invited account has been removed by an administrator.',
      403,
      'ACCOUNT_INACTIVE'
    );
  }
  if (
    doc.invitationTokenExpiresAt &&
    new Date(doc.invitationTokenExpiresAt).getTime() < Date.now()
  ) {
    throw new AppError(
      'This invitation link has expired. Please ask an administrator to resend your invitation.',
      410,
      'INVITE_EXPIRED'
    );
  }

  const email = String(doc.email || '').trim().toLowerCase();
  const role = normalizeRole(doc.role) || ROLES.TPO;
  if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
    if (role === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(email)) {
      throw new AppError(
        'Access denied. Super Admin invites require the email to be configured in .env.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
    if (role === ROLES.ADMIN && !config.isAllowedAdminEmail(email)) {
      throw new AppError(
        'Access denied. Admin invites require the email to be configured in .env.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
  }

  const isCollegeScoped = !ADMIN_ROLES.includes(role);
  let college = null;
  if (isCollegeScoped && doc.collegeId) {
    college = await resolveAnyCollegeById(doc.collegeId);
    if (!college && doc.customCollegeName) {
      college = buildCustomCollegeRecord(doc.customCollegeName);
    }
  }
  if (isCollegeScoped && !college) {
    throw new AppError(
      'This invitation does not have a valid institution assigned. Please contact an administrator.',
      400,
      'COLLEGE_NOT_ASSIGNED'
    );
  }

  return {
    email,
    fullName: doc.fullName || '',
    phone: String(doc.phone || doc.mobile || '').trim(),
    role,
    isCollegeScoped,
    collegeId: isCollegeScoped ? college.id : null,
    collegeName: isCollegeScoped ? college.name : '',
    collegeCode: isCollegeScoped ? college.code : '',
    totpEnabled: Boolean(doc.totpEnabled),
    accountActivated: Boolean(doc.accountActivated || doc.totpEnabled)
  };
}

async function sendRegistrationOtp({
  email: rawEmail,
  fullName = '',
  phone = '',
  collegeId = '',
  customCollegeName = '',
  inviteToken = ''
} = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    throw new AppError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
  }

  let inviteDetails = null;
  if (String(inviteToken || '').trim()) {
    inviteDetails = await getInvitationDetails(inviteToken);
    if (inviteDetails.email !== email) {
      throw new AppError(
        `This invitation link was issued strictly for ${inviteDetails.email}.`,
        403,
        'INVITE_EMAIL_MISMATCH'
      );
    }
  }

  const now = Date.now();
  const existingReq = await getRegistrationRecord(email);
  if (existingReq && now < existingReq.resendAvailableAt) {
    const retryAfterSeconds = Math.ceil((existingReq.resendAvailableAt - now) / 1000);
    throw new AppError(
      `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
      429,
      'OTP_RESEND_COOLDOWN',
      { retryAfterSeconds }
    );
  }

  const existingDashboardUser = await findExistingDashboardUser(email);
  const existingStoreUser = await dataStore.findUserByEmail(email);
  const existingUser = existingDashboardUser || existingStoreUser;
  if (existingUser && !existingUser.isActive) {
    throw new AppError('This account is inactive. Please contact an administrator.', 403, 'ACCOUNT_INACTIVE');
  }

  const formattedInputName = formatFullName(fullName);
  if (!formattedInputName && !existingUser?.fullName) {
    throw new AppError('Please enter your full name.', 400, 'FULL_NAME_REQUIRED');
  }
  if (formattedInputName && !isValidFullName(formattedInputName)) {
    throw new AppError(
      'Please enter a valid full name (at least 2 letters; only letters, spaces, dots, hyphens, and apostrophes are allowed).',
      400,
      'INVALID_FULL_NAME'
    );
  }

  const cleanPhone = normalizePhone(phone);
  if (cleanPhone && !isValidPhone(cleanPhone)) {
    throw new AppError(
      'Please enter a valid phone number (10 to 15 digits).',
      400,
      'INVALID_PHONE'
    );
  }

  const selectedId = String(collegeId || '').trim();
  const typedCustom = String(customCollegeName || '').replace(/\s+/g, ' ').trim();

  let requestedCollege = null;
  let customCollegeToSave = null;
  if (selectedId === '__OTHER__' || (!selectedId && typedCustom)) {
    if (typedCustom.length < 3) {
      throw new AppError(
        'Please enter your college / institution name (at least 3 characters).',
        400,
        'CUSTOM_COLLEGE_REQUIRED'
      );
    }
    const existingMatch = await resolveCollegeMatch(typedCustom);
    if (existingMatch) {
      requestedCollege = existingMatch;
    } else {
      customCollegeToSave = buildCustomCollegeRecord(typedCustom);
      requestedCollege = customCollegeToSave;
    }
  } else if (selectedId) {
    let chosen = await resolveCollegeMatch(selectedId);
    if (
      !chosen &&
      inviteDetails?.isCollegeScoped &&
      inviteDetails.collegeId &&
      selectedId.toLowerCase() === String(inviteDetails.collegeId).toLowerCase() &&
      inviteDetails.collegeName
    ) {
      chosen = {
        id: inviteDetails.collegeId,
        code: inviteDetails.collegeCode || '',
        name: inviteDetails.collegeName,
        shortName: inviteDetails.collegeName
      };
    }
    if (!chosen) {
      throw new AppError(
        'Selected college was not found in the database.',
        404,
        'COLLEGE_NOT_FOUND'
      );
    }
    requestedCollege = chosen;
  }

  const existingCollegeId =
    inviteDetails?.collegeId ??
    existingDashboardUser?.collegeId ??
    existingStoreUser?.collegeId ??
    null;
  const existingCollege = existingCollegeId
    ? (await resolveAnyCollegeById(existingCollegeId)) ||
      (inviteDetails?.collegeId && inviteDetails?.collegeName
        ? {
            id: inviteDetails.collegeId,
            code: inviteDetails.collegeCode || '',
            name: inviteDetails.collegeName
          }
        : null)
    : null;
  const existingRole =
    inviteDetails?.role || existingDashboardUser?.role || existingStoreUser?.role || null;
  const existingCollegeLabel = existingCollege
    ? `${existingCollege.name}${existingCollege.code ? ` (${existingCollege.code})` : ''}`
    : existingCollegeId || '';

  if (existingUser && requestedCollege) {
    if (ADMIN_ROLES.includes(existingRole) && !existingCollegeId) {
      throw new AppError(
        `This email (${email}) is already registered as ${existingRole} and cannot be registered with a college.`,
        inviteDetails ? 403 : 409,
        inviteDetails ? 'INVITE_ROLE_MISMATCH' : 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE'
      );
    }
    if (
      existingCollegeId &&
      !isSameCollegeReference(existingCollege, requestedCollege, existingCollegeId, requestedCollege.id)
    ) {
      throw new AppError(
        inviteDetails
          ? `This invitation is locked to ${existingCollegeLabel}. You can only access this portal through your invited college.`
          : `This email (${email}) is already registered with ${existingCollegeLabel}. An already registered email cannot be registered with another college.`,
        inviteDetails ? 403 : 409,
        inviteDetails ? 'INVITE_COLLEGE_MISMATCH' : 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE',
        {
          existingCollegeId,
          existingCollegeName: existingCollege?.name || existingCollegeId
        }
      );
    }
  }

  if (existingDashboardUser && existingDashboardUser.totpEnabled) {
    throw new AppError(
      `This email (${email}) is already registered${existingCollegeLabel ? ` with ${existingCollegeLabel}` : ''}. Please sign in from the Login page.`,
      409,
      'EMAIL_ALREADY_REGISTERED',
      {
        existingCollegeId,
        existingCollegeName: existingCollege?.name || existingCollegeId
      }
    );
  }

  let resolvedRole = normalizeRole(existingRole) || ROLES.TPO;
  if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
    if (resolvedRole === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(email)) {
      throw new AppError(
        'Access denied. Only Super Admin emails configured in .env can activate Super Admin accounts.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
    if (resolvedRole === ROLES.ADMIN && !config.isAllowedAdminEmail(email)) {
      throw new AppError(
        'Access denied. Only Admin emails configured in .env can activate Admin accounts.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
  }

  let resolvedCollegeId = ADMIN_ROLES.includes(resolvedRole) ? null : existingCollegeId ?? null;
  let resolvedCollege = ADMIN_ROLES.includes(resolvedRole) ? null : existingCollege;

  if (!ADMIN_ROLES.includes(resolvedRole) && !resolvedCollege) {
    if (!requestedCollege) {
      throw new AppError(
        'Please select your institution (or choose Others to enter your college name).',
        400,
        'COLLEGE_REQUIRED'
      );
    }
    resolvedCollege = requestedCollege;
    resolvedCollegeId = requestedCollege.id;
  } else {
    customCollegeToSave = null;
  }

  if (!cleanPhone && !existingUser?.phone && (!existingUser || Boolean(formattedInputName || collegeId))) {
    throw new AppError('Please enter your phone number.', 400, 'PHONE_REQUIRED');
  }

  const resolvedFullName = formattedInputName || existingUser?.fullName || email.split('@')[0];
  const resolvedPhone = cleanPhone || existingUser?.phone || '';
  const resolvedDesignation =
    existingUser?.designation ||
    (resolvedRole === ROLES.SUPER_ADMIN
      ? 'Super Administrator'
      : resolvedRole === ROLES.ADMIN
      ? 'System Administrator'
      : resolvedRole);
  const resolvedUserId =
    existingUser?.id || `USR-REP-${Date.now().toString(36).toUpperCase()}`;

  const otp = generateOtp();
  const otpHash = hashOtp(email, otp);
  const expiresInSeconds = Math.floor(config.otpExpiryMs / 1000);

  const delivery = await deliverOtpViaEmail({
    email,
    fullName: resolvedFullName,
    role: resolvedRole,
    otp,
    expiresInSeconds
  });

  await saveRegistrationRecord(email, {
    email,
    userId: resolvedUserId,
    fullName: resolvedFullName,
    phone: resolvedPhone,
    role: resolvedRole,
    collegeId: resolvedCollegeId,
    customCollege: customCollegeToSave,
    designation: resolvedDesignation,
    otpHash,
    otpVerified: false,
    totpSecret: '',
    otpExpiresAt: now + config.otpExpiryMs,
    expiresAt: now + Math.max(config.otpExpiryMs * 3, 15 * 60 * 1000),
    attempts: 0,
    maxAttempts: config.otpMaxAttempts,
    resendAvailableAt: now + config.otpResendCooldownMs
  });

  return {
    email,
    fullName: resolvedFullName,
    phone: resolvedPhone,
    role: resolvedRole,
    college: resolvedCollege
      ? { id: resolvedCollege.id, code: resolvedCollege.code, name: resolvedCollege.name }
      : null,
    expiresInSeconds,
    resendCooldownSeconds: Math.floor(config.otpResendCooldownMs / 1000),
    emailSent: true,
    deliveryMethod: delivery.method
  };
}

async function verifyRegistrationOtp({ email: rawEmail, otp: rawOtp } = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const otp = String(rawOtp || '').trim();

  const record = await getRegistrationRecord(email);
  if (!record) {
    throw new AppError(
      'No pending registration found for this email. Please start registration again.',
      400,
      'REGISTRATION_NOT_FOUND'
    );
  }

  const now = Date.now();
  if (now > record.otpExpiresAt) {
    throw new AppError(
      'Your email OTP has expired. Please request a new verification code.',
      401,
      'OTP_EXPIRED'
    );
  }

  if (record.attempts >= record.maxAttempts) {
    await deleteRegistrationRecord(email);
    throw new AppError(
      'Maximum OTP verification attempts exceeded. Please restart registration.',
      429,
      'OTP_MAX_ATTEMPTS'
    );
  }

  const isMatch = verifyOtpHash(email, otp, record.otpHash);
  if (!isMatch) {
    const nextAttempts = record.attempts + 1;
    await saveRegistrationRecord(email, { ...record, attempts: nextAttempts });
    const remainingAttempts = Math.max(0, record.maxAttempts - nextAttempts);

    if (remainingAttempts === 0) {
      await deleteRegistrationRecord(email);
      throw new AppError(
        'Incorrect OTP. Maximum verification attempts exceeded; please restart registration.',
        429,
        'OTP_MAX_ATTEMPTS',
        { remainingAttempts: 0 }
      );
    }

    throw new AppError(
      `Invalid OTP. ${remainingAttempts} attempt(s) remaining.`,
      401,
      'INVALID_OTP',
      { remainingAttempts }
    );
  }

  const totpSecret = record.totpSecret || generateTotpSecret();
  const otpauthUri = buildOtpAuthUri({ email, secret: totpSecret });
  const qrDataUrl = await generateQrDataUrl(otpauthUri);

  await saveRegistrationRecord(email, {
    ...record,
    otpVerified: true,
    totpSecret,
    attempts: 0,
    expiresAt: now + 15 * 60 * 1000
  });

  const college =
    record.customCollege ||
    (record.collegeId ? await resolveAnyCollegeById(record.collegeId) : null);

  return {
    email,
    fullName: record.fullName,
    role: record.role,
    college: college ? { id: college.id, code: college.code, name: college.name } : null,
    qrDataUrl,
    manualKey: totpSecret,
    otpauthUri
  };
}

async function verifyRegistration2fa({ email: rawEmail, code: rawCode } = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  const code = String(rawCode || '').trim();

  const record = await getRegistrationRecord(email);
  if (!record || !record.otpVerified || !record.totpSecret) {
    throw new AppError(
      'Please verify your email OTP before confirming your 2FA code.',
      400,
      'REGISTRATION_2FA_NOT_READY'
    );
  }

  const now = Date.now();
  if (now > record.expiresAt) {
    await deleteRegistrationRecord(email);
    throw new AppError(
      'Registration session expired. Please restart registration.',
      401,
      'REGISTRATION_EXPIRED'
    );
  }

  if (record.attempts >= record.maxAttempts) {
    await deleteRegistrationRecord(email);
    throw new AppError(
      'Maximum 2FA verification attempts exceeded. Please restart registration.',
      429,
      'TOTP_MAX_ATTEMPTS'
    );
  }

  const isValid2fa = verifyTotpCode(record.totpSecret, code, { window: 1 });
  if (!isValid2fa) {
    const nextAttempts = record.attempts + 1;
    await saveRegistrationRecord(email, { ...record, attempts: nextAttempts });
    const remainingAttempts = Math.max(0, record.maxAttempts - nextAttempts);

    if (remainingAttempts === 0) {
      await deleteRegistrationRecord(email);
      throw new AppError(
        'Incorrect 6-digit 2FA code. Maximum attempts exceeded; please restart registration.',
        429,
        'TOTP_MAX_ATTEMPTS',
        { remainingAttempts: 0 }
      );
    }

    throw new AppError(
      `Invalid 6-digit 2FA code. ${remainingAttempts} attempt(s) remaining.`,
      401,
      'INVALID_2FA_CODE',
      { remainingAttempts }
    );
  }

  await deleteRegistrationRecord(email);

  const userDoc = {
    id: record.userId,
    fullName: record.fullName,
    email,
    phone: record.phone || '',
    role: record.role,
    collegeId: record.collegeId ?? null,
    designation: record.designation,
    isActive: true,
    accountActivated: true,
    totpEnabled: true,
    totpSecret: record.totpSecret
  };

  if (useMongoAuthStore()) {
    const usersCol = await getDashboardCollection('users');
    const logsCol = await getDashboardCollection('login_logs');
    const existing = await usersCol.findOne({ email });
    if (existing) {
      if (
        existing.collegeId &&
        userDoc.collegeId &&
        !isSameCollegeReference(null, null, existing.collegeId, userDoc.collegeId)
      ) {
        const existingCol = await dataStore.getCollegeById(existing.collegeId);
        const existingLabel = existingCol ? `${existingCol.name} (${existingCol.code})` : existing.collegeId;
        throw new AppError(
          `This email (${email}) is already registered with ${existingLabel}. An already registered email cannot be registered with another college.`,
          409,
          'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE'
        );
      }
      if (existing.totpEnabled) {
        throw new AppError(
          `This email (${email}) is already registered. Please sign in from the Login page.`,
          409,
          'EMAIL_ALREADY_REGISTERED'
        );
      }
    }

    if (record.customCollege && record.customCollege.id) {
      const customCols = await getDashboardCollection('custom_colleges');
      await customCols.updateOne(
        { id: record.customCollege.id },
        {
          $set: {
            ...record.customCollege,
            isCustom: true,
            createdByEmail: email,
            updatedAt: new Date(now)
          },
          $setOnInsert: {
            createdAt: new Date(now)
          }
        },
        { upsert: true }
      );
    }

    const loginCount = Number(existing?.loginCount || 0) + 1;
    const finalRole = existing?.role || userDoc.role;
    const finalCollegeId = ADMIN_ROLES.includes(finalRole)
      ? null
      : existing?.collegeId ?? userDoc.collegeId;
    userDoc.role = finalRole;
    userDoc.collegeId = finalCollegeId;
    userDoc.designation = existing?.designation || userDoc.designation;

    await usersCol.updateOne(
      { email },
      {
        $set: {
          id: existing?.id || userDoc.id,
          fullName: userDoc.fullName,
          email,
          phone: userDoc.phone || existing?.phone || '',
          role: finalRole,
          collegeId: finalCollegeId,
          customCollegeName: record.customCollege?.name || existing?.customCollegeName || '',
          designation: existing?.designation || userDoc.designation,
          isActive: true,
          accountActivated: true,
          invitationTokenHash: null,
          invitationTokenExpiresAt: null,
          totpEnabled: true,
          totpSecret: record.totpSecret,
          registeredAt: existing?.registeredAt || new Date(now),
          lastLoginAt: new Date(now),
          loginCount,
          updatedAt: new Date(now)
        },
        $setOnInsert: {
          source: 'self-registered-2fa',
          createdAt: new Date(now)
        }
      },
      { upsert: true }
    );

    await logsCol.insertOne({
      email,
      userId: existing?.id || userDoc.id,
      role: finalRole,
      collegeId: finalCollegeId,
      method: 'register-2fa',
      loggedInAt: new Date(now)
    });
  }

  await refreshUsersCache();

  return createUserSession(userDoc, now);
}

module.exports = {
  sendOtp,
  verifyOtp,
  verifyLoginEmailOtp,
  confirmLogin2fa,
  demoLogin,
  getAuthenticatedSession,
  logout,
  listPortalUsers,
  registerPortalUser,
  getPublicRegistrationColleges,
  getInvitationDetails,
  sendRegistrationOtp,
  verifyRegistrationOtp,
  verifyRegistration2fa
};
