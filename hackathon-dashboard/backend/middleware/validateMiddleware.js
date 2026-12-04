const { AppError } = require('../utils/responseUtils');
const { isValidEmail, isValidOtp } = require('../utils/validationUtils');

function validateSendOtp(req, res, next) {
  const { email } = req.body || {};
  if (!isValidEmail(email)) {
    return next(new AppError('Please provide a valid institutional email address.', 400, 'INVALID_EMAIL'));
  }
  return next();
}

function validateVerifyOtp(req, res, next) {
  const { email, otp } = req.body || {};
  if (!isValidEmail(email)) {
    return next(new AppError('Please provide a valid institutional email address.', 400, 'INVALID_EMAIL'));
  }
  if (!isValidOtp(otp)) {
    return next(new AppError('Please enter a valid 6-digit numeric OTP.', 400, 'INVALID_OTP_FORMAT'));
  }
  return next();
}

function validateVerify2fa(req, res, next) {
  const { email, code } = req.body || {};
  if (!isValidEmail(email)) {
    return next(new AppError('Please provide a valid institutional email address.', 400, 'INVALID_EMAIL'));
  }
  if (!isValidOtp(code)) {
    return next(
      new AppError('Please enter a valid 6-digit 2FA authenticator code.', 400, 'INVALID_2FA_FORMAT')
    );
  }
  return next();
}

module.exports = {
  validateSendOtp,
  validateVerifyOtp,
  validateVerify2fa
};
