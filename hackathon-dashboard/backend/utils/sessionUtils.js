const crypto = require('crypto');
const config = require('../config/env');

function generateSessionId() {
  return crypto.randomBytes(32).toString('hex');
}

function signSessionToken(sessionId) {
  const signature = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(sessionId)
    .digest('hex');
  return `${sessionId}.${signature}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [sessionId, providedSignature] = parts;
  if (!sessionId || !providedSignature) {
    return null;
  }
  const expectedSignature = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(sessionId)
    .digest('hex');

  const providedBuf = Buffer.from(providedSignature, 'hex');
  const expectedBuf = Buffer.from(expectedSignature, 'hex');

  if (providedBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }
  return sessionId;
}

function extractSessionToken(req, cookieName = config.sessionCookieName) {
  const cookieToken = req?.cookies?.[cookieName];
  if (cookieToken && typeof cookieToken === 'string') {
    return cookieToken.trim();
  }
  const authHeader = String(req?.headers?.authorization || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match && match[1]) {
    return match[1].trim();
  }
  return '';
}

function getSessionCookieOptions(req, { includeMaxAge = true } = {}) {
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = String(req?.headers?.origin || '').trim().toLowerCase();
  const isHttps = Boolean(
    req?.secure || forwardedProto === 'https' || origin.startsWith('https://')
  );

  return {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    ...(includeMaxAge ? { maxAge: config.sessionExpiryMs } : {}),
    path: '/'
  };
}

module.exports = {
  generateSessionId,
  signSessionToken,
  verifySessionToken,
  extractSessionToken,
  getSessionCookieOptions
};
