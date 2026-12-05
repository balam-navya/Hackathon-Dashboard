const config = require('../config/env');
const authService = require('../services/authService');
const { AppError } = require('../utils/responseUtils');
const { extractSessionToken, getSessionCookieOptions } = require('../utils/sessionUtils');

async function requireAuth(req, res, next) {
  try {
    const token = extractSessionToken(req, config.sessionCookieName);
    if (!token) {
      return next(new AppError('Authentication required. Please log in.', 401, 'UNAUTHORIZED'));
    }

    const session = await authService.getAuthenticatedSession(token);
    if (!session) {
      res.clearCookie(
        config.sessionCookieName,
        getSessionCookieOptions(req, { includeMaxAge: false })
      );
      return next(
        new AppError('Your session has expired or is invalid. Please log in again.', 401, 'SESSION_EXPIRED')
      );
    }

    req.user = session.user;
    req.college = session.college;
    req.session = {
      sessionId: session.sessionId,
      expiresAt: session.expiresAt
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requireAuth
};
