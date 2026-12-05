const db = require('../config/db');
const dataStore = require('./dataStore');
const collegeService = require('./collegeService');
const analyticsService = require('./analyticsService');
const { AppError } = require('../utils/responseUtils');

async function getAdminSummary(user = null) {
  return analyticsService.getAdminDashboardSummary(user);
}

async function getAdminColleges(query = {}, user = null) {
  return collegeService.listColleges({ ...query, scopeOrUser: user });
}

async function deleteCollege({ collegeId, actingUser = null } = {}) {
  const cleanId = String(collegeId || '').trim();
  if (!cleanId) {
    throw new AppError('College ID is required.', 400, 'COLLEGE_ID_REQUIRED');
  }

  const college = await dataStore.getCollegeById(cleanId, actingUser);
  if (!college) {
    throw new AppError('College not found.', 404, 'COLLEGE_NOT_FOUND');
  }

  const dashboardDb = await db.getDb('dashboard');
  if (!dashboardDb) {
    throw new AppError(
      'Dashboard database is not connected.',
      503,
      'DATABASE_UNAVAILABLE'
    );
  }

  const aliasIds = Array.from(
    new Set([college.id, ...(Array.isArray(college.aliasIds) ? college.aliasIds : [])].filter(Boolean))
  );
  const now = new Date();

  await dashboardDb.collection('deleted_colleges').updateOne(
    { collegeId: college.id },
    {
      $set: {
        collegeId: college.id,
        aliasIds,
        code: college.code || '',
        name: college.name || '',
        deletedBy: actingUser?.email || '',
        deletedAt: now
      }
    },
    { upsert: true }
  );

  await dashboardDb.collection('custom_colleges').deleteOne({ id: college.id });

  if (typeof dataStore.refresh === 'function') {
    await dataStore.refresh();
  }

  return {
    deletedCollegeId: college.id,
    deletedCollegeName: college.name,
    code: college.code || ''
  };
}

module.exports = {
  getAdminSummary,
  getAdminColleges,
  deleteCollege
};
