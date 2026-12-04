const config = require('../config/env');
const authService = require('../services/authService');
const { sendSuccess } = require('../utils/responseUtils');

async function sendOtp(req, res, next) {
  try {
    const forceEmailOtp = Boolean(req.body?.forceEmailOtp);
    const result = await authService.sendOtp(req.body.email, { forceEmailOtp });
    const message = result.emailSent
      ? 'Verification OTP generated and sent to your email.'
      : 'Use Google Authenticator or Microsoft Authenticator to enter your 6-digit code.';
    return sendSuccess(res, result, message);
  } catch (err) {
    return next(err);
  }
}

async function loginVerifyEmailOtp(req, res, next) {
  try {
    const { email, otp } = req.body || {};
    const result = await authService.verifyLoginEmailOtp(email, otp);
    return sendSuccess(
      res,
      result,
      'Email OTP verified. Scan the updated 2FA QR code using Google Authenticator or Microsoft Authenticator to confirm.'
    );
  } catch (err) {
    return next(err);
  }
}

async function loginConfirm2fa(req, res, next) {
  try {
    const { email, code } = req.body || {};
    const result = await authService.confirmLogin2fa(email, code);
    setSessionCookie(res, result.signedToken);

    return sendSuccess(
      res,
      {
        user: result.user,
        college: result.college,
        expiresAt: result.expiresAt
      },
      'Updated 2FA confirmed. Authentication successful.'
    );
  } catch (err) {
    return next(err);
  }
}

function setSessionCookie(res, signedToken) {
  res.cookie(config.sessionCookieName, signedToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    maxAge: config.sessionExpiryMs,
    path: '/'
  });
}

async function verifyOtp(req, res, next) {
  try {
    const { email, otp } = req.body;
    const result = await authService.verifyOtp(email, otp);
    setSessionCookie(res, result.signedToken);

    return sendSuccess(
      res,
      {
        user: result.user,
        college: result.college,
        expiresAt: result.expiresAt
      },
      'Authentication successful.'
    );
  } catch (err) {
    return next(err);
  }
}

async function demoLogin(_req, res, next) {
  try {
    const result = await authService.demoLogin();
    setSessionCookie(res, result.signedToken);

    return sendSuccess(
      res,
      {
        user: result.user,
        college: result.college,
        expiresAt: result.expiresAt
      },
      'Demo session started.'
    );
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res, next) {
  try {
    const token = req.cookies?.[config.sessionCookieName];
    await authService.logout(token);
    res.clearCookie(config.sessionCookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production',
      path: '/'
    });
    return sendSuccess(res, { loggedOut: true }, 'Logged out successfully.');
  } catch (err) {
    return next(err);
  }
}

async function getSession(req, res, next) {
  try {
    const token = req.cookies?.[config.sessionCookieName];
    if (!token) {
      return sendSuccess(
        res,
        { authenticated: false, user: null, college: null, session: null },
        'No active session.'
      );
    }

    const session = await authService.getAuthenticatedSession(token);
    if (!session) {
      res.clearCookie(config.sessionCookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.nodeEnv === 'production',
        path: '/'
      });
      return sendSuccess(
        res,
        { authenticated: false, user: null, college: null, session: null },
        'Session expired.'
      );
    }

    return sendSuccess(
      res,
      {
        authenticated: true,
        user: session.user,
        college: session.college,
        session: {
          sessionId: session.sessionId,
          expiresAt: session.expiresAt
        }
      },
      'Authenticated session active.'
    );
  } catch (err) {
    return next(err);
  }
}

async function getMe(req, res, next) {
  try {
    return sendSuccess(
      res,
      {
        user: req.user,
        college: req.college,
        session: req.session
      },
      'Authenticated session active.'
    );
  } catch (err) {
    return next(err);
  }
}

async function getRegistrationColleges(_req, res, next) {
  try {
    let colleges = await authService.getPublicRegistrationColleges();
    if (colleges.length === 0 && typeof require('../services/dataStore').refresh === 'function') {
      await require('../services/dataStore').refresh();
      colleges = await authService.getPublicRegistrationColleges();
    }
    return sendSuccess(res, { items: colleges }, 'Participating colleges retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function getInviteDetails(req, res, next) {
  try {
    const data = await authService.getInvitationDetails(req.query.token);
    return sendSuccess(res, data, 'Invitation details verified.');
  } catch (err) {
    return next(err);
  }
}

async function registerSendOtp(req, res, next) {
  try {
    const { email, fullName, phone, collegeId, customCollegeName, inviteToken } = req.body || {};
    const result = await authService.sendRegistrationOtp({
      email,
      fullName,
      phone,
      collegeId,
      customCollegeName,
      inviteToken
    });
    return sendSuccess(res, result, 'Registration verification OTP generated successfully.');
  } catch (err) {
    return next(err);
  }
}

async function registerVerifyOtp(req, res, next) {
  try {
    const { email, otp } = req.body || {};
    const result = await authService.verifyRegistrationOtp({ email, otp });
    return sendSuccess(
      res,
      result,
      'Email OTP verified. Scan the 2FA QR code using only Google Authenticator or Microsoft Authenticator to continue.'
    );
  } catch (err) {
    return next(err);
  }
}

async function registerVerify2fa(req, res, next) {
  try {
    const { email, code } = req.body || {};
    const result = await authService.verifyRegistration2fa({ email, code });
    setSessionCookie(res, result.signedToken);

    return sendSuccess(
      res,
      {
        user: result.user,
        college: result.college,
        expiresAt: result.expiresAt
      },
      'Registration and 2FA setup complete.'
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  sendOtp,
  verifyOtp,
  loginVerifyEmailOtp,
  loginConfirm2fa,
  demoLogin,
  logout,
  getSession,
  getMe,
  getRegistrationColleges,
  getInviteDetails,
  registerSendOtp,
  registerVerifyOtp,
  registerVerify2fa
};
