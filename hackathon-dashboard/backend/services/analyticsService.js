const { ADMIN_ROLES } = require('../config/constants');
const dataStore = require('./dataStore');
const rankingService = require('./rankingService');
const { AppError } = require('../utils/responseUtils');

function buildStatusSummary(registrations) {
  let confirmed = 0;
  let shortlisted = 0;
  let pendingVerification = 0;
  let waitlisted = 0;
  let completed = 0;
  let pending = 0;

  for (const reg of registrations) {
    const weight = Math.max(1, Number(reg.teamMemberCount) || 1);
    const raw = String(reg.status || '').trim().toLowerCase();
    if (raw === 'confirmed') confirmed += weight;
    else if (raw === 'shortlisted') shortlisted += weight;
    else if (raw === 'pending verification' || raw === 'pending') pendingVerification += weight;
    else if (raw === 'waitlisted') waitlisted += weight;

    if (rankingService.isStrictCompletedRegistration(reg)) {
      completed += weight;
    } else {
      pending += weight;
    }
  }

  return {
    completed,
    pending,
    overall: registrations.length,
    confirmed,
    shortlisted,
    pendingVerification,
    waitlisted
  };
}

function buildBreakdown(items, key) {
  const counts = new Map();
  for (const item of items) {
    const label = item[key] || 'Unspecified';
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function buildTrendSeries(registrations) {
  const dailyMap = new Map();
  for (const reg of registrations) {
    const dayKey = String(reg.registeredAt).slice(0, 10);
    dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + 1);
  }

  const sortedDays = Array.from(dailyMap.keys()).sort();
  let cumulative = 0;
  return sortedDays.map((date) => {
    const count = dailyMap.get(date);
    cumulative += count;
    return {
      date,
      count,
      cumulative
    };
  });
}

async function getCollegeDashboardSummary(collegeId, scopeOrUser = null) {
  if (!collegeId) {
    throw new AppError('No college is associated with this account.', 400, 'COLLEGE_NOT_ASSIGNED');
  }

  const [college, students, registrations, rankings, strictRankings] = await Promise.all([
    dataStore.getCollegeById(collegeId, scopeOrUser),
    dataStore.getStudents(scopeOrUser),
    dataStore.getRegistrations(scopeOrUser),
    rankingService.computeAllCollegeRankings(scopeOrUser),
    rankingService.computeStrictLeaderboardRankings(scopeOrUser)
  ]);

  const topThree = strictRankings.slice(0, 3);

  if (!college) {
    throw new AppError('Assigned college record was not found.', 404, 'COLLEGE_NOT_FOUND');
  }

  const collegeStudents = students.filter((s) => s.collegeId === collegeId);
  const collegeRegs = registrations.filter((r) => r.collegeId === collegeId);
  const studentMap = new Map(collegeStudents.map((s) => [s.id, s]));

  const rankEntry = rankings.find((r) => r.collegeId === collegeId);
  const strictEntry = strictRankings.find((r) => r.collegeId === collegeId);
  const totalParticipatingColleges = strictRankings.length;
  const uniqueTeams = new Set();
  const multiTeams = new Set();
  const individuals = new Set();
  let teamDocsCount = 0;
  let individualDocsCount = 0;
  let teamStudentsCount = 0;
  for (const r of collegeRegs) {
    if (r.participationType === 'Team') {
      teamDocsCount += 1;
    } else {
      individualDocsCount += 1;
    }
    const unitKey = rankingService.getValidTeamId(r);
    if (!unitKey) continue;
    uniqueTeams.add(unitKey);
    if (unitKey.startsWith('individual:')) {
      individuals.add(unitKey);
    } else {
      multiTeams.add(unitKey);
      teamStudentsCount += Math.max(1, Number(r.teamMemberCount) || 1);
    }
  }
  const exactStudentsCount = teamStudentsCount + individualDocsCount;

  const isAdmin = Boolean(scopeOrUser && ADMIN_ROLES.includes(scopeOrUser.role));
  const recentRegistrations = isAdmin
    ? [...collegeRegs]
        .sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt))
        .slice(0, 6)
        .map((reg) => {
          const student = studentMap.get(reg.studentId);
          return {
            studentId: reg.studentId,
            registrationId: reg.registrationId,
            fullName: student ? student.fullName : 'Unknown Student',
            email: student ? student.email : '',
            department: reg.department,
            event: reg.event,
            teamName: reg.teamName,
            status: reg.status,
            registeredAt: reg.registeredAt
          };
        })
    : [];

  const statusSummary = buildStatusSummary(collegeRegs);
  const totalStudentRegistrations = statusSummary.completed + statusSummary.pending;
  const completionRate =
    totalStudentRegistrations > 0
      ? Number(((statusSummary.completed / totalStudentRegistrations) * 100).toFixed(1))
      : 0;

  return {
    overview: {
      totalRegistrations: totalStudentRegistrations,
      teamCount: multiTeams.size,
      exactTeamCount: teamDocsCount,
      teamStudentsCount,
      individualCount: individuals.size,
      exactIndividualCount: individualDocsCount,
      exactStudentsCount,
      totalTeams: uniqueTeams.size,
      completedCount: statusSummary.completed,
      pendingCount: statusSummary.pending,
      completionRate,
      collegeRank: strictEntry ? strictEntry.rank : rankEntry ? rankEntry.rank : null,
      totalParticipatingColleges
    },
    statusSummary,
    collegePosition: {
      collegeId: college.id,
      collegeName: college.name,
      shortName: college.shortName,
      code: college.code,
      city: college.city,
      district: college.district || (rankEntry ? rankEntry.district : ''),
      state: college.state,
      logoUrl: college.logoUrl || college.iconUrl || '',
      rank: strictEntry ? strictEntry.rank : rankEntry ? rankEntry.rank : null,
      totalStudents: rankEntry ? rankEntry.totalStudents : collegeStudents.length,
      studentsRegistered: rankEntry ? rankEntry.studentsRegistered : collegeRegs.length,
      totalRegistrations: totalStudentRegistrations,
      teamCount: multiTeams.size,
      exactTeamCount: teamDocsCount,
      teamStudentsCount,
      individualCount: individuals.size,
      exactIndividualCount: individualDocsCount,
      exactStudentsCount,
      totalTeams: uniqueTeams.size,
      completedCount: statusSummary.completed,
      pendingTotal: statusSummary.pending,
      completionRate,
      performanceScore: strictEntry ? strictEntry.performanceScore : rankEntry ? rankEntry.performanceScore : 0,
      performanceTier: strictEntry ? strictEntry.performanceTier : rankEntry ? rankEntry.performanceTier : 'Zero',
      registrationRate: rankEntry ? rankEntry.registrationRate : 0,
      totalParticipatingColleges
    },
    topThree,
    leaderboard: strictRankings,
    analytics: {
      byStatus: buildBreakdown(collegeRegs, 'status'),
      byDepartment: buildBreakdown(collegeRegs, 'department'),
      byEvent: buildBreakdown(collegeRegs, 'event'),
      registrationTrend: buildTrendSeries(collegeRegs)
    },
    recentRegistrations
  };
}

