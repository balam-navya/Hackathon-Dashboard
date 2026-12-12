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
  const isAdmin = ADMIN_ROLES.includes(user?.role);
  if (!isAdmin && user.collegeId !== collegeId) {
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

  const sortedRegs = [...collegeRegs].sort((a, b) => {
    const aDone = rankingService.isStrictCompletedRegistration(a) ? 1 : 0;
    const bDone = rankingService.isStrictCompletedRegistration(b) ? 1 : 0;
    if (bDone !== aDone) return bDone - aDone;
    return new Date(b.registeredAt) - new Date(a.registeredAt);
  });

  const teams = [];
  const individuals = [];
  let completedTeamCount = 0;
  let pendingTeamCount = 0;
  let completedTeamStudents = 0;
  let pendingTeamStudents = 0;
  let completedIndividualCount = 0;
  let pendingIndividualCount = 0;

  for (const reg of sortedRegs) {
    const student = studentMap.get(reg.studentId);
    const isCompleted = rankingService.isStrictCompletedRegistration(reg);
    const statusLabel = isCompleted ? 'Completed' : 'Pending';
    const studentCount = Math.max(1, Number(reg.teamMemberCount) || 1);

    if (reg.participationType === 'Team') {
      if (isCompleted) {
        completedTeamCount += 1;
        completedTeamStudents += studentCount;
      } else {
        pendingTeamCount += 1;
        pendingTeamStudents += studentCount;
      }
      if (isAdmin) {
        const leaderInfo = {
          name: reg.leader?.name || (student ? student.fullName : '') || reg.teamName || 'Team Leader',
          email: reg.leader?.email || (student ? student.email : '') || '',
          phone: reg.leader?.phone || (student ? student.phone : '') || '',
          rollNumber: reg.leader?.rollNumber || '',
          branch: reg.leader?.branch || reg.department || '',
          currentYear: reg.leader?.currentYear || (student ? student.yearOfStudy : '') || '',
          college: reg.leader?.college || reg.rawCollegeName || college.name,
          participantId: reg.leader?.participantId || reg.participantId || ''
        };
        const rawMembers = Array.isArray(reg.teamMembers) ? reg.teamMembers : [];
        const teamMembers = rawMembers.map((m) => ({
          name: m.name || 'Team Member',
          email: m.email || '',
          phone: m.phone || '',
          rollNumber: m.rollNumber || '',
          branch: m.branch || reg.department || '',
          currentYear: m.currentYear || '',
          college: m.college || leaderInfo.college || college.name,
          participantId: m.participantId || ''
        }));
        teams.push({
          registrationId: reg.registrationId,
          teamId: reg.teamId || reg.registrationId,
          teamName: reg.teamName || 'Team',
          status: statusLabel,
          rawStatus: reg.status,
          paymentStatus: reg.paymentStatus || '',
          isCompleted,
          studentCount,
          department: reg.department,
          event: reg.event,
          projectSelected: reg.projectSelected || reg.event || '',
          taskSelected: reg.taskSelected || '',
          registeredAt: reg.registeredAt,
          leader: leaderInfo,
          teamMembers
        });
      }
    } else {
      if (isCompleted) {
        completedIndividualCount += 1;
      } else {
        pendingIndividualCount += 1;
      }
      if (isAdmin) {
        individuals.push({
          registrationId: reg.registrationId,
          studentId: reg.studentId,
          participantId: reg.participantId || reg.leader?.participantId || '',
          fullName: reg.leader?.name || (student ? student.fullName : 'Student'),
          email: reg.leader?.email || (student ? student.email : '') || '',
          phone: reg.leader?.phone || (student ? student.phone : '') || '',
          rollNumber: reg.leader?.rollNumber || '',
          branch: reg.leader?.branch || reg.department || '',
          currentYear: reg.leader?.currentYear || (student ? student.yearOfStudy : '') || '',
          college: reg.leader?.college || reg.rawCollegeName || college.name,
          department: reg.department,
          event: reg.event,
          projectSelected: reg.projectSelected || reg.event || '',
          taskSelected: reg.taskSelected || '',
          status: statusLabel,
          rawStatus: reg.status,
          paymentStatus: reg.paymentStatus || '',
          isCompleted,
          registeredAt: reg.registeredAt
        });
      }
    }
  }

  const totalTeams = completedTeamCount + pendingTeamCount;
  const totalTeamStudents = completedTeamStudents + pendingTeamStudents;
  const totalIndividuals = completedIndividualCount + pendingIndividualCount;
  const completedRegistrations = completedTeamStudents + completedIndividualCount;
  const pendingRegistrations = pendingTeamStudents + pendingIndividualCount;
  const totalRegistrations = completedRegistrations + pendingRegistrations;

  const tallySummary = {
    totalRegistrations,
    completedRegistrations,
    pendingRegistrations,
    totalTeams,
    completedTeams: completedTeamCount,
    pendingTeams: pendingTeamCount,
    totalTeamStudents,
    completedTeamStudents,
    pendingTeamStudents,
    totalIndividuals,
    completedIndividuals: completedIndividualCount,
    pendingIndividuals: pendingIndividualCount,
    totalStudents: totalTeamStudents + totalIndividuals
  };

  const recentRegistrations = isAdmin
    ? [...collegeRegs]
        .sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt))
        .slice(0, 10)
        .map((reg) => {
          const student = studentMap.get(reg.studentId);
          return {
            studentId: reg.studentId,
            registrationId: reg.registrationId,
            fullName: reg.leader?.name || (student ? student.fullName : 'Unknown'),
            email: reg.leader?.email || (student ? student.email : ''),
            department: reg.department,
            event: reg.event,
            teamName: reg.teamName,
            status: reg.status,
            registeredAt: reg.registeredAt
          };
        })
    : [];

  return {
    college,
    rankInfo: rankInfo
      ? {
          ...rankInfo,
          submittedRegistrations: strictRankInfo?.submittedRegistrations ?? tallySummary.totalRegistrations,
          completedCount: strictRankInfo?.completedCount ?? tallySummary.completedRegistrations,
          pendingTotal: strictRankInfo?.pendingTotal ?? tallySummary.pendingRegistrations,
          overallTeamCount: strictRankInfo?.overallTeamCount ?? tallySummary.totalTeams,
          overallTeamStudentsCount:
            strictRankInfo?.overallTeamStudentsCount ?? tallySummary.totalTeamStudents,
          overallIndividualCount:
            strictRankInfo?.overallIndividualCount ?? tallySummary.totalIndividuals,
          exactStudentsCount: strictRankInfo?.exactStudentsCount ?? tallySummary.totalStudents,
          rank: strictRankInfo ? strictRankInfo.rank : rankInfo.rank,
          totalParticipatingColleges: strictRankings.length
        }
      : null,
    representatives,
    statusSummary: analyticsService.buildStatusSummary(collegeRegs),
    tallySummary,
    teams,
    individuals,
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
