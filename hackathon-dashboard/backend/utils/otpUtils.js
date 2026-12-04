const crypto = require('crypto');
const config = require('../config/env');

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(email, otp) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  return crypto
    .createHmac('sha256', config.otpPepper)
    .update(`${normalizedEmail}:${String(otp || '').trim()}`)
    .digest('hex');
}

function verifyOtpHash(email, otp, expectedHash) {
  const candidateHash = hashOtp(email, otp);
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  const expectedBuf = Buffer.from(String(expectedHash || ''), 'hex');
  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

module.exports = {
  generateOtp,
  hashOtp,
  verifyOtpHash
};
