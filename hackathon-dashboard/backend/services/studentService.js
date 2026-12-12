const { ADMIN_ROLES } = require('../config/constants');
const dataStore = require('./dataStore');
const { AppError } = require('../utils/responseUtils');
const { paginateArray } = require('../utils/validationUtils');
const { scoreSearchMatch } = require('../utils/searchUtils');

async function listStudents({ user, query = {} }) {
  const isAdmin = ADMIN_ROLES.includes(user?.role);
  if (!isAdmin) {
    throw new AppError(
      'Access denied. Only Admin and Super Admin can view student details.',
      403,
      'FORBIDDEN'
    );
  }

  const [students, colleges, registrations] = await Promise.all([
    dataStore.getStudents(user),
    dataStore.getColleges(user),
    dataStore.getRegistrations(user)
  ]);

  const collegeMap = new Map(colleges.map((c) => [c.id, c]));
  const regMap = new Map(registrations.map((r) => [r.studentId, r]));

  // Enforce strict college-level isolation for representatives
  if (!isAdmin && query.collegeId && query.collegeId !== user.collegeId) {
    throw new AppError(
      'Access denied. Representatives can only view students from their assigned college.',
      403,
      'COLLEGE_ACCESS_DENIED'
    );
  }

  const effectiveCollegeId = isAdmin ? query.collegeId || '' : user.collegeId;

  const joined = students
    .filter((s) => !effectiveCollegeId || s.collegeId === effectiveCollegeId)
    .map((student) => {
      const college = collegeMap.get(student.collegeId);
      const reg = regMap.get(student.id);
      return {
        id: student.id,
        registrationId: reg ? reg.registrationId : student.registrationId,
        fullName: student.fullName,
        email: student.email,
        phone: student.phone,
        collegeId: student.collegeId,
        collegeName: college ? college.name : student.collegeId,
        collegeShortName: college ? college.shortName : student.collegeId,
        collegeCode: college ? college.code : '',
        department: student.department,
        yearOfStudy: student.yearOfStudy,
        event: reg ? reg.event : student.event,
        teamId: reg ? reg.teamId : student.teamId,
        teamName: reg ? reg.teamName : student.teamName,
        roleInTeam: student.roleInTeam,
        status: reg ? reg.status : student.registrationStatus,
        registeredAt: reg ? reg.registeredAt : student.registeredAt
      };
    });

  // Derive available filter options from accessible college scope
  const scopedBase = isAdmin
    ? students.map((s) => ({
        ...s,
        collegeName: collegeMap.get(s.collegeId)?.name || s.collegeId
      }))
    : joined;

  const filterOptions = {
    departments: Array.from(new Set(scopedBase.map((s) => s.department))).sort(),
    events: Array.from(new Set(scopedBase.map((s) => s.event))).sort(),
    statuses: Array.from(new Set(scopedBase.map((s) => s.registrationStatus || s.status))).sort(),
    colleges: isAdmin
      ? colleges
          .map((c) => ({ id: c.id, name: c.name, shortName: c.shortName, code: c.code }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : []
  };

  // Apply search & combined filters
  const searchTerm = String(query.search || '').trim();
  const departmentFilter = String(query.department || '').trim();
  const eventFilter = String(query.event || '').trim();
  const statusFilter = String(query.status || '').trim();

  const filtered = joined.filter((item) => {
    if (searchTerm) {
      const score = scoreSearchMatch(
        searchTerm,
        [item.fullName, item.email, item.registrationId, item.teamName],
        [item.id, item.department, item.collegeName]
      );
      if (score <= 0) return false;
    }

    if (departmentFilter && item.department !== departmentFilter) return false;
    if (eventFilter && item.event !== eventFilter) return false;
    if (statusFilter && item.status !== statusFilter) return false;

    return true;
  });

  // Sort
  const sortBy = query.sortBy || 'registeredAt';
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;
  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'registrationId':
        cmp = a.registrationId.localeCompare(b.registrationId);
        break;
      case 'fullName':
        cmp = a.fullName.localeCompare(b.fullName);
        break;
      case 'email':
        cmp = a.email.localeCompare(b.email);
        break;
      case 'collegeName':
        cmp = a.collegeName.localeCompare(b.collegeName);
        break;
      case 'department':
        cmp = a.department.localeCompare(b.department);
        break;
      case 'event':
        cmp = a.event.localeCompare(b.event);
        break;
      case 'status':
        cmp = a.status.localeCompare(b.status);
        break;
      case 'registeredAt':
      default:
        cmp = new Date(a.registeredAt) - new Date(b.registeredAt);
        break;
    }
    if (cmp !== 0) return cmp * sortOrder;
    return a.registrationId.localeCompare(b.registrationId);
  });

  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  const paged = paginateArray(sorted, page, limit);

  return {
    items: paged.items,
    pagination: paged.pagination,
    filterOptions
  };
}

async function getStudentById({ user, studentId }) {
  if (!ADMIN_ROLES.includes(user?.role)) {
    throw new AppError(
      'Access denied. Only Admin and Super Admin can view student details.',
      403,
      'FORBIDDEN'
    );
  }

  const [student, colleges, registrations, allStudents] = await Promise.all([
    dataStore.getStudentById(studentId, user),
    dataStore.getColleges(user),
    dataStore.getRegistrations(user),
    dataStore.getStudents(user)
  ]);

  if (!student) {
    throw new AppError('Student record not found.', 404, 'STUDENT_NOT_FOUND');
  }

  if (!ADMIN_ROLES.includes(user.role) && student.collegeId !== user.collegeId) {
    throw new AppError(
      'Access denied. You cannot view student records from another college.',
      403,
      'COLLEGE_ACCESS_DENIED'
    );
  }

  const college = colleges.find((c) => c.id === student.collegeId) || null;
  const registration =
    registrations.find((r) => r.studentId === student.id || r.registrationId === student.registrationId) ||
    null;

  const teamMembers = (
    student.teamId ? allStudents.filter((s) => s.teamId === student.teamId) : [student]
  )
    .map((member) => ({
      id: member.id,
      registrationId: member.registrationId,
      fullName: member.fullName,
      email: member.email,
      department: member.department,
      roleInTeam: member.roleInTeam,
      status: member.registrationStatus
    }));

  return {
    student: {
      id: student.id,
      registrationId: registration ? registration.registrationId : student.registrationId,
      fullName: student.fullName,
      email: student.email,
      phone: student.phone,
      collegeId: student.collegeId,
      department: student.department,
      yearOfStudy: student.yearOfStudy,
      event: registration ? registration.event : student.event,
      teamId: registration ? registration.teamId : student.teamId,
      teamName: registration ? registration.teamName : student.teamName,
      roleInTeam: student.roleInTeam,
      status: registration ? registration.status : student.registrationStatus,
      registeredAt: registration ? registration.registeredAt : student.registeredAt
    },
    college,
    registration,
    teamMembers
  };
}

module.exports = {
  listStudents,
  getStudentById
};