async function getAdminDashboardSummary(scopeOrUser = null) {
  const [colleges, students, registrations, rankings, strictRankings] = await Promise.all([
    dataStore.getColleges(scopeOrUser),
    dataStore.getStudents(scopeOrUser),
    dataStore.getRegistrations(scopeOrUser),
    rankingService.computeAllCollegeRankings(scopeOrUser),
    rankingService.computeStrictLeaderboardRankings(scopeOrUser)
  ]);

  const topThree = strictRankings.slice(0, 3);

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const collegeMap = new Map(colleges.map((c) => [c.id, c]));
  const teamCount = rankings.reduce((sum, r) => sum + (r.teamCount || 0), 0);
  const individualCount = rankings.reduce((sum, r) => sum + (r.individualCount || 0), 0);
  const totalTeams = rankings.reduce((sum, r) => sum + (r.totalTeams || 0), 0);
  const statusSummary = buildStatusSummary(registrations);
  const confirmedCount = statusSummary.confirmed;
  const completedCount = statusSummary.completed;
  const pendingCount = statusSummary.pending;
  const totalStudentRegistrations = completedCount + pendingCount;
  const completionRate =
    totalStudentRegistrations > 0
      ? Number(((completedCount / totalStudentRegistrations) * 100).toFixed(1))
      : 0;

  const recentRegistrations = [...registrations]
    .sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt))
    .slice(0, 8)
    .map((reg) => {
      const student = studentMap.get(reg.studentId);
      const college = collegeMap.get(reg.collegeId);
      return {
        studentId: reg.studentId,
        registrationId: reg.registrationId,
        fullName: student ? student.fullName : reg.leader?.name || 'Unknown Student',
        email: student ? student.email : reg.leader?.email || '',
        collegeId: reg.collegeId,
        collegeName: college ? college.name : reg.collegeId,
        collegeShortName: college ? college.shortName : reg.collegeId,
        department: reg.department,
        event: reg.event,
        teamName: reg.teamName,
        status: reg.status,
        registeredAt: reg.registeredAt
      };
    });

  return {
    overview: {
      totalStudents: students.length,
      totalRegistrations: totalStudentRegistrations,
      totalParticipatingColleges: colleges.length,
      teamCount,
      individualCount,
      totalTeams,
      confirmedCount,
      completedCount,
      pendingCount,
      completionRate
    },
    statusSummary,
    topThree,
    leaderboardPreview: strictRankings.slice(0, 10),
    collegeWiseCounts: rankings,
    analytics: {
      byStatus: buildBreakdown(registrations, 'status'),
      byDepartment: buildBreakdown(registrations, 'department'),
      byEvent: buildBreakdown(registrations, 'event'),
      registrationTrend: buildTrendSeries(registrations)
    },
    recentRegistrations
  };
}

module.exports = {
  buildStatusSummary,
  buildBreakdown,
  buildTrendSeries,
  getCollegeDashboardSummary,
  getAdminDashboardSummary
};
