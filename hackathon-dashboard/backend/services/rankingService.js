const dataStore = require('./dataStore');
const { AP_DISTRICTS, resolveCollegeDistrict } = require('../config/apDistricts');
const { paginateArray } = require('../utils/validationUtils');
const { scoreSearchMatch } = require('../utils/searchUtils');

const INDIVIDUAL_TEAM_PLACEHOLDERS = new Set([
  'individual',
  'solo',
  'single',
  'none',
  'n/a',
  'na',
  '-',
  'self'
]);

function getValidTeamId(reg) {
  if (!reg) return '';
  const typeHint = String(reg.participationType || reg.registrationType || '')
    .trim()
    .toLowerCase();
  const teamId = String(reg.teamId || '').trim();
  const isIndividual =
    typeHint.includes('individual') ||
    typeHint.includes('solo') ||
    typeHint === 'single' ||
    !teamId ||
    INDIVIDUAL_TEAM_PLACEHOLDERS.has(teamId.toLowerCase());

  if (isIndividual) {
    const soloKey = String(reg.registrationId || reg.studentId || '').trim();
    return soloKey ? `individual:${soloKey}` : '';
  }
  return `team:${teamId}`;
}

const COMPLETED_REGISTRATION_STATUSES = new Set([
  'confirmed',
  'completed',
  'verified',
  'approved'
]);
const COMPLETED_PAYMENT_STATUSES = new Set(['success', 'approved']);

function isStrictCompletedRegistration(reg) {
  if (!reg) return false;
  if (typeof reg.isStrictCompleted === 'boolean') {
    return reg.isStrictCompleted;
  }
  const statusLower = String(reg.status || '').trim().toLowerCase();
  if (statusLower === 'approved') {
    return reg.registrationCompleted !== false;
  }
  const paymentStatus = String(reg.paymentStatus || '').trim().toLowerCase();
  if (typeof reg.registrationCompleted === 'boolean' || paymentStatus) {
    return reg.registrationCompleted === true && COMPLETED_PAYMENT_STATUSES.has(paymentStatus);
  }
  return COMPLETED_REGISTRATION_STATUSES.has(statusLower);
}

function derivePerformanceTier(completionRate, count) {
  if (count === 0 || completionRate === 0) return 'Zero';
  if (completionRate >= 70) return 'High';
  if (completionRate >= 40) return 'On Track';
  return 'Low';
}

const rankingsCacheByScope = new Map();

