const { ADMIN_ROLES } = require('../config/constants');
const dataStore = require('./dataStore');
const rankingService = require('./rankingService');
const analyticsService = require('./analyticsService');
const { AppError } = require('../utils/responseUtils');
const { paginateArray } = require('../utils/validationUtils');

async function listColleges({
  search = '',
  district = '',
  performance = '',
  sortBy = 'rank',
  sortOrder = 'asc',
  page = 1,
  limit = 15,
  scopeOrUser = null
}) {
  const rankings = await rankingService.computeAllCollegeRankings(scopeOrUser);
  const sorted = rankingService.filterAndSortRankings(rankings, {
    search,
    district,
    performance,
    sortBy,
    sortOrder
  });
  return paginateArray(sorted, page, limit);
}

async function getCollegeById({ user, collegeId }) {
  if (!ADMIN_ROLES.includes(user.role) && user.collegeId !== collegeId) {
    throw new AppError(
      'Access denied. Representatives can only view their own college profile.',
      403,
      'COLLEGE_ACCESS_DENIED'
    );
  }

  const [college, rankings, strictRankings, students, registrations, users] = await Promise.all([
    dataStore.getCollegeById(collegeId, user),
    rankingService.computeAllCollegeRankings(user),
    rankingService.computeStrictLeaderboardRankings(user),
    dataStore.getStudents(user),
    dataStore.getRegistrations(user),
    dataStore.getUsers()
  ]);

  if (!college) {
    throw new AppError('College not found.', 404, 'COLLEGE_NOT_FOUND');
  }

  const rankInfo = rankings.find((r) => r.collegeId === collegeId);
  const strictRankInfo = strictRankings.find((r) => r.collegeId === collegeId);
  const collegeStudents = students.filter((s) => s.collegeId === collegeId);
  const collegeRegs = registrations.filter((r) => r.collegeId === collegeId);
  const studentMap = new Map(collegeStudents.map((s) => [s.id, s]));

  const representatives = users
    .filter((u) => u.collegeId === collegeId)
    .map((u) => ({
      fullName: u.fullName,
      email: u.email,
      role: u.role,
      designation: u.designation
    }));

  const recentRegistrations = [...collegeRegs]
    .sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt))
    .slice(0, 10)
    .map((reg) => {
      const student = studentMap.get(reg.studentId);
      return {
        studentId: reg.studentId,
        registrationId: reg.registrationId,
        fullName: student ? student.fullName : 'Unknown',
        email: student ? student.email : '',
        department: reg.department,
        event: reg.event,
        teamName: reg.teamName,
        status: reg.status,
        registeredAt: reg.registeredAt
      };
    });

  return {
    college,
    rankInfo: rankInfo
      ? {
          ...rankInfo,
          rank: strictRankInfo ? strictRankInfo.rank : rankInfo.rank,
          totalParticipatingColleges: strictRankings.length
        }
      : null,
    representatives,
    statusSummary: analyticsService.buildStatusSummary(collegeRegs),
    analytics: {
      byStatus: analyticsService.buildBreakdown(collegeRegs, 'status'),
      byDepartment: analyticsService.buildBreakdown(collegeRegs, 'department'),
      byEvent: analyticsService.buildBreakdown(collegeRegs, 'event')
    },
    recentRegistrations
  };
}

module.exports = {
  listColleges,
  getCollegeById
};
