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

module.exports = {
  generateSessionId,
  signSessionToken,
  verifySessionToken
};