async function computeRankingsBundle(scopeOrUser = null) {
  const scope =
    typeof dataStore.resolveScopeForUser === 'function'
      ? await dataStore.resolveScopeForUser(scopeOrUser)
      : 'default';

  const [colleges, students, registrations] = await Promise.all([
    dataStore.getColleges(scopeOrUser),
    dataStore.getStudents(scopeOrUser),
    dataStore.getRegistrations(scopeOrUser)
  ]);

  const cached = rankingsCacheByScope.get(scope);
  if (
    cached &&
    cached.result &&
    cached.strictResult &&
    cached.collegesRef === colleges &&
    cached.studentsRef === students &&
    cached.registrationsRef === registrations
  ) {
    return { overall: cached.result, strict: cached.strictResult };
  }

  const statsMap = new Map();

  for (const college of colleges) {
    const resolvedDistrict =
      college.district || resolveCollegeDistrict(college);
    statsMap.set(college.id, {
      collegeId: college.id,
      code: college.code,
      collegeName: college.name,
      shortName: college.shortName,
      city: college.city,
      district: resolvedDistrict,
      state: college.state,
      type: college.type,
      logoUrl: college.logoUrl || college.iconUrl || '',
      declaredTotalStudents: Number(college.totalStudents) || 0,
      totalRegistrations: 0,
      collegeStudentIds: new Set(),
      studentIds: new Set(),
      teamIds: new Set(),
      multiTeamIds: new Set(),
      individualIds: new Set(),
      teamDocsCount: 0,
      individualDocsCount: 0,
      teamStudentsCount: 0,
      confirmedCount: 0,
      shortlistedCount: 0,
      pendingCount: 0,
      waitlistedCount: 0,
      strictCompletedCount: 0,
      strictCompletedStudentsCount: 0,
      strictCompletedEntries: new Set(),
      strictStudentIds: new Set(),
      strictMultiTeamIds: new Set(),
      strictIndividualIds: new Set(),
      strictTeamStudentsCount: 0,
      latestRegistrationAt: null,
      strictLatestAt: null
    });
  }

  for (const student of students) {
    const entry = statsMap.get(student.collegeId);
    if (!entry) continue;
    if (student.id) {
      entry.collegeStudentIds.add(student.id);
    }
  }

  for (const reg of registrations) {
    const entry = statsMap.get(reg.collegeId);
    if (!entry) continue;

    entry.totalRegistrations += 1;
    entry.studentIds.add(reg.studentId || reg.registrationId);
    const validTeamId = getValidTeamId(reg);
    const memberWeight = Math.max(1, Number(reg.teamMemberCount) || 1);
    if (reg.participationType === 'Team') {
      entry.teamDocsCount += 1;
    } else {
      entry.individualDocsCount += 1;
    }
    if (validTeamId) {
      entry.teamIds.add(validTeamId);
      if (validTeamId.startsWith('individual:')) {
        entry.individualIds.add(validTeamId);
      } else {
        entry.multiTeamIds.add(validTeamId);
        entry.teamStudentsCount += memberWeight;
      }
    }

    const statusLower = String(reg.status || '').trim().toLowerCase();
    if (
      statusLower.includes('confirm') ||
      statusLower.includes('complete') ||
      statusLower.includes('approve') ||
      statusLower.includes('verified')
    ) {
      entry.confirmedCount += 1;
    } else if (statusLower.includes('shortlist')) {
      entry.shortlistedCount += 1;
    } else if (statusLower.includes('waitlist')) {
      entry.waitlistedCount += 1;
    } else if (statusLower) {
      entry.pendingCount += 1;
    }

    if (!entry.latestRegistrationAt || reg.registeredAt > entry.latestRegistrationAt) {
      entry.latestRegistrationAt = reg.registeredAt;
    }

    if (isStrictCompletedRegistration(reg)) {
      entry.strictCompletedCount += 1;
      entry.strictCompletedStudentsCount += memberWeight;
      entry.strictCompletedEntries.add(reg.parentRegistrationId || reg.registrationId);
      entry.strictStudentIds.add(reg.studentId || reg.registrationId);
      if (validTeamId) {
        if (validTeamId.startsWith('individual:')) {
          entry.strictIndividualIds.add(validTeamId);
        } else {
          entry.strictMultiTeamIds.add(validTeamId);
          entry.strictTeamStudentsCount += memberWeight;
        }
      }
      if (!entry.strictLatestAt || reg.registeredAt > entry.strictLatestAt) {
        entry.strictLatestAt = reg.registeredAt;
      }
    }
  }

  const aggregatedBase = Array.from(statsMap.values()).map((entry) => {
    const studentsRegistered = entry.studentIds.size;
    const totalStudents = Math.max(
      entry.declaredTotalStudents || 0,
      entry.collegeStudentIds.size,
      studentsRegistered
    );
    const registrationRate =
      totalStudents > 0
        ? Number(((studentsRegistered / totalStudents) * 100).toFixed(1))
        : 0;
    const completedCount = entry.confirmedCount + entry.shortlistedCount;
    const pendingTotal = entry.pendingCount + entry.waitlistedCount;
    const completionRate =
      entry.totalRegistrations > 0
        ? Number(((completedCount / entry.totalRegistrations) * 100).toFixed(1))
        : 0;

    const strictCount = entry.strictCompletedCount;
    const strictRate =
      entry.totalRegistrations > 0
        ? Number(((strictCount / entry.totalRegistrations) * 100).toFixed(1))
        : 0;

    return {
      collegeId: entry.collegeId,
      code: entry.code,
      collegeName: entry.collegeName,
      shortName: entry.shortName,
      city: entry.city,
      district: entry.district,
      state: entry.state,
      type: entry.type,
      logoUrl: entry.logoUrl,
      totalRegistrations: entry.totalRegistrations,
      totalStudents,
      studentsRegistered,
      teamCount: entry.multiTeamIds.size,
      teamDocsCount: entry.teamDocsCount,
      teamStudentsCount: entry.teamStudentsCount,
      individualCount: entry.individualIds.size,
      individualDocsCount: entry.individualDocsCount,
      exactStudentsCount: entry.teamStudentsCount + entry.individualDocsCount,
      totalTeams: entry.teamIds.size,
      registrationRate,
      completedCount,
      pendingTotal,
      completionRate,
      confirmedCount: entry.confirmedCount,
      shortlistedCount: entry.shortlistedCount,
      pendingCount: entry.pendingCount,
      waitlistedCount: entry.waitlistedCount,
      latestRegistrationAt: entry.latestRegistrationAt,
      strictCompletedCount: strictCount,
      strictCompletedStudentsCount: entry.strictCompletedStudentsCount,
      strictCompletedEntries: entry.strictCompletedEntries.size,
      strictStudentsRegistered: entry.strictStudentIds.size,
      strictTeamCount: entry.strictMultiTeamIds.size,
      strictIndividualCount: entry.strictIndividualIds.size,
      strictTeamStudentsCount: entry.strictTeamStudentsCount,
      strictCompletionRate: strictRate,
      strictLatestAt: entry.strictLatestAt
    };
  });

  const maxOverall = Math.max(...aggregatedBase.map((item) => item.totalRegistrations || 0), 1);
  const overallScored = aggregatedBase.map((item) => {
    const volumeScore =
      item.totalRegistrations > 0 ? (item.totalRegistrations / maxOverall) * 70 : 0;
    const performanceScore =
      item.totalRegistrations > 0
        ? Number((volumeScore + item.completionRate * 0.3).toFixed(1))
        : 0;
    return {
      ...item,
      performanceScore,
      performanceTier: derivePerformanceTier(item.completionRate, item.totalRegistrations)
    };
  });

  overallScored.sort((a, b) => {
    if (b.totalRegistrations !== a.totalRegistrations) {
      return b.totalRegistrations - a.totalRegistrations;
    }
    if (b.completedCount !== a.completedCount) {
      return b.completedCount - a.completedCount;
    }
    if (b.teamCount !== a.teamCount) {
      return b.teamCount - a.teamCount;
    }
    return a.collegeName.localeCompare(b.collegeName);
  });

  const overallRanked = overallScored.map((entry, index) => ({
    rank: index + 1,
    ...entry
  }));

  const maxStrict = Math.max(
    ...aggregatedBase.map((item) => item.strictCompletedStudentsCount || 0),
    1
  );
  const strictScored = aggregatedBase.map((item) => {
    const strictStudentsCompleted = item.strictCompletedStudentsCount || 0;
    const totalExactStudents = item.exactStudentsCount || 0;
    const pendingStudents = Math.max(0, totalExactStudents - strictStudentsCompleted);
    const strictRate =
      totalExactStudents > 0
        ? Number(((strictStudentsCompleted / totalExactStudents) * 100).toFixed(1))
        : 0;
    const volumeScore =
      strictStudentsCompleted > 0 ? (strictStudentsCompleted / maxStrict) * 70 : 0;
    const performanceScore =
      strictStudentsCompleted > 0 ? Number((volumeScore + strictRate * 0.3).toFixed(1)) : 0;

    return {
      collegeId: item.collegeId,
      code: item.code,
      collegeName: item.collegeName,
      shortName: item.shortName,
      city: item.city,
      district: item.district,
      state: item.state,
      type: item.type,
      logoUrl: item.logoUrl,
      submittedRegistrations: totalExactStudents,
      submittedRegistrationDocs: item.totalRegistrations,
      completedEntriesCount: item.strictCompletedEntries,
      totalRegistrations: strictStudentsCompleted,
      completedRegistrationDocs: item.strictCompletedCount,
      totalStudents: item.totalStudents,
      studentsRegistered: item.strictStudentsRegistered,
      teamCount: item.strictTeamCount,
      teamStudentsCount: item.strictTeamStudentsCount,
      individualCount: item.strictIndividualCount,
      overallTeamCount: item.teamDocsCount,
      overallTeamStudentsCount: item.teamStudentsCount,
      overallIndividualCount: item.individualDocsCount,
      exactStudentsCount: totalExactStudents,
      totalTeams: item.strictTeamCount + item.strictIndividualCount,
      registrationRate: item.registrationRate,
      completedCount: strictStudentsCompleted,
      pendingTotal: pendingStudents,
      completionRate: strictRate,
      confirmedCount: strictStudentsCompleted,
      shortlistedCount: 0,
      pendingCount: pendingStudents,
      waitlistedCount: 0,
      latestRegistrationAt: item.strictLatestAt,
      performanceScore,
      performanceTier: derivePerformanceTier(strictRate, strictStudentsCompleted)
    };
  });

  // Rank strictly by completed students (payment_status === 'success' && registrationCompleted === true)
  strictScored.sort((a, b) => {
    if (b.totalRegistrations !== a.totalRegistrations) {
      return b.totalRegistrations - a.totalRegistrations;
    }
    if (b.completionRate !== a.completionRate) {
      return b.completionRate - a.completionRate;
    }
    if ((b.submittedRegistrations ?? 0) !== (a.submittedRegistrations ?? 0)) {
      return (b.submittedRegistrations ?? 0) - (a.submittedRegistrations ?? 0);
    }
    if (b.teamCount !== a.teamCount) {
      return b.teamCount - a.teamCount;
    }
    return a.collegeName.localeCompare(b.collegeName);
  });

  const strictRanked = strictScored.map((entry, index) => ({
    rank: index + 1,
    ...entry
  }));

  rankingsCacheByScope.set(scope, {
    collegesRef: colleges,
    studentsRef: students,
    registrationsRef: registrations,
    result: overallRanked,
    strictResult: strictRanked
  });

  return { overall: overallRanked, strict: strictRanked };
}

