const userManagementService = require('../services/userManagementService');
const { parsePagination } = require('../utils/validationUtils');
const { sendSuccess } = require('../utils/responseUtils');

async function listUsers(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query, 25, 1000);
    const data = await userManagementService.listManagedUsers({
      search: req.query.search || '',
      role: req.query.role || '',
      status: req.query.status || '',
      page,
      limit
    });
    return sendSuccess(res, data, 'Super Admin user directory retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const target = decodeURIComponent(req.params.id || '');
    const user = await userManagementService.superAdminUpdateUser({
      target,
      updates: req.body || {},
      actingUser: req.user
    });
    return sendSuccess(res, { user }, 'User account updated successfully.');
  } catch (err) {
    return next(err);
  }
}

async function deleteUser(req, res, next) {
  try {
    const target = decodeURIComponent(req.params.id || '');
    const result = await userManagementService.deleteMails({
      ids: [target],
      actingUser: req.user
    });
    if (result.blocked?.length && result.deletedCount === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'DELETE_BLOCKED', message: result.blocked[0].reason }
      });
    }
    return sendSuccess(res, result, 'User account deleted permanently.');
  } catch (err) {
    return next(err);
  }
}

async function bulkDeleteUsers(req, res, next) {
  try {
    const { emails, ids } = req.body || {};
    const result = await userManagementService.deleteMails({
      emails,
      ids,
      actingUser: req.user
    });
    return sendSuccess(res, result, 'Selected user accounts deleted permanently.');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listUsers,
  updateUser,
  deleteUser,
  bulkDeleteUsers
};
