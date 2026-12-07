const { ROLES } = require('./constants');
const { AP_DISTRICTS, resolveCollegeDistrict } = require('./apDistricts');

const AP_DISTRICT_SET = new Set(AP_DISTRICTS);

function splitEnvList(envVal, defaults) {
  if (!envVal) return defaults;
  return envVal
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const COLLEGE_EMAIL_FIELDS = splitEnvList(process.env.COLLEGE_EMAIL_FIELDS, [
  'coordinatorEmail',
  'principalEmail',
  'tpoEmail',
  'officialEmail',
  'repEmail',
  'email'
]);

const REGISTRATION_COLLEGE_REF_FIELDS = splitEnvList(
  process.env.REGISTRATION_COLLEGE_REF_FIELDS,
  ['collegeId', 'college_id', 'institutionId', 'collegeCode', 'collegeName', 'college']
);

function pickFirst(doc, keys, fallback = '') {
  if (!doc) return fallback;
  for (const key of keys) {
    const val = doc[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return fallback;
}

function normalizeId(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'object') {
    if (val._bsontype === 'ObjectId' || typeof val.toHexString === 'function') {
      return val.toString();
    }
    const nested = val.id || val.collegeId || val._id || val.code || val.collegeCode || val.name;
    if (nested !== undefined && nested !== null) {
      return normalizeId(nested);
    }
    if (typeof val.toString === 'function') {
      const str = val.toString();
      return str === '[object Object]' ? '' : str;
    }
    return '';
  }
  return String(val).trim();
}

function normalizeCollegeDoc(doc) {
  if (!doc) return null;
  const id = normalizeId(pickFirst(doc, ['id', 'collegeId', 'college_id', '_id']));
  const name = String(pickFirst(doc, ['name', 'collegeName', 'institutionName', 'title'], id));
  const code = String(
    pickFirst(doc, ['code', 'collegeCode', 'shortCode'], name.slice(0, 6).toUpperCase())
  );
  const shortName = String(pickFirst(doc, ['shortName', 'short_name'], name));

  const city = String(pickFirst(doc, ['city', 'town', 'location'], '—'));
  const rawState = String(pickFirst(doc, ['state', 'province', 'region'], '')).trim();
  const rawDistrict = String(pickFirst(doc, ['district'], '')).trim();
  const district = resolveCollegeDistrict({
    name,
    city,
    state: rawState || '—',
    district: rawDistrict
  });
  const state =
    rawState && rawState !== '—' && rawState !== '-'
      ? rawState
      : AP_DISTRICT_SET.has(district)
      ? 'Andhra Pradesh'
      : '—';

  return {
    id,
    code,
    name,
    shortName,
    city,
    district,
    state,
    type: String(pickFirst(doc, ['type', 'institutionType', 'category'], 'Participating Institution')),
    logoUrl: String(pickFirst(doc, ['logoUrl', 'iconUrl', 'logo'], '')).trim(),
    totalStudents: Number(pickFirst(doc, ['totalStudents', 'studentStrength', 'studentCount'], 0)) || 0,
    domain: String(pickFirst(doc, ['domain', 'emailDomain'], '')),
    coordinatorEmail: String(pickFirst(doc, COLLEGE_EMAIL_FIELDS, '')).toLowerCase(),
    principalEmail: doc.principalEmail ? String(doc.principalEmail).trim().toLowerCase() : '',
    tpoEmail: doc.tpoEmail ? String(doc.tpoEmail).trim().toLowerCase() : '',
    repEmail: doc.repEmail ? String(doc.repEmail).trim().toLowerCase() : '',
    contactPhone: String(pickFirst(doc, ['contactPhone', 'phone'], '')),
    rawEmails: COLLEGE_EMAIL_FIELDS.map((field) => ({
      field,
      email: doc[field] ? String(doc[field]).trim().toLowerCase() : ''
    })).filter((entry) => Boolean(entry.email))
  };
}

const STUDENT_PARTICIPANT_ROLES = new Set([
  'student',
  'participant',
  'individual',
  'team leader',
  'leader',
  'member'
]);

function normalizeRole(rawRole, hintField = '') {
  const r = String(rawRole || '').trim().toLowerCase();
  const h = String(hintField || '').toLowerCase();

  if (STUDENT_PARTICIPANT_ROLES.has(r) || r.startsWith('team member')) {
    return null;
  }
  if (r === 'superadmin' || r === 'super_admin' || r === 'super-admin' || r === 'super admin') {
    return ROLES.SUPER_ADMIN;
  }
  if (r === 'admin' || r === 'administrator') return ROLES.ADMIN;
  if (r === 'tpo' || r.includes('placement') || h.includes('tpo')) return ROLES.TPO;
  return ROLES.TPO;
}

function normalizeCollegeNameKey(val) {
  return String(val || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\baand\b/g, 'and')
    .replace(/\b(engg|enginnering|engneering|engineeering|eng)\b/g, 'engineering')
    .replace(/\b(institue|insistute|institude|instutute|inst)\b/g, 'institute')
    .replace(/\b(technolgy|thechnology|technolagy|tech)\b/g, 'technology')
    .replace(/\b(univerisity|unibersity|univercity|univ)\b/g, 'university')
    .replace(/\b(autonomus|antoumus|autonoumous|autonomous)\b/g, 'autonomous')
    .replace(/\bchittor\b/g, 'chittoor')
    .replace(/\b(dirstics|districs|distict|dist)\b/g, 'district')
    .replace(/[.,\-/_()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripAutonomousQualifier(normKey) {
  return String(normKey || '')
    .replace(/\bautonomous\b/g, ' ')
    .replace(/\ba\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CONFLICTING_SUFFIX_TOKENS = new Set([
  'degree',
  'pg',
  'mba',
  'mca',
  'pharmacy',
  'pharmaceutical',
  'bpharmacy',
  'junior',
  'polytechnic',
  'arts',
  'horticultural',
  'agricultural',
  'law',
  'medical',
  'dental',
  'women',
  'womens'
]);

function resolveCollegeId(rawCollegeRef, collegesLookup = [], fallback = '') {
  if (!rawCollegeRef) return fallback;
  if (!Array.isArray(collegesLookup) || collegesLookup.length === 0) {
    return rawCollegeRef;
  }
  const refLower = String(rawCollegeRef).toLowerCase();
  const refKey = normalizeCollegeNameKey(rawCollegeRef);
  const refBase = stripAutonomousQualifier(refKey);

  const exactMatch = collegesLookup.find(
    (c) =>
      c.id.toLowerCase() === refLower ||
      (Array.isArray(c.aliasIds) && c.aliasIds.some((aid) => aid.toLowerCase() === refLower)) ||
      c.code.toLowerCase() === refLower ||
      c.name.toLowerCase() === refLower ||
      c.shortName.toLowerCase() === refLower ||
      (refKey &&
        (normalizeCollegeNameKey(c.name) === refKey ||
          normalizeCollegeNameKey(c.shortName) === refKey ||
          (Array.isArray(c.aliases) &&
            c.aliases.some((alias) => normalizeCollegeNameKey(alias) === refKey))))
  );
  if (exactMatch) {
    return exactMatch.id;
  }

  // Fallback: match starting college name when students append "(Autonomous)", district/city, or minor typos
  if (refBase && refBase.length >= 15) {
    let bestCollege = null;
    let bestKeyLen = 0;

    for (const c of collegesLookup) {
      const candidateNames = [c.name, c.shortName, ...(Array.isArray(c.aliases) ? c.aliases : [])];
      for (const cand of candidateNames) {
        const candBase = stripAutonomousQualifier(normalizeCollegeNameKey(cand));
        if (!candBase || candBase.length < 15) continue;
        if (candBase === refBase || refBase.startsWith(`${candBase} `)) {
          const suffix = refBase.slice(candBase.length).trim();
          const suffixTokens = suffix ? suffix.split(' ') : [];
          const hasConflictingType = suffixTokens.some(
            (tok) => CONFLICTING_SUFFIX_TOKENS.has(tok) && !candBase.split(' ').includes(tok)
          );
          if (!hasConflictingType && candBase.length > bestKeyLen) {
            bestCollege = c;
            bestKeyLen = candBase.length;
          }
        }
      }
    }

    if (bestCollege) {
      return bestCollege.id;
    }
  }

  return rawCollegeRef;
}

function normalizeUserDoc(doc, collegesLookup = []) {
  if (!doc) return null;
  const id = normalizeId(pickFirst(doc, ['id', 'userId', '_id']));
  const email = String(pickFirst(doc, ['email', 'officialEmail', 'mail'], '')).trim().toLowerCase();
  if (!email) return null;

  const explicitRole = doc.role || doc.userType || doc.designation;
  const rawCollegeRef = normalizeId(
    pickFirst(doc, ['collegeId', 'college_id', 'institutionId', 'collegeCode', 'collegeName', 'college'], '')
  );
  // Exclude student Google-login docs that have neither a portal role nor a college reference
  if (!explicitRole && !rawCollegeRef) {
    return null;
  }

  const role = normalizeRole(explicitRole);
  if (!role) return null;

  const resolvedCollegeId = resolveCollegeId(rawCollegeRef, collegesLookup, null);

  return {
    id,
    fullName: String(pickFirst(doc, ['fullName', 'name', 'userName'], email.split('@')[0])),
    email,
    phone: String(pickFirst(doc, ['phone', 'mobile', 'phoneNumber', 'contactPhone'], '')).trim(),
    role,
    collegeId: resolvedCollegeId,
    designation: String(pickFirst(doc, ['designation', 'title', 'role'], 'TPO')),
    isActive: doc.isActive !== false && doc.active !== false,
    totpEnabled: Boolean(doc.totpEnabled),
    totpSecret: String(doc.totpSecret || ''),
    invitationSent: Boolean(doc.invitationSent),
    invitationSentAt: doc.invitationSentAt ? new Date(doc.invitationSentAt).toISOString() : null,
    accountActivated:
      doc.accountActivated !== undefined
        ? Boolean(doc.accountActivated)
        : Boolean(doc.totpEnabled || Number(doc.loginCount || 0) > 0)
  };
}

const INDIVIDUAL_PLACEHOLDERS = new Set([
  'individual',
  'solo',
  'single',
  'none',
  'n/a',
  'na',
  '-',
  'self'
]);

function isIndividualDoc(doc, rawTeamId, rawTeamName) {
  if (doc?.isIndividual === true || doc?.isTeam === false) {
    return true;
  }
  const typeHint = String(
    pickFirst(
      doc,
      ['participationMode', 'registrationType', 'participationType', 'entryType', 'type', 'mode'],
      ''
    )
  )
    .trim()
    .toLowerCase();
  if (typeHint.includes('individual') || typeHint.includes('solo') || typeHint === 'single') {
    return true;
  }
  if (typeHint === 'team') {
    return false;
  }

  const teamIdLower = String(rawTeamId || '').trim().toLowerCase();
  const teamNameLower = String(rawTeamName || '').trim().toLowerCase();
  const hasRealTeamId = Boolean(teamIdLower) && !INDIVIDUAL_PLACEHOLDERS.has(teamIdLower);
  const hasRealTeamName = Boolean(teamNameLower) && !INDIVIDUAL_PLACEHOLDERS.has(teamNameLower);
  const hasTeamMembers = Array.isArray(doc?.team_members) && doc.team_members.length > 0;

  return !hasRealTeamId && !hasRealTeamName && !hasTeamMembers && !doc?.leader;
}

function resolveRegistrationStatus(doc) {
  const explicit = pickFirst(doc, ['status', 'registrationStatus'], '');
  if (explicit) return String(explicit).trim();

  if (doc?.is_selected === true) return 'Shortlisted';
  if (doc?.registrationCompleted === true) return 'Confirmed';

  const paymentStatus = String(
    pickFirst(doc, ['payment_status', 'paymentStatus'], '') ||
      (doc?.payment && typeof doc.payment === 'object' ? doc.payment.status : '') ||
      ''
  )
    .trim()
    .toLowerCase();

  if (['paid', 'completed', 'success', 'verified', 'confirmed', 'approved'].includes(paymentStatus)) {
    return 'Confirmed';
  }
  if (
    ['pending', 'initiated', 'created', 'unpaid', 'incomplete', 'failed'].includes(paymentStatus) ||
    doc?.registrationCompleted === false
  ) {
    return 'Pending Verification';
  }
  if (paymentStatus === 'waitlisted') {
    return 'Waitlisted';
  }
  return 'Confirmed';
}

function parseFlexibleDate(rawDate) {
  if (!rawDate) return null;
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    return rawDate;
  }
  const direct = new Date(rawDate);
  if (!Number.isNaN(direct.getTime())) {
    return direct;
  }
  // Handle "DD/MM/YYYY" or "DD/MM/YYYY, hh:mm:ss am/pm IST" format seen in registrationDate
  const m = String(rawDate)
    .trim()
    .match(/^(\d{2})\/(\d{2})\/(\d{4})(?:,\s*(\d{1,2}):(\d{2}):(\d{2})\s*(am|pm)?)?/i);
  if (m) {
    const [, dd, mm, yyyy, hhRaw, min, sec, mer] = m;
    let hh = Number(hhRaw || 0);
    if (mer && mer.toLowerCase() === 'pm' && hh < 12) hh += 12;
    if (mer && mer.toLowerCase() === 'am' && hh === 12) hh = 0;
    const isoCandidate = `${yyyy}-${mm}-${dd}T${String(hh).padStart(2, '0')}:${min || '00'}:${sec || '00'}+05:30`;
    const parsed = new Date(isoCandidate);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function pickCollegeRefFromDoc(doc) {
  const top = normalizeId(pickFirst(doc, REGISTRATION_COLLEGE_REF_FIELDS, ''));
  if (top) return top;
  if (doc?.leader && typeof doc.leader === 'object') {
    return normalizeId(pickFirst(doc.leader, REGISTRATION_COLLEGE_REF_FIELDS, ''));
  }
  return '';
}

function normalizeRegistrationDoc(doc, collegesLookup = []) {
  if (!doc) return null;
  const regId = normalizeId(
    pickFirst(doc, ['registrationId', 'regId', 'id', 'order_id', '_id'])
  );
  const parentRegistrationId = normalizeId(
    pickFirst(doc, ['parentRegistrationId', 'order_id', '_id', 'registrationId', 'regId', 'id'], regId)
  );
  const studentId = normalizeId(
    pickFirst(doc, ['studentId', 'student_id', 'participantId', 'userId', 'email', '_id'], regId)
  );
  const rawCollegeRef = pickCollegeRefFromDoc(doc);
  const resolvedCollegeId = resolveCollegeId(rawCollegeRef, collegesLookup, '');

  const rawTeamId = normalizeId(pickFirst(doc, ['teamId', 'team_id', 'order_id'], ''));
  const rawTeamName = String(
    pickFirst(doc, ['teamName', 'team_name', 'teamTitle'], '') ||
      (doc?.leader && typeof doc.leader === 'object' ? doc.leader.teamName || '' : '')
  ).trim();
  const individual = isIndividualDoc(doc, rawTeamId, rawTeamName);

  const rawDate = pickFirst(doc, [
    'registeredAt',
    'createdAt',
    'updatedAt',
    'submittedAt',
    'timestamp',
    'registrationDate'
  ]);
  const parsedDate = parseFlexibleDate(rawDate);
  const isoDate = parsedDate ? parsedDate.toISOString() : new Date().toISOString();

  const rawEvent = String(
    pickFirst(
      doc,
      ['event', 'project_selected', 'track', 'hackathonEvent', 'domain'],
      ''
    )
  ).trim();
  const taskFallback = String(doc?.task_selected || '').trim();
  const resolvedEvent =
    rawEvent ||
    (taskFallback && taskFallback.toLowerCase() !== 'not assigned' ? taskFallback : 'General Track');

  const rawDept = String(
    pickFirst(doc, ['department', 'branch', 'stream'], '') ||
      (doc?.leader && typeof doc.leader === 'object'
        ? pickFirst(doc.leader, ['department', 'branch', 'stream'], '')
        : '') ||
      'General'
  ).trim();

  const resolvedStatus = resolveRegistrationStatus(doc);
  const topPaymentStatus = String(
    pickFirst(doc, ['payment_status', 'paymentStatus'], '')
  )
    .trim()
    .toLowerCase();
  const nestedPaymentStatus =
    doc?.payment && typeof doc.payment === 'object'
      ? String(doc.payment.status || '').trim().toLowerCase()
      : '';
  const paymentStatus = topPaymentStatus || nestedPaymentStatus;
  const registrationCompleted = doc?.registrationCompleted === true;
  const statusLower = resolvedStatus.toLowerCase();
  const hasExplicitCompletionFlags =
    typeof doc?.registrationCompleted === 'boolean' || Boolean(paymentStatus);
  const completedPaymentStatuses = new Set(['success', 'approved']);
  const completedStatuses = new Set(['confirmed', 'completed', 'verified', 'approved']);
  const isStrictCompleted =
    statusLower === 'approved'
      ? doc?.registrationCompleted !== false
      : hasExplicitCompletionFlags
        ? registrationCompleted && completedPaymentStatuses.has(paymentStatus)
        : completedStatuses.has(statusLower);

function computeTeamMemberCount(doc, isIndividual) {
  if (isIndividual) return 1;
  const explicitTotal = Number(pickFirst(doc, ['total_members', 'totalMembers'], 0));
  if (Number.isFinite(explicitTotal) && explicitTotal > 0) {
    return explicitTotal;
  }
  const members = Array.isArray(doc?.team_members)
    ? doc.team_members.filter((m) => m && typeof m === 'object')
    : [];
  if (members.length > 0) {
    const hasLeader =
      Boolean(doc?.leader && typeof doc.leader === 'object') ||
      Boolean(doc?.fullName || doc?.email);
    const leaderEmail = String(doc?.leader?.email || doc?.email || '').trim().toLowerCase();
    const leaderName = String(doc?.leader?.name || doc?.leader?.fullName || doc?.fullName || '')
      .trim()
      .toLowerCase();
    let nonLeaderMembers = 0;
    for (const m of members) {
      const mEmail = String(m.email || '').trim().toLowerCase();
      const mName = String(m.name || m.fullName || '').trim().toLowerCase();
      const matchesLeader =
        (leaderEmail && mEmail && leaderEmail === mEmail) ||
        (!mEmail && leaderName && mName && leaderName === mName);
      if (!matchesLeader) nonLeaderMembers += 1;
    }
    return Math.max((hasLeader ? 1 : 0) + nonLeaderMembers, 1);
  }
  return 1;
}

function normalizeMemberEntry(src = {}, fallbackDoc = null) {
  return {
    name: String(
      pickFirst(src, ['fullName', 'studentName', 'participantName', 'name'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['fullName', 'studentName', 'name'], '') : '')
    ).trim(),
    email: String(
      pickFirst(src, ['email', 'studentEmail', 'mail'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['email', 'studentEmail', 'mail'], '') : '')
    )
      .trim()
      .toLowerCase(),
    phone: String(
      pickFirst(src, ['mobile', 'phone', 'contactPhone'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['mobile', 'phone', 'contactPhone'], '') : '')
    ).trim(),
    rollNumber: String(
      pickFirst(src, ['rollNumber', 'rollNo', 'usn'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['rollNumber', 'rollNo', 'usn'], '') : '')
    ).trim(),
    branch: String(
      pickFirst(src, ['branch', 'department', 'stream'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['branch', 'department', 'stream'], '') : '')
    ).trim(),
    currentYear: String(
      pickFirst(src, ['currentYear', 'yearOfStudy', 'year'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['currentYear', 'yearOfStudy', 'year'], '') : '')
    ).trim(),
    city: String(
      pickFirst(src, ['city', 'location'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['city', 'location'], '') : '')
    ).trim(),
    college: String(
      pickFirst(src, ['collegeName', 'college'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['collegeName', 'college'], '') : '')
    ).trim(),
    participantId: String(
      pickFirst(src, ['participant_id', 'participantId'], '') ||
        (fallbackDoc ? pickFirst(fallbackDoc, ['participant_id', 'participantId'], '') : '')
    ).trim()
  };
}

function extractTeamAndParticipantDetails(doc, isIndividual) {
  const leaderObj = doc?.leader && typeof doc.leader === 'object' ? doc.leader : {};
  const leader = normalizeMemberEntry(leaderObj, doc);
  const rawMembers = Array.isArray(doc?.team_members)
    ? doc.team_members.filter((m) => m && typeof m === 'object')
    : [];
  const teamMembers = isIndividual ? [] : rawMembers.map((m) => normalizeMemberEntry(m));
  return {
    participantId: String(pickFirst(doc, ['participant_id', 'participantId'], leader.participantId || '')).trim(),
    leader,
    teamMembers,
    rawCollegeName: String(rawMembers.length >= 0 ? pickFirst(doc, ['collegeName', 'college'], leader.college || '') : '').trim(),
    projectSelected: String(pickFirst(doc, ['project_selected', 'projectSelected'], '') || doc?.assigned_challenge?.title || '').trim(),
    taskSelected: String(pickFirst(doc, ['task_selected', 'taskSelected'], '')).trim()
  };
}

  const teamMemberCount = computeTeamMemberCount(doc, individual);
  const details = extractTeamAndParticipantDetails(doc, individual);

  return {
    registrationId: regId,
    parentRegistrationId,
    studentId,
    collegeId: resolvedCollegeId,
    teamId: individual ? '' : rawTeamId || rawTeamName || regId,
    teamName: individual
      ? rawTeamName || 'Individual'
      : rawTeamName || doc?.fullName || rawTeamId || 'Team',
    participationType: individual ? 'Individual' : 'Team',
    teamMemberCount,
    department: rawDept,
    event: resolvedEvent,
    status: resolvedStatus,
    paymentStatus,
    registrationCompleted,
    isStrictCompleted,
    registeredAt: isoDate,
    participantId: details.participantId,
    leader: details.leader,
    teamMembers: details.teamMembers,
    rawCollegeName: details.rawCollegeName,
    projectSelected: details.projectSelected,
    taskSelected: details.taskSelected
  };
}

function normalizeStudentDoc(doc, collegesLookup = []) {
  if (!doc) return null;
  const id = normalizeId(pickFirst(doc, ['id', 'studentId', 'student_id', '_id']));
  if (!id) return null;

  const rawCollegeRef = normalizeId(pickFirst(doc, REGISTRATION_COLLEGE_REF_FIELDS, ''));
  const resolvedCollegeId = resolveCollegeId(rawCollegeRef, collegesLookup, '');

  const rawTeamId = normalizeId(pickFirst(doc, ['teamId', 'team_id'], ''));
  const rawTeamName = String(pickFirst(doc, ['teamName', 'team_name'], '')).trim();
  const registrationId = normalizeId(pickFirst(doc, ['registrationId', 'regId'], ''));
  const regStatus = String(
    pickFirst(doc, ['registrationStatus', 'status'], registrationId ? 'Confirmed' : 'Not Registered')
  ).trim();
  const individual = regStatus !== 'Not Registered' && isIndividualDoc(doc, rawTeamId, rawTeamName);

  return {
    id,
    registrationId,
    fullName: String(pickFirst(doc, ['fullName', 'studentName', 'participantName', 'name'], id)),
    email: String(pickFirst(doc, ['email', 'studentEmail', 'participantEmail', 'mail'], ''))
      .trim()
      .toLowerCase(),
    phone: String(pickFirst(doc, ['phone', 'mobile', 'contactPhone'], '')),
    collegeId: resolvedCollegeId,
    department: String(pickFirst(doc, ['department', 'branch', 'stream'], 'General')),
    yearOfStudy: String(pickFirst(doc, ['yearOfStudy', 'year'], '')),
    event: String(pickFirst(doc, ['event', 'track', 'hackathonEvent', 'domain'], '')),
    teamId: individual ? '' : rawTeamId,
    teamName: individual ? rawTeamName || 'Individual' : rawTeamName,
    participationType: String(
      pickFirst(doc, ['participationType', 'registrationType'], individual ? 'Individual' : rawTeamId ? 'Team' : '')
    ),
    roleInTeam: String(pickFirst(doc, ['roleInTeam', 'role'], individual ? 'Individual' : '')),
    registrationStatus: regStatus,
    registeredAt: String(pickFirst(doc, ['registeredAt', 'createdAt', 'submittedAt'], ''))
  };
}

module.exports = {
  COLLEGE_EMAIL_FIELDS,
  REGISTRATION_COLLEGE_REF_FIELDS,
  normalizeCollegeNameKey,
  normalizeCollegeDoc,
  normalizeUserDoc,
  normalizeRegistrationDoc,
  normalizeStudentDoc,
  normalizeRole,
  parseFlexibleDate
};
