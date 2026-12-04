const collegeService = require('./collegeService');
const analyticsService = require('./analyticsService');

async function getAdminSummary() {
  return analyticsService.getAdminDashboardSummary();
}

async function getAdminColleges(query = {}) {
  return collegeService.listColleges(query);
}

module.exports = {
  getAdminSummary,
  getAdminColleges
};
