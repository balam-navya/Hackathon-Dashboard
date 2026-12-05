const { ADMIN_ROLES } = require('../config/constants');
const analyticsService = require('../services/analyticsService');
const { AppError, sendSuccess } = require('../utils/responseUtils');

async function getDashboardSummary(req, res, next) {
  try {
    if (ADMIN_ROLES.includes(req.user.role)) {
      if (req.query.collegeId) {
        const data = await analyticsService.getCollegeDashboardSummary(req.query.collegeId, req.user);
        return sendSuccess(res, data, 'College dashboard summary retrieved.');
      }
      const data = await analyticsService.getAdminDashboardSummary(req.user);
      return sendSuccess(res, data, 'Admin dashboard summary retrieved.');
    }

    if (req.query.collegeId && req.query.collegeId !== req.user.collegeId) {
      throw new AppError(
        'Access denied. Representatives can only view their own college dashboard.',
        403,
        'COLLEGE_ACCESS_DENIED'
      );
    }

    const data = await analyticsService.getCollegeDashboardSummary(req.user.collegeId, req.user);
    return sendSuccess(res, data, 'College dashboard summary retrieved.');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboardSummary
};
