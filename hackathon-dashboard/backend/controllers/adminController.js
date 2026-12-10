const adminService = require('../services/adminService');
const authService = require('../services/authService');
const userManagementService = require('../services/userManagementService');
const { parsePagination } = require('../utils/validationUtils');
const { sendSuccess } = require('../utils/responseUtils');

async function getAdminSummary(req, res, next) {
  try {
    const data = await adminService.getAdminSummary(req.user);
    return sendSuccess(res, data, 'Admin summary retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function getAdminColleges(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query, 10, 500);
    const data = await adminService.getAdminColleges(
      {
        search: req.query.search || '',
        sortBy: req.query.sortBy || 'rank',
        sortOrder: req.query.sortOrder || 'asc',
        page,
        limit
      },
      req.user
    );
    return sendSuccess(res, data, 'Admin college statistics retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function getAdminUsers(_req, res, next) {
  try {
    const users = await authService.listPortalUsers();
    return sendSuccess(res, { items: users, total: users.length }, 'Portal user credentials retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function registerPortalUser(req, res, next) {
  try {
    const result = await authService.registerPortalUser(req.body || {});
    return sendSuccess(
      res,
      result,
      'User credentials saved in dashboard auth database.',
      201
    );
  } catch (err) {
    return next(err);
  }
}

async function listMails(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query, 25, 1000);
    const data = await userManagementService.listManagedUsers({
      search: req.query.search || '',
      role: req.query.role || '',
      status: req.query.status || '',
      page,
      limit
    });
    return sendSuccess(res, data, 'Mail list retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function addSingleMail(req, res, next) {
  try {
    const mail = await userManagementService.addSingleMail({
      ...(req.body || {}),
      actingUser: req.user
    });
    return sendSuccess(res, { item: mail }, 'Mail added to database successfully.', 201);
  } catch (err) {
    return next(err);
  }
}

async function addBulkMails(req, res, next) {
  try {
    const { fileBase64, fileName, defaultCollegeId, defaultRole } = req.body || {};
    const result = await userManagementService.addBulkMails({
      fileBase64,
      fileName,
      defaultCollegeId,
      defaultRole,
      actingUser: req.user
    });
    return sendSuccess(
      res,
      result,
      `${result.addedCount} mail(s) added from Excel sheet.`,
      201
    );
  } catch (err) {
    return next(err);
  }
}

async function deleteMails(req, res, next) {
  try {
    const { emails, ids } = req.body || {};
    const result = await userManagementService.deleteMails({
      emails,
      ids,
      actingUser: req.user
    });
    return sendSuccess(res, result, `${result.deletedCount} mail(s) deleted permanently.`);
  } catch (err) {
    return next(err);
  }
}

async function sendInvitations(req, res, next) {
  try {
    const { emails, onlyUnsent } = req.body || {};
    const portalUrl = req.headers.origin || '';
    const result = await userManagementService.sendInvitations({
      emails,
      onlyUnsent: Boolean(onlyUnsent),
      portalUrl
    });
    return sendSuccess(
      res,
      result,
      `${result.sentCount} invitation(s) sent.`
    );
  } catch (err) {
    return next(err);
  }
}

async function setMailAccess(req, res, next) {
  try {
    const target = decodeURIComponent(req.params.id || '');
    const { isActive } = req.body || {};
    const item = await userManagementService.setUserAccess({
      target,
      isActive: Boolean(isActive),
      actingUser: req.user
    });
    return sendSuccess(
      res,
      { item },
      item.isActive ? 'Account access activated.' : 'Account access removed.'
    );
  } catch (err) {
    return next(err);
  }
}

async function deleteAdminCollege(req, res, next) {
  try {
    const collegeId = decodeURIComponent(req.params.id || '');
    const data = await adminService.deleteCollege({
      collegeId,
      actingUser: req.user
    });
    return sendSuccess(
      res,
      data,
      `Deleted college "${data.deletedCollegeName}" from the portal rank table.`
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAdminSummary,
  getAdminColleges,
  deleteAdminCollege,
  getAdminUsers,
  registerPortalUser,
  listMails,
  addSingleMail,
  addBulkMails,
  deleteMails,
  sendInvitations,
  setMailAccess
};