/**
 * Computes institutional metrics across all submitted registrations
 * (used by overview summaries and profile views).
 */
async function computeAllCollegeRankings(scopeOrUser = null) {
  const { overall } = await computeRankingsBundle(scopeOrUser);
  return overall;
}

/**
 * Computes institutional rankings strictly from completed registrations
 * (payment_status === "success" && registrationCompleted === true) across all colleges.
 */
async function computeStrictLeaderboardRankings(scopeOrUser = null) {
  const { strict } = await computeRankingsBundle(scopeOrUser);
  return strict;
}

async function getTopThree(scopeOrUser = null) {
  const rankings = await computeStrictLeaderboardRankings(scopeOrUser);
  return rankings.slice(0, 3);
}

function normalizePerformanceKey(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function filterAndSortRankings(
  allRankings,
  { search = '', district = '', performance = '', sortBy = 'rank', sortOrder = 'asc' } = {}
) {
  let filtered = allRankings;
  const districtFilter = String(district || '').trim().toLowerCase();
  if (districtFilter) {
    filtered = filtered.filter(
      (item) => (String(item.district || '').trim().toLowerCase() || 'unknown') === districtFilter
    );
  }

  const performanceFilter = normalizePerformanceKey(performance);
  if (performanceFilter && performanceFilter !== 'all') {
    filtered = filtered.filter(
      (item) => normalizePerformanceKey(item.performanceTier) === performanceFilter
    );
  }

  const searchTerm = String(search || '').trim();
  const scoreMap = searchTerm ? new Map() : null;
  if (searchTerm) {
    filtered = filtered.filter((item) => {
      const score = scoreSearchMatch(
        searchTerm,
        [item.collegeName, item.shortName, item.code],
        [item.district, item.city, item.state]
      );
      if (score <= 0) return false;
      scoreMap.set(item.collegeId || item.collegeName, score);
      return true;
    });
  }

  const prioritizeRelevance = Boolean(scoreMap) && sortBy === 'rank' && sortOrder === 'asc';
  const order = sortOrder === 'desc' ? -1 : 1;
  return [...filtered].sort((a, b) => {
    if (prioritizeRelevance) {
      const scoreDiff =
        (scoreMap.get(b.collegeId || b.collegeName) || 0) -
        (scoreMap.get(a.collegeId || a.collegeName) || 0);
      if (scoreDiff !== 0) return scoreDiff;
    }
    let cmp = 0;
    switch (sortBy) {
      case 'submittedRegistrations':
        cmp = (a.submittedRegistrations ?? 0) - (b.submittedRegistrations ?? 0);
        break;
      case 'totalRegistrations':
        cmp = a.totalRegistrations - b.totalRegistrations;
        break;
      case 'totalStudents':
        cmp = a.totalStudents - b.totalStudents;
        break;
      case 'studentsRegistered':
        cmp = a.studentsRegistered - b.studentsRegistered;
        break;
      case 'teamCount':
        cmp = a.teamCount - b.teamCount;
        break;
      case 'overallTeamCount':
        cmp = (a.overallTeamCount ?? a.teamCount ?? 0) - (b.overallTeamCount ?? b.teamCount ?? 0);
        break;
      case 'overallTeamStudentsCount':
      case 'teamStudentsCount':
        cmp =
          (a.overallTeamStudentsCount ?? a.teamStudentsCount ?? 0) -
          (b.overallTeamStudentsCount ?? b.teamStudentsCount ?? 0);
        break;
      case 'overallIndividualCount':
      case 'individualCount':
        cmp =
          (a.overallIndividualCount ?? a.individualCount ?? 0) -
          (b.overallIndividualCount ?? b.individualCount ?? 0);
        break;
      case 'totalTeams':
        cmp = a.totalTeams - b.totalTeams;
        break;
      case 'pendingTotal':
      case 'pendingCount':
        cmp = a.pendingTotal - b.pendingTotal;
        break;
      case 'completedCount':
        cmp = a.completedCount - b.completedCount;
        break;
      case 'completionRate':
        cmp = a.completionRate - b.completionRate;
        break;
      case 'performanceScore':
        cmp = a.performanceScore - b.performanceScore;
        break;
      case 'registrationRate':
        cmp = a.registrationRate - b.registrationRate;
        break;
      case 'collegeName':
        cmp = a.collegeName.localeCompare(b.collegeName);
        break;
      case 'rank':
      default:
        cmp = a.rank - b.rank;
        break;
    }
    if (cmp !== 0) return cmp * order;
    return a.collegeName.localeCompare(b.collegeName);
  });
}

async function getExportRankings(filters = {}, scopeOrUser = null) {
  const allRankings = await computeStrictLeaderboardRankings(scopeOrUser);
  return filterAndSortRankings(allRankings, filters);
}

async function getLeaderboard({
  search = '',
  district = '',
  performance = '',
  sortBy = 'rank',
  sortOrder = 'asc',
  page = 1,
  limit = 10,
  loggedInCollegeId = null,
  scopeOrUser = null
}) {
  const allRankings = await computeStrictLeaderboardRankings(scopeOrUser);
  const totalParticipatingColleges = allRankings.length;

  const districtCounts = {};
  for (const d of AP_DISTRICTS) {
    districtCounts[d] = 0;
  }
  districtCounts.Unknown = 0;
  const extraDistricts = new Set();
  const performanceCounts = {
    high: 0,
    on_track: 0,
    low: 0,
    zero: 0
  };
  for (const item of allRankings) {
    const distName = String(item.district || '').trim();
    if (distName && distName.toLowerCase() !== 'unknown') {
      if (Object.prototype.hasOwnProperty.call(districtCounts, distName)) {
        districtCounts[distName] += 1;
      } else {
        extraDistricts.add(distName);
        districtCounts[distName] = (districtCounts[distName] || 0) + 1;
      }
    } else {
      districtCounts.Unknown += 1;
    }
    const tierKey = normalizePerformanceKey(item.performanceTier);
    if (Object.prototype.hasOwnProperty.call(performanceCounts, tierKey)) {
      performanceCounts[tierKey] += 1;
    }
  }
  const availableDistricts = [
    ...AP_DISTRICTS,
    ...Array.from(extraDistricts).sort((a, b) => a.localeCompare(b))
  ];

  const loggedInCollegePosition = loggedInCollegeId
    ? allRankings.find((item) => item.collegeId === loggedInCollegeId) || null
    : null;

  const sorted = filterAndSortRankings(allRankings, {
    search,
    district,
    performance,
    sortBy,
    sortOrder
  });

  const paged = paginateArray(sorted, page, limit);

  return {
    items: paged.items.map((item) => ({
      ...item,
      isLoggedInCollege: Boolean(loggedInCollegeId && item.collegeId === loggedInCollegeId)
    })),
    pagination: paged.pagination,
    totalParticipatingColleges,
    availableDistricts,
    districtCounts,
    performanceCounts,
    loggedInCollegePosition: loggedInCollegePosition
      ? {
          ...loggedInCollegePosition,
          totalParticipatingColleges
        }
      : null
  };
}

module.exports = {
  getValidTeamId,
  isStrictCompletedRegistration,
  computeAllCollegeRankings,
  computeStrictLeaderboardRankings,
  filterAndSortRankings,
  getTopThree,
  getLeaderboard,
  getExportRankings
};
