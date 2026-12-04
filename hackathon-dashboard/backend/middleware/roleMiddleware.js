const config = require('../config/env');
const { ROLES } = require('../config/constants');
const { AppError } = require('../utils/responseUtils');

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. This resource requires one of the following roles: ${allowedRoles.join(', ')}.`,
          403,
          'FORBIDDEN'
        )
      );
    }
    if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
      if (
        req.user.role === ROLES.SUPER_ADMIN &&
        !config.isAllowedSuperAdminEmail(req.user.email)
      ) {
        return next(
          new AppError(
            'Access denied. Only Super Admin emails configured in .env can open the Super Admin portal.',
            403,
            'ADMIN_EMAIL_NOT_IN_ENV'
          )
        );
      }
      if (
        req.user.role === ROLES.ADMIN &&
        !config.isAllowedAdminEmail(req.user.email)
      ) {
        return next(
          new AppError(
            'Access denied. Only Admin emails configured in .env can open the Admin portal.',
            403,
            'ADMIN_EMAIL_NOT_IN_ENV'
          )
        );
      }
    }
    return next();
  };
}

module.exports = {
  requireRoles
};
