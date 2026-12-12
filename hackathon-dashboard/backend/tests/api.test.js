const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'development';
process.env.DATA_SOURCE = 'mongodb';
process.env.OTP_RESEND_COOLDOWN_MS = '2000';
process.env.REFRESH_COOLDOWN_MS = '0';
process.env.QUEUE_DELAY_MS = '0';
process.env.EMAIL_PACE_MS = '0';
process.env.STRICT_ENV_ADMIN_ALLOWLIST = 'false';
process.env.SUPER_ADMIN_EMAILS = '';
process.env.ADMIN_EMAILS = '';
process.env.CURATED_COLLEGES_ONLY = 'false';
process.env.CLUSTER2_COLLEGES_ONLY = 'false';

const config = require('../config/env');
const db = require('../config/db');
const { createApp } = require('../server');
const rankingService = require('../services/rankingService');
const dataStore = require('../services/dataStore');
const authService = require('../services/authService');
const emailService = require('../services/emailService');
const { buildXlsxBuffer } = require('../utils/exportUtils');
const { createTrafficGuard } = require('../middleware/trafficGuardMiddleware');
const { parseFlexibleDate } = require('../config/mongoSchemaMap');
const { transformRowsToCollections } = require('../scripts/importPendingStudents');

const capturedSmtpOtps = new Map();
const capturedInvitations = [];
emailService.isSmtpConfigured = () => true;
emailService.isEmailConfigured = () => true;
emailService.sendOtpEmail = async ({ to, otp }) => {
  capturedSmtpOtps.set(String(to || '').trim().toLowerCase(), otp);
  return { sent: true, method: 'smtp' };
};
emailService.sendInvitationEmail = async ({
  to,
  fullName,
  role,
  collegeName = '',
  inviteToken = '',
  isActivated = false
}) => {
  capturedInvitations.push({
    to: String(to || '').trim().toLowerCase(),
    fullName,
    role,
    collegeName,
    inviteToken,
    isActivated
  });
  return { sent: true, method: 'smtp' };
};

function buildInMemoryTestFixtures() {
  const colleges = [
    { id: 'COL-001', code: 'NITB', name: 'NIT Bengaluru', shortName: 'NIT Bengaluru', city: 'Bengaluru', state: 'Karnataka', type: 'Autonomous Institute', coordinatorEmail: 'principal@nitblr.edu' },
    { id: 'COL-002', code: 'VITV', name: 'VIT Vellore', shortName: 'VIT Vellore', city: 'Vellore', state: 'Tamil Nadu', type: 'Deemed University', coordinatorEmail: 'tpo@vitv.edu' },
    { id: 'COL-003', code: 'PSGT', name: 'PSG Tech', shortName: 'PSG Tech', city: 'Coimbatore', state: 'Tamil Nadu', type: 'Autonomous Institute', coordinatorEmail: 'rep@psgtech.edu' },
    { id: 'COL-004', code: 'RVCE', name: 'RVCE Bengaluru', shortName: 'RVCE Bengaluru', city: 'Bengaluru', state: 'Karnataka', type: 'Autonomous Institute', tpoEmail: 'tpo@rvce.edu' },
    { id: 'COL-005', code: 'BMSCE', name: 'BMSCE Bengaluru', shortName: 'BMSCE Bengaluru', city: 'Bengaluru', state: 'Karnataka', type: 'Autonomous Institute', coordinatorEmail: 'rep@bmsce.edu' },
    { id: 'COL-006', code: 'CEGC', name: 'Anna Univ CEG', shortName: 'CEG Chennai', city: 'Chennai', state: 'Tamil Nadu', type: 'State University', principalEmail: 'principal@ceg.edu' },
    { id: 'COL-007', code: 'SSNC', name: 'SSN Chennai', shortName: 'SSN Chennai', city: 'Chennai', state: 'Tamil Nadu', type: 'Autonomous Institute', coordinatorEmail: 'rep@ssn.edu' },
    { id: 'COL-014', code: 'NITK', name: 'NIT Surathkal', shortName: 'NIT Surathkal', city: 'Mangaluru', state: 'Karnataka', type: 'Institute of National Importance', tpoEmail: 'tpo@nitk.edu' },
    { id: 'COL-015', code: 'TIET', name: 'Thapar Patiala', shortName: 'Thapar Patiala', city: 'Patiala', state: 'Punjab', type: 'Deemed University', coordinatorEmail: 'rep@thapar.edu' }
  ];

  // Student totals & registration counts per college (preserving ties at COL-005 & COL-006)
  const specs = {
    'COL-001': { total: 20, teams: [4, 4, 3, 2, 1, 1] }, // 15 reg, 4 teams, 2 ind
    'COL-002': { total: 16, teams: [4, 3, 3, 1, 1] },    // 12 reg, 3 teams, 2 ind
    'COL-003': { total: 14, teams: [4, 3, 2, 1] },       // 10 reg, 3 teams, 1 ind
    'COL-004': { total: 12, teams: [4, 2, 2, 1] },       // 9 reg, 3 teams, 1 ind
    'COL-005': { total: 10, teams: [4, 2, 1, 1] },       // 8 reg, 2 teams, 2 ind (Tie #5)
    'COL-006': { total: 12, teams: [3, 3, 1, 1] },       // 8 reg, 2 teams, 2 ind (Tie #5)
    'COL-007': { total: 9, teams: [3, 2, 1] },           // 6 reg, 2 teams, 1 ind (Rank #7)
    'COL-014': { total: 8, teams: [3, 1] },              // 4 reg, 1 team, 1 ind
    'COL-015': { total: 5, teams: [1, 1] }               // 2 reg, 0 team, 2 ind
  };

  const statusCycle = ['Confirmed', 'Shortlisted', 'Pending Verification', 'Waitlisted'];
  const students = [];
  const registrations = [];
  let sNum = 1001;
  let rNum = 1;
  let tNum = 1;

  for (const col of colleges) {
    const spec = specs[col.id];
    const groups = [];
    for (const size of spec.teams) {
      if (size === 1) {
        groups.push({ teamId: '', teamName: 'Individual', participationType: 'Individual', roleInTeam: 'Individual' });
      } else {
        const tid = `TEAM-${String(tNum).padStart(3, '0')}`;
        const tname = `Squad-${tNum}`;
        tNum += 1;
        for (let m = 0; m < size; m++) {
          groups.push({ teamId: tid, teamName: tname, participationType: 'Team', roleInTeam: m === 0 ? 'Team Lead' : 'Member' });
        }
      }
    }

    for (let i = 0; i < spec.total; i++) {
      const sid = `STU-${sNum++}`;
      const dept = i % 2 === 0 ? 'Computer Science & Engineering' : 'Information Technology';
      if (i < groups.length) {
        const g = groups[i];
        const rid = `REG-${String(rNum).padStart(4, '0')}`;
        const st = statusCycle[(rNum - 1) % statusCycle.length];
        rNum += 1;
        registrations.push({
          registrationId: rid,
          studentId: sid,
          collegeId: col.id,
          teamId: g.teamId,
          teamName: g.teamName,
          participationType: g.participationType,
          department: dept,
          event: 'AI Challenge',
          status: st,
          registeredAt: '2026-11-20T10:00:00.000Z'
        });
        students.push({
          id: sid,
          registrationId: rid,
          fullName: `Student ${sid}`,
          email: `${sid.toLowerCase()}@${col.code.toLowerCase()}.edu`,
          collegeId: col.id,
          department: dept,
          yearOfStudy: '3rd Year',
          event: 'AI Challenge',
          teamId: g.teamId,
          teamName: g.teamName,
          participationType: g.participationType,
          roleInTeam: g.roleInTeam,
          registrationStatus: st,
          registeredAt: '2026-11-20T10:00:00.000Z'
        });
      } else {
        students.push({
          id: sid,
          registrationId: '',
          fullName: `Student ${sid}`,
          email: `${sid.toLowerCase()}@${col.code.toLowerCase()}.edu`,
          collegeId: col.id,
          department: dept,
          yearOfStudy: '3rd Year',
          event: '',
          teamId: '',
          teamName: '',
          participationType: '',
          roleInTeam: '',
          registrationStatus: 'Not Registered',
          registeredAt: ''
        });
      }
    }
  }

  const dashboardUsers = [
    { id: 'USR-ADMIN-01', fullName: 'Admin User', email: 'coordinator@test.local', role: 'Admin', collegeId: null, designation: 'Chief Coordinator', isActive: true }
  ];

  return {
    dashboard: {
      users: dashboardUsers,
      otp_tokens: [],
      user_sessions: []
    },
    cluster1: {
      colleges,
      students,
      registrations,
      users: []
    },
    cluster2: { colleges: [], students: [], registrations: [], users: [] },
    cluster3: { colleges: [], students: [], registrations: [], users: [] }
  };
}

function makeFakeCollection(storeArray) {
  function matchesFilter(doc, filter = {}) {
    return Object.entries(filter).every(([k, v]) => doc[k] === v);
  }
  return {
    find: (filter = {}) => ({
      toArray: async () => storeArray.filter((d) => matchesFilter(d, filter)).map((d) => ({ ...d }))
    }),
    findOne: async (filter = {}) => {
      const found = storeArray.find((d) => matchesFilter(d, filter));
      return found ? { ...found } : null;
    },
    insertOne: async (doc) => {
      storeArray.push({ ...doc });
      return { acknowledged: true, insertedId: doc.id || doc._id || storeArray.length };
    },
    updateOne: async (filter, update = {}, options = {}) => {
      let idx = storeArray.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) {
        if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
        const base = { ...(update.$setOnInsert || {}), ...(update.$set || {}), ...filter };
        storeArray.push(base);
        return { matchedCount: 0, upsertedCount: 1 };
      }
      storeArray[idx] = { ...storeArray[idx], ...(update.$set || {}) };
      return { matchedCount: 1, modifiedCount: 1 };
    },
    deleteOne: async (filter = {}) => {
      const idx = storeArray.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      storeArray.splice(idx, 1);
      return { deletedCount: 1 };
    },
    createIndex: async () => 'idx'
  };
}

const mockStore = buildInMemoryTestFixtures();
function makeMockDbHandle(key) {
  const bucket = mockStore[key] || {};
  return {
    collection: (name) => {
      if (!bucket[name]) bucket[name] = [];
      return makeFakeCollection(bucket[name]);
    }
  };
}

db.connectAllClusters = async () => ({
  dashboard: { status: 'connected' },
  cluster1: { status: 'connected' },
  cluster2: { status: 'unconfigured' },
  cluster3: { status: 'unconfigured' }
});
db.reconnectFailedClusters = async () => {};
db.getDb = async (key) => makeMockDbHandle(key);
db.getExternalDbs = async () => [{ key: 'cluster1', db: makeMockDbHandle('cluster1') }];
db.getClusterHealth = () => ({
  dashboard: 'connected',
  cluster1: 'connected',
  cluster2: 'unconfigured',
  cluster3: 'unconfigured'
});

let server;
let baseUrl;

function extractCookie(res) {
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

async function apiFetch(pathname, { method = 'GET', body = null, cookie = '', headers: extraHeaders = {} } = {}) {
  const headers = { Accept: 'application/json', ...extraHeaders };
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }
  if (cookie) {
    headers.Cookie = cookie;
  }

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });

  const data = await res.json();
  return { status: res.status, headers: res.headers, data };
}

async function loginAs(email) {
  const otpRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email }
  });
  assert.equal(otpRes.status, 200);
  assert.equal(otpRes.data.data.emailSent, true);
  assert.equal(otpRes.data.data.devOtp, undefined);
  const deliveredOtp = capturedSmtpOtps.get(email.toLowerCase());
  assert.match(deliveredOtp, /^\d{6}$/);

  const verifyRes = await apiFetch('/api/auth/verify-otp', {
    method: 'POST',
    body: { email, otp: deliveredOtp }
  });
  assert.equal(verifyRes.status, 200);
  const cookie = extractCookie(verifyRes);
  assert.ok(cookie.startsWith('hd_session='));
  return { cookie, user: verifyRes.data.data.user, college: verifyRes.data.data.college };
}

test.before(async () => {
  await dataStore.refresh();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Authentication: invalid email, cooldown, wrong OTP, max attempts, valid login, and logout', async () => {
  const invalidEmailRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'unknown@notregistered.edu' }
  });
  assert.equal(invalidEmailRes.status, 404);
  assert.equal(invalidEmailRes.data.error.code, 'UNAUTHORIZED_EMAIL');

  const sendRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'tpo@rvce.edu' }
  });
  assert.equal(sendRes.status, 200);
  assert.equal(sendRes.data.data.emailSent, true);
  assert.equal(sendRes.data.data.devOtp, undefined);
  assert.match(capturedSmtpOtps.get('tpo@rvce.edu'), /^\d{6}$/);

  const cooldownRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'tpo@rvce.edu' }
  });
  assert.equal(cooldownRes.status, 429);
  assert.equal(cooldownRes.data.error.code, 'OTP_RESEND_COOLDOWN');

  for (let i = 1; i <= 4; i++) {
    const wrongRes = await apiFetch('/api/auth/verify-otp', {
      method: 'POST',
      body: { email: 'tpo@rvce.edu', otp: '000000' }
    });
    assert.equal(wrongRes.status, 401);
    assert.equal(wrongRes.data.error.code, 'INVALID_OTP');
  }
  const fifthWrongRes = await apiFetch('/api/auth/verify-otp', {
    method: 'POST',
    body: { email: 'tpo@rvce.edu', otp: '000000' }
  });
  assert.equal(fifthWrongRes.status, 429);
  assert.equal(fifthWrongRes.data.error.code, 'OTP_MAX_ATTEMPTS');

  await new Promise((r) => setTimeout(r, 2100));
  const { cookie, user } = await loginAs('tpo@rvce.edu');
  assert.equal(user.role, 'TPO');
  assert.equal(user.collegeId, 'COL-004');

  const unauthSessionRes = await apiFetch('/api/auth/session');
  assert.equal(unauthSessionRes.status, 200);
  assert.equal(unauthSessionRes.data.data.authenticated, false);
  assert.equal(unauthSessionRes.data.data.user, null);

  const meRes = await apiFetch('/api/auth/me', { cookie });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.data.user.email, 'tpo@rvce.edu');

  const authSessionRes = await apiFetch('/api/auth/session', { cookie });
  assert.equal(authSessionRes.status, 200);
  assert.equal(authSessionRes.data.data.authenticated, true);
  assert.equal(authSessionRes.data.data.user.email, 'tpo@rvce.edu');

  const logoutRes = await apiFetch('/api/auth/logout', { method: 'POST', cookie });
  assert.equal(logoutRes.status, 200);

  const meAfterLogout = await apiFetch('/api/auth/me', { cookie });
  assert.equal(meAfterLogout.status, 401);
});

test('Authentication: expired OTP rejection against MongoDB OTP store', async () => {
  const prevExpiry = config.otpExpiryMs;
  const prevCooldown = config.otpResendCooldownMs;
  config.otpExpiryMs = 30;
  config.otpResendCooldownMs = 0;

  try {
    await authService.sendOtp('rep@bmsce.edu');
    const sentOtp = capturedSmtpOtps.get('rep@bmsce.edu');
    await new Promise((r) => setTimeout(r, 60));
    await assert.rejects(
      () => authService.verifyOtp('rep@bmsce.edu', sentOtp),
      (err) => err.code === 'OTP_EXPIRED'
    );
  } finally {
    config.otpExpiryMs = prevExpiry;
    config.otpResendCooldownMs = prevCooldown;
  }
});

test('College Representative Dashboard, Sequential Ranking & Strict College Isolation', async () => {
  const { cookie } = await loginAs('rep@bmsce.edu'); // COL-005 (8 reg / 10 total, Rank 6 after Anna Univ CEG)

  const dashRes = await apiFetch('/api/dashboard/summary', { cookie });
  assert.equal(dashRes.status, 200);
  const summary = dashRes.data.data;
  assert.equal(summary.overview.totalRegistrations, 8);
  assert.equal(summary.overview.teamCount, 2);
  assert.equal(summary.overview.individualCount, 2);
  assert.equal(summary.overview.collegeRank, 5);
  assert.equal(summary.overview.totalParticipatingColleges, 9);
  assert.equal(summary.collegePosition.totalStudents, 10);
  assert.equal(summary.collegePosition.studentsRegistered, 8);
  assert.equal(summary.collegePosition.registrationRate, 80);

  const lbRes = await apiFetch('/api/leaderboard?page=1&limit=15', { cookie });
  assert.equal(lbRes.status, 200);
  const lb = lbRes.data.data;
  assert.equal(lb.items.length, 9);
  assert.equal(lb.items[4].rank, 5);
  assert.equal(lb.items[5].rank, 6);
  assert.equal(lb.items[6].rank, 7);
  assert.equal(lb.items[8].rank, 9);
  assert.equal(lb.loggedInCollegePosition.collegeId, 'COL-005');
  assert.equal(lb.loggedInCollegePosition.totalRegistrations, 2);
  assert.equal(lb.loggedInCollegePosition.teamCount, 1);
  assert.equal(lb.loggedInCollegePosition.individualCount, 1);

  const ownProfileRes = await apiFetch('/api/colleges/COL-005', { cookie });
  assert.equal(ownProfileRes.status, 200);
  assert.equal(ownProfileRes.data.data.rankInfo.totalStudents, 10);
  assert.equal(ownProfileRes.data.data.rankInfo.teamCount, 2);
  assert.equal(ownProfileRes.data.data.rankInfo.individualCount, 2);
  assert.equal(ownProfileRes.data.data.rankInfo.registrationRate, 80);
  assert.equal(ownProfileRes.data.data.statusSummary.overall, 8);
  assert.deepEqual(ownProfileRes.data.data.teams, []);
  assert.deepEqual(ownProfileRes.data.data.individuals, []);
  assert.deepEqual(ownProfileRes.data.data.recentRegistrations, []);
  assert.deepEqual(summary.recentRegistrations, []);

  const ownStudents = await apiFetch('/api/students', { cookie });
  assert.equal(ownStudents.status, 403);
  const crossStudents = await apiFetch('/api/students?collegeId=COL-001', { cookie });
  assert.equal(crossStudents.status, 403);
  const crossCollegeProfile = await apiFetch('/api/colleges/COL-001', { cookie });
  assert.equal(crossCollegeProfile.status, 403);
  const adminAttempt = await apiFetch('/api/admin/summary', { cookie });
  assert.equal(adminAttempt.status, 403);
});

test('Admin Portal: full cross-college visibility, search, filters, and college drill-down', async () => {
  const { cookie, user } = await loginAs('coordinator@test.local');
  assert.equal(user.role, 'Admin');

  const adminSum = await apiFetch('/api/admin/summary', { cookie });
  assert.equal(adminSum.status, 200);
  assert.equal(adminSum.data.data.overview.totalStudents, 106);
  assert.equal(adminSum.data.data.overview.totalParticipatingColleges, 9);
  assert.equal(adminSum.data.data.overview.teamCount, 20);
  assert.equal(adminSum.data.data.overview.individualCount, 14);

  const colDetail = await apiFetch('/api/colleges/COL-001', { cookie });
  assert.equal(colDetail.status, 200);
  assert.equal(colDetail.data.data.rankInfo.totalRegistrations, 15);
  assert.equal(colDetail.data.data.rankInfo.totalStudents, 20);
  assert.equal(colDetail.data.data.rankInfo.registrationRate, 75);
  assert.ok(Array.isArray(colDetail.data.data.teams) && colDetail.data.data.teams.length > 0);
  assert.ok(Array.isArray(colDetail.data.data.individuals) && colDetail.data.data.individuals.length > 0);
  const adminStudents = await apiFetch('/api/students?collegeId=COL-001', { cookie });
  assert.equal(adminStudents.status, 200);
});

test('mongoSchemaMap normalizes varied Atlas field names and college references', () => {
  const {
    normalizeCollegeDoc,
    normalizeUserDoc,
    normalizeRegistrationDoc,
    normalizeStudentDoc
  } = require('../config/mongoSchemaMap');

  const college = normalizeCollegeDoc({
    _id: { toString: () => 'COL-MONGO-1' },
    collegeName: 'Siddaganga Institute',
    collegeCode: 'NITB',
    location: 'Tumakuru',
    region: 'Karnataka',
    principalEmail: 'Principal@NITB.edu ',
    tpoEmail: 'placement@nitb.edu'
  });

  assert.equal(college.id, 'COL-MONGO-1');
  assert.equal(college.code, 'NITB');
  assert.equal(college.principalEmail, 'principal@nitb.edu');

  const reg = normalizeRegistrationDoc(
    {
      _id: 'REG-M-1',
      collegeCode: 'NITB',
      student_id: 'STU-M-9',
      team_name: 'CloudNinjas',
      track: 'HealthTech',
      registrationStatus: 'Confirmed'
    },
    [college]
  );
  assert.equal(reg.collegeId, 'COL-MONGO-1');
  assert.equal(reg.studentId, 'STU-M-9');

  const stu = normalizeStudentDoc(
    {
      _id: 'STU-U-1',
      fullName: 'Unreg Student',
      collegeCode: 'NITB',
      registrationStatus: 'Not Registered'
    },
    [college]
  );
  assert.equal(stu.id, 'STU-U-1');
  assert.equal(stu.collegeId, 'COL-MONGO-1');

  const rep = normalizeUserDoc(
    { _id: 'USR-M-1', name: 'Anita Rao', email: 'anita@nitb.edu', collegeCode: 'NITB', role: 'tpo' },
    [college]
  );
  assert.equal(rep.collegeId, 'COL-MONGO-1');
  assert.equal(rep.role, 'TPO');
});

test('mongoDataStore merges 3 homogeneous hackathon clusters, colleges, students, and registrations', async () => {
  const mongoDataStore = require('../services/mongoDataStore');
  const fakeClusters = {
    dashboard: {
      users: [{ _id: 'ADM-1', fullName: 'Portal Admin', email: 'admin@spheronix.in', role: 'admin' }]
    },
    cluster1: {
      colleges: [{ _id: 'COL-MONGO-1', name: 'Siddaganga Institute', code: 'SIT', principalEmail: 'principal@sit.edu' }],
      users: [{ _id: 'USR-C1-1', fullName: 'SIT Coordinator', email: 'rep@sit.edu', collegeId: 'COL-MONGO-1', role: 'College Representative' }],
      students: [],
      registrations: [{ registrationId: 'REG-1', studentId: 'STU-1', collegeId: 'COL-MONGO-1', teamName: 'Alpha', status: 'Confirmed' }]
    },
    cluster2: {
      colleges: [{ _id: 'COL-C2-DUP', name: 'Siddaganga Institute', code: 'SIT', tpoEmail: 'tpo@sit.edu' }],
      users: [],
      students: [],
      registrations: [{ registrationId: 'REG-2', studentId: 'STU-2', collegeName: 'Siddaganga Institute', studentName: 'Neha Singh', teamName: 'Beta', status: 'Shortlisted' }]
    },
    cluster3: {
      colleges: [],
      users: [{ _id: 'USR-C3-1', name: 'Coordinator KMIT', email: 'rep@kmit.edu', collegeCode: 'KMIT', collegeName: 'Keshav Memorial Institute', role: 'coordinator' }],
      students: [{ _id: 'STU-UNREG-99', fullName: 'Asha Unregistered', email: 'asha@kmit.edu', collegeCode: 'KMIT', department: 'CSE', registrationStatus: 'Not Registered' }],
      registrations: [{ _id: 'REG-C3-1', collegeCode: 'KMIT', collegeName: 'Keshav Memorial Institute', studentName: 'Priya Rao', teamName: 'CodeWave', status: 'Confirmed' }]
    }
  };

  const originalGetDb = db.getDb;
  db.getDb = async (key) => ({
    collection: (name) => makeFakeCollection((fakeClusters[key] && fakeClusters[key][name]) || [])
  });

  try {
    await mongoDataStore.refresh();
    const colleges = await mongoDataStore.getColleges();
    assert.equal(colleges.length, 2);
    const students = await mongoDataStore.getStudents();
    assert.ok(students.some((s) => s.fullName === 'Neha Singh'));
    assert.ok(students.some((s) => s.id === 'STU-UNREG-99' && s.collegeId === 'KMIT'));
  } finally {
    db.getDb = originalGetDb;
    await mongoDataStore.refresh();
  }
});

test('SMTP-only OTP blocks unconfigured email in both production and development, delivers via Resend/SMTP when configured', async () => {
  const emailServiceRef = require('../services/emailService');
  const originalNodeEnv = config.nodeEnv;
  const originalIsSmtp = emailServiceRef.isSmtpConfigured;
  const originalIsEmail = emailServiceRef.isEmailConfigured;
  const originalSendMail = emailServiceRef.sendOtpEmail;

  try {
    emailServiceRef.isSmtpConfigured = () => false;
    emailServiceRef.isEmailConfigured = () => false;

    config.nodeEnv = 'production';
    const prodBlockedRes = await apiFetch('/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'tpo@nitk.edu' }
    });
    assert.equal(prodBlockedRes.status, 503);
    assert.equal(prodBlockedRes.data.error.code, 'SMTP_NOT_CONFIGURED');

    config.nodeEnv = 'development';
    const devBlockedRes = await apiFetch('/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'rep@thapar.edu' }
    });
    assert.equal(devBlockedRes.status, 503);
    assert.equal(devBlockedRes.data.error.code, 'SMTP_NOT_CONFIGURED');

    const regBlockedRes = await apiFetch('/api/auth/register/send-otp', {
      method: 'POST',
      body: { email: 'rep@thapar.edu' }
    });
    assert.equal(regBlockedRes.status, 503);
    assert.equal(regBlockedRes.data.error.code, 'SMTP_NOT_CONFIGURED');

    let deliveredOtp = '';
    emailServiceRef.isSmtpConfigured = () => false;
    emailServiceRef.isEmailConfigured = () => true;
    emailServiceRef.sendOtpEmail = async ({ otp }) => {
      deliveredOtp = otp;
      return { sent: true, method: 'resend' };
    };

    const sendRes = await apiFetch('/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'tpo@nitk.edu' }
    });
    assert.equal(sendRes.status, 200);
    assert.equal(sendRes.data.data.emailSent, true);
    assert.equal(sendRes.data.data.deliveryMethod, 'resend');

    const verifyRes = await apiFetch('/api/auth/verify-otp', {
      method: 'POST',
      body: { email: 'tpo@nitk.edu', otp: deliveredOtp }
    });
    assert.equal(verifyRes.status, 200);
    const cookie = extractCookie(verifyRes);

    const dashRes = await apiFetch('/api/dashboard/summary', { cookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.data.collegePosition.code, 'NITK');
  } finally {
    config.nodeEnv = originalNodeEnv;
    emailServiceRef.isSmtpConfigured = originalIsSmtp;
    emailServiceRef.isEmailConfigured = originalIsEmail;
    emailServiceRef.sendOtpEmail = originalSendMail;
  }
});

test('Team of 4 counts as 1 Team & 4 Students; Individuals count as 1 Team & 1 Student each', async () => {
  const { normalizeRegistrationDoc, normalizeCollegeDoc } = require('../config/mongoSchemaMap');
  const analyticsService = require('../services/analyticsService');

  const col = normalizeCollegeDoc({ _id: 'COL-T1', name: 'NIT Bengaluru', code: 'NITB' });
  const ind1 = normalizeRegistrationDoc({ _id: 'I1', collegeId: 'COL-T1', studentId: 'S1' }, [col]);
  const ind2 = normalizeRegistrationDoc(
    { _id: 'I2', collegeId: 'COL-T1', studentId: 'S2', registrationType: 'individual', teamName: 'Solo' },
    [col]
  );
  const teamMembers = ['S3', 'S4', 'S5', 'S6'].map((sid, idx) =>
    normalizeRegistrationDoc({ _id: `T1-${idx}`, collegeId: 'COL-T1', studentId: sid, teamName: 'AlphaDevs' }, [col])
  );

  const originalGetRegistrations = dataStore.getRegistrations.bind(dataStore);
  const originalGetColleges = dataStore.getColleges.bind(dataStore);
  const originalGetStudents = dataStore.getStudents.bind(dataStore);
  const originalGetCollegeById = dataStore.getCollegeById.bind(dataStore);

  dataStore.getRegistrations = async () => [ind1, ind2, ...teamMembers];
  dataStore.getColleges = async () => [col];
  dataStore.getCollegeById = async () => col;
  dataStore.getStudents = async () => [];

  try {
    const rankings = await rankingService.computeAllCollegeRankings();
    const c1 = rankings.find((r) => r.collegeId === 'COL-T1');
    assert.equal(c1.studentsRegistered, 6);
    assert.equal(c1.teamCount, 1);
    assert.equal(c1.individualCount, 2);
    assert.equal(c1.totalTeams, 3);

    const summary = await analyticsService.getCollegeDashboardSummary('COL-T1');
    assert.equal(summary.overview.teamCount, 1);
    assert.equal(summary.overview.individualCount, 2);
    assert.equal(summary.overview.totalTeams, 3);
  } finally {
    dataStore.getRegistrations = originalGetRegistrations;
    dataStore.getColleges = originalGetColleges;
    dataStore.getStudents = originalGetStudents;
    dataStore.getCollegeById = originalGetCollegeById;
  }
});

test('mongoDataStore counts registrations strictly from registrations collection (1 doc = 1 registration)', async () => {
  const mongoDataStore = require('../services/mongoDataStore');
  const fakeSpx = {
    dashboard: { users: [] },
    cluster1: {
      colleges: [],
      admins: [{ _id: 'ADM-SPX', fullName: 'Spheronix Admin', email: 'spx@admin.edu' }],
      users: [],
      nodal_registrations: [],
      students: [],
      individual_registrations: [
        {
          _id: 'IND-SPX-1',
          fullName: 'Solo Priya',
          email: 'priya@presidency.edu',
          collegeName: 'Presidency University',
          project_selected: 'Bug Hunt',
          payment_status: 'paid',
          registrationCompleted: true,
          registeredAt: null,
          createdAt: '2026-09-04T15:40:01.443Z'
        }
      ],
      registrations: [
        {
          _id: 'REG-SPX-1',
          fullName: 'Koteswarao U',
          email: 'koteswaraou35@gmail.com',
          order_id: 'SPX_UPI_1788536401_1D2A89',
          participationMode: 'team',
          project_selected: 'Bug Hunt',
          registeredAt: null,
          registrationCompleted: false,
          payment_status: 'pending',
          registrationDate: '09/09/2026, 09:27:40 am IST',
          leader: {
            fullName: 'Koteswarao U',
            email: 'koteswaraou35@gmail.com',
            collegeName: 'Presidency University',
            department: 'CSE'
          },
          team_members: [
            { fullName: 'Member Two', email: 'm2@presidency.edu', department: 'IT' },
            { fullName: 'Member Three', email: 'm3@presidency.edu', department: 'ECE' }
          ],
          total_members: 3
        }
      ]
    },
    cluster2: {},
    cluster3: {}
  };

  const originalGetDb = db.getDb;
  db.getDb = async (key) => ({
    collection: (name) => makeFakeCollection((fakeSpx[key] && fakeSpx[key][name]) || [])
  });

  try {
    await mongoDataStore.refresh();
    const admin = await mongoDataStore.findUserByEmail('spx@admin.edu');
    assert.equal(admin.role, 'Admin');

    const regs = await mongoDataStore.getRegistrations();
    assert.equal(regs.length, 1);

    const students = await mongoDataStore.getStudents();
    assert.equal(students.length, 1); // 1 top-level registration doc = 1 student entry (Option A)

    const rankings = await rankingService.computeAllCollegeRankings();
    const presidency = rankings.find((r) => r.collegeName === 'Presidency University');
    assert.ok(presidency, 'College inferred from registrations leader');
    assert.equal(presidency.totalRegistrations, 1); // strictly 1 doc in registrations collection
    assert.equal(presidency.totalStudents, 1);
    assert.equal(presidency.studentsRegistered, 1);
    assert.equal(presidency.teamCount, 1);
    assert.equal(presidency.pendingCount, 1);
  } finally {
    db.getDb = originalGetDb;
    await mongoDataStore.refresh();
  }
});

test('Pending students importer groups teams, parses DD/MM/YYYY dates, and excludes student roles from portal login', async () => {
  const parsedDate = parseFlexibleDate('30/11/2026');
  assert.ok(parsedDate instanceof Date);
  assert.equal(parsedDate.toISOString(), '2026-11-29T18:30:00.000Z');

  const sampleRows = [
    {
      A: '1',
      B: 'Team Leader',
      C: 'PART-1',
      D: '23A91A0501',
      E: '3rd Year',
      F: 'Alice Leader',
      G: 'alice@college.edu',
      H: '9876543210',
      I: 'Alpha Institute of Technology',
      J: 'CSE',
      K: 'Vijayawada',
      L: 'Team',
      M: 'Code Crafters',
      O: 'AI Agents',
      P: 'Task 1',
      Q: 'pending',
      R: '499',
      T: '30/11/2026',
      U: 'Not Submitted'
    },
    {
      A: '2',
      B: 'Team Member 1',
      C: 'PART-2',
      D: '23A91A0502',
      E: '3rd Year',
      F: 'Bob Member',
      G: 'bob@college.edu',
      H: '9876543211',
      I: 'Alpha Institute of Technology',
      J: 'CSE',
      K: 'Vijayawada',
      L: 'Team',
      Q: 'pending',
      T: '30/11/2026'
    },
    {
      A: '3',
      B: 'Individual',
      C: 'N/A',
      D: '23A91A0503',
      E: '2nd Year',
      F: 'Carol Solo',
      G: 'carol@college.edu',
      H: '9876543212',
      I: 'Alpha Institute of Technology',
      J: 'ECE',
      K: 'Vijayawada',
      L: 'Individual',
      O: 'Web Dev',
      Q: 'pending',
      R: '299',
      T: '29/11/2026'
    }
  ];

  const transformed = transformRowsToCollections(sampleRows);
  assert.equal(transformed.colleges.length, 1);
  assert.equal(transformed.users.length, 3);
  assert.equal(transformed.registrations.length, 1);
  assert.equal(transformed.registrations[0].total_members, 2);
  assert.equal(transformed.registrations[0].team_members.length, 1);
  assert.equal(transformed.registrations[0].participationMode, 'team');
  assert.equal(transformed.registrations[0].payment_status, 'pending');
  assert.equal(transformed.individual_registrations.length, 1);
  assert.equal(transformed.individual_registrations[0].participationMode, 'individual');

  const mongoDataStore = require('../services/mongoDataStore');
  function makeFakeCollection(docs) {
    return { find: () => ({ toArray: async () => docs }) };
  }

  const fakeClusterData = {
    dashboard: {
      users: [{ id: 'USR-ADMIN-1', fullName: 'Admin', email: 'coordinator@test.local', role: 'Admin', isActive: true }]
    },
    cluster1: {
      colleges: transformed.colleges,
      users: transformed.users,
      registrations: transformed.registrations,
      individual_registrations: transformed.individual_registrations,
      teams: transformed.teams
    },
    cluster2: {},
    cluster3: {}
  };

  const originalGetDb = db.getDb;
  db.getDb = async (key) => ({
    collection: (name) => makeFakeCollection((fakeClusterData[key] && fakeClusterData[key][name]) || [])
  });

  try {
    await mongoDataStore.refresh();
    assert.equal(await mongoDataStore.findUserByEmail('alice@college.edu'), null);
    assert.equal(await mongoDataStore.findUserByEmail('bob@college.edu'), null);
    assert.equal(await mongoDataStore.findUserByEmail('carol@college.edu'), null);
    const admin = await mongoDataStore.findUserByEmail('coordinator@test.local');
    assert.equal(admin.role, 'Admin');

    const rankings = await rankingService.computeAllCollegeRankings();
    assert.equal(rankings.length, 1);
    assert.equal(rankings[0].totalRegistrations, 1);
    assert.equal(rankings[0].teamCount, 1);
    assert.equal(rankings[0].pendingCount, 1);
  } finally {
    db.getDb = originalGetDb;
    await mongoDataStore.refresh();
  }
});

test('Demo login issues valid session cookie, loads dashboard overview, and supports logout', async () => {
  const demoRes = await apiFetch('/api/auth/demo-login', { method: 'POST' });
  assert.equal(demoRes.status, 200);
  assert.equal(demoRes.data.data.user.id, 'USR-DEMO-VIEWER');
  const cookie = extractCookie(demoRes);
  assert.ok(cookie.startsWith('hd_session='), 'Demo login should set session cookie');

  const meRes = await apiFetch('/api/auth/me', { cookie });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.data.user.id, 'USR-DEMO-VIEWER');

  const summaryRes = await apiFetch('/api/admin/summary', { cookie });
  assert.equal(summaryRes.status, 200);
  assert.ok(summaryRes.data.data.overview.totalParticipatingColleges > 0);

  const colDetail = await apiFetch('/api/colleges/COL-001', { cookie });
  assert.equal(colDetail.status, 200);

  const logoutRes = await apiFetch('/api/auth/logout', {
    method: 'POST',
    cookie
  });
  assert.equal(logoutRes.status, 200);

  const afterLogout = await apiFetch('/api/auth/me', { cookie });
  assert.equal(afterLogout.status, 401);
});

test('Andhra Pradesh 29 districts, pending verification completionRate (0%), and performance filtering/sorting', async () => {
  const { AP_DISTRICTS, resolveCollegeDistrict } = require('../config/apDistricts');
  const { normalizeCollegeDoc, normalizeRegistrationDoc } = require('../config/mongoSchemaMap');

  assert.equal(AP_DISTRICTS.length, 29);
  assert.ok(AP_DISTRICTS.includes('Madanapalle'));
  assert.ok(AP_DISTRICTS.includes('Markapuram'));
  assert.ok(AP_DISTRICTS.includes('Polavaram'));

  assert.equal(
    resolveCollegeDistrict({ name: 'Tirumala Engineering College', city: 'Guntur', state: 'Andhra Pradesh' }),
    'Palnadu'
  );
  assert.equal(
    resolveCollegeDistrict({ name: 'PVKK Institute of Technology', city: 'Anantapur', state: 'Andhra Pradesh' }),
    'Ananthapuramu'
  );
  assert.equal(
    resolveCollegeDistrict({ name: 'MITS Deemed to University', city: 'Madanapalle', state: 'Andhra Pradesh' }),
    'Madanapalle'
  );

  const colA = normalizeCollegeDoc({ _id: 'COL-AP-1', name: 'College One', code: 'AP1', city: 'Guntur', state: 'Andhra Pradesh' });
  const colB = normalizeCollegeDoc({ _id: 'COL-AP-2', name: 'College Two', code: 'AP2', city: 'Vijayawada', state: 'Andhra Pradesh' });
  const regsA = [];
  for (let i = 0; i < 55; i += 1) {
    regsA.push(
      normalizeRegistrationDoc(
        {
          _id: `RA-${i}`,
          collegeId: 'COL-AP-1',
          studentId: `SA-${i}`,
          teamId: i < 10 ? `TA-${Math.floor(i / 2)}` : '',
          participationType: i < 10 ? 'Team' : 'Individual',
          payment_status: 'pending',
          registrationCompleted: false
        },
        [colA, colB]
      )
    );
  }
  const regsB = [
    normalizeRegistrationDoc(
      {
        _id: 'RB-1',
        collegeId: 'COL-AP-2',
        studentId: 'SB-1',
        participationType: 'Individual',
        payment_status: 'success',
        registrationCompleted: true
      },
      [colA, colB]
    ),
    normalizeRegistrationDoc(
      {
        _id: 'RB-2',
        collegeId: 'COL-AP-2',
        studentId: 'SB-2',
        participationType: 'Individual',
        status: 'Pending Verification',
        payment_status: 'pending',
        registrationCompleted: false
      },
      [colA, colB]
    )
  ];

  const originalGetRegistrations = dataStore.getRegistrations.bind(dataStore);
  const originalGetColleges = dataStore.getColleges.bind(dataStore);
  const originalGetStudents = dataStore.getStudents.bind(dataStore);

  dataStore.getColleges = async () => [colA, colB];
  dataStore.getRegistrations = async () => [...regsA, ...regsB];
  dataStore.getStudents = async () => [];

  try {
    const demoRes = await apiFetch('/api/auth/demo-login', { method: 'POST' });
    const cookie = extractCookie(demoRes);

    const lbAll = await apiFetch('/api/leaderboard?sortBy=performanceScore&sortOrder=desc', { cookie });
    assert.equal(lbAll.status, 200);
    assert.equal(lbAll.data.data.availableDistricts.length, 29);
    const first = lbAll.data.data.items[0];
    const second = lbAll.data.data.items[1];
    assert.equal(first.collegeId, 'COL-AP-2');
    assert.equal(first.totalRegistrations, 1);
    assert.equal(first.district, 'NTR');
    assert.equal(first.completedCount, 1);
    assert.equal(first.pendingTotal, 1);
    assert.equal(first.completionRate, 50);
    assert.equal(first.performanceTier, 'On Track');

    assert.equal(second.collegeId, 'COL-AP-1');
    assert.equal(second.totalRegistrations, 0);
    assert.equal(second.teamCount, 0);
    assert.equal(second.pendingTotal, 55);
    assert.equal(second.completedCount, 0);
    assert.equal(second.completionRate, 0);
    assert.equal(second.performanceTier, 'Zero');
    assert.equal(second.district, 'Guntur');

    const byDistrict = await apiFetch('/api/leaderboard?district=NTR', { cookie });
    assert.equal(byDistrict.status, 200);
    assert.equal(byDistrict.data.data.items.length, 1);
    assert.equal(byDistrict.data.data.items[0].collegeId, 'COL-AP-2');

    const byPerf = await apiFetch('/api/leaderboard?performance=on_track', { cookie });
    assert.equal(byPerf.status, 200);
    assert.equal(byPerf.data.data.items.length, 1);
    assert.equal(byPerf.data.data.items[0].collegeId, 'COL-AP-2');

    const adminSum = await apiFetch('/api/admin/summary', { cookie });
    assert.equal(adminSum.status, 200);
    assert.equal(adminSum.data.data.overview.totalRegistrations, 57);
    assert.equal(adminSum.data.data.overview.teamCount, 5);
    assert.equal(adminSum.data.data.overview.completedCount, 1);
    assert.equal(adminSum.data.data.overview.pendingCount, 56);

    // Export CSV verification
    const csvRes = await fetch(`${baseUrl}/api/leaderboard/export?format=csv`, {
      headers: { Cookie: cookie }
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/i);
    const csvText = await csvRes.text();
    assert.ok(
      csvText.includes(
        'Rank,College Name,Code,Location,Total Registrations,Completed Registrations,Pending'
      )
    );
    assert.ok(csvText.includes('College One'));
    assert.ok(csvText.includes('College Two'));

    // Export Excel (.xlsx) OOXML ZIP verification
    const { readZipEntries } = require('../scripts/importPendingStudents');
    const xlsxRes = await fetch(`${baseUrl}/api/leaderboard/export?format=xlsx&district=NTR`, {
      headers: { Cookie: cookie }
    });
    assert.equal(xlsxRes.status, 200);
    assert.match(
      xlsxRes.headers.get('content-type') || '',
      /spreadsheetml\.sheet/i
    );
    const xlsxBuffer = Buffer.from(await xlsxRes.arrayBuffer());
    const zipEntries = readZipEntries(xlsxBuffer);
    assert.ok(zipEntries.has('xl/worksheets/sheet1.xml'));
    const sheetXml = zipEntries.get('xl/worksheets/sheet1.xml');
    assert.ok(sheetXml.includes('College Two'));
    assert.ok(!sheetXml.includes('College One'), 'Filtered district export should exclude non-matching rows');
  } finally {
    dataStore.getRegistrations = originalGetRegistrations;
    dataStore.getColleges = originalGetColleges;
    dataStore.getStudents = originalGetStudents;
  }
});

test('Read-only proxy blocks writes on external DB handles and credential tracking persists in dashboard DB', async () => {
  const { wrapReadOnlyDb } = db;
  const fakeRawCol = {
    collectionName: 'registrations',
    find: () => ({ toArray: async () => [{ ok: true }] }),
    findOne: async () => ({ ok: true }),
    countDocuments: async () => 1,
    aggregate: (pipeline) => ({ toArray: async () => pipeline }),
    insertOne: async () => ({ acknowledged: true }),
    updateOne: async () => ({ acknowledged: true }),
    deleteOne: async () => ({ acknowledged: true }),
    bulkWrite: async () => ({ acknowledged: true }),
    createIndex: async () => 'idx'
  };
  const fakeRawDb = {
    databaseName: 'external_ro',
    collection: () => fakeRawCol,
    listCollections: () => ({ toArray: async () => [] }),
    command: async (cmd) => cmd,
    createCollection: async () => ({})
  };

  const roDb = wrapReadOnlyDb(fakeRawDb, 'cluster1');
  const roCol = roDb.collection('registrations');
  assert.deepEqual(await roCol.find().toArray(), [{ ok: true }]);
  assert.equal(await roCol.countDocuments(), 1);
  assert.deepEqual(await roDb.command({ ping: 1 }), { ping: 1 });

  assert.throws(() => roDb.createCollection('evil'), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(() => roDb.command({ insert: 'registrations' }), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(() => roCol.insertOne({ a: 1 }), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(() => roCol.updateOne({}, { $set: { a: 1 } }), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(() => roCol.deleteOne({}), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(() => roCol.bulkWrite([]), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(() => roCol.createIndex({ email: 1 }), (err) => err.code === 'READ_ONLY_VIOLATION');
  assert.throws(
    () => roCol.aggregate([{ $match: {} }, { $out: 'copy' }]),
    (err) => err.code === 'READ_ONLY_VIOLATION'
  );

  // Admin registers a new member credential into dashboard DB and that user logs in via OTP
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');
  const regUserRes = await apiFetch('/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      email: 'newmember@nitblr.edu',
      fullName: 'New Member Rep',
      role: 'TPO',
      collegeId: 'COL-001'
    }
  });
  assert.equal(regUserRes.status, 201);
  assert.equal(regUserRes.data.data.user.email, 'newmember@nitblr.edu');
  assert.equal(regUserRes.data.data.user.collegeId, 'COL-001');

  const memberSession = await loginAs('newmember@nitblr.edu');
  assert.equal(memberSession.user.collegeId, 'COL-001');

  const usersListRes = await apiFetch('/api/admin/users', { cookie: adminCookie });
  assert.equal(usersListRes.status, 200);
  const tracked = usersListRes.data.data.items.find((u) => u.email === 'newmember@nitblr.edu');
  assert.ok(tracked);
  assert.equal(tracked.loginCount, 1);
  assert.ok(tracked.lastLoginAt);
  assert.ok(mockStore.dashboard.login_logs.some((l) => l.email === 'newmember@nitblr.edu'));

  // Importer script is blocked when externalReadOnly is enabled
  const { importPendingStudents } = require('../scripts/importPendingStudents');
  await assert.rejects(
    () => importPendingStudents('nonexistent.xlsx'),
    (err) => err.code === 'READ_ONLY_VIOLATION'
  );
});

test('Registration flow: mail -> email OTP -> 2FA QR -> 6-digit TOTP -> dashboard -> subsequent OTP login', async () => {
  const { generateTotpCode } = require('../utils/totpUtils');

  const colsRes = await apiFetch('/api/auth/colleges');
  assert.equal(colsRes.status, 200);
  assert.ok(colsRes.data.data.items.length > 0);

  const missingNameRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: { email: 'noname@nitblr.edu', collegeId: 'COL-001' }
  });
  assert.equal(missingNameRes.status, 400);
  assert.equal(missingNameRes.data.error.code, 'FULL_NAME_REQUIRED');

  const badNameRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: { email: 'noname@nitblr.edu', fullName: '1234', collegeId: 'COL-001' }
  });
  assert.equal(badNameRes.status, 400);
  assert.equal(badNameRes.data.error.code, 'INVALID_FULL_NAME');

  const missingPhoneRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: { email: 'nophone@nitblr.edu', fullName: 'No Phone Rep', collegeId: 'COL-001' }
  });
  assert.equal(missingPhoneRes.status, 400);
  assert.equal(missingPhoneRes.data.error.code, 'PHONE_REQUIRED');

  const badPhoneRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'nophone@nitblr.edu',
      fullName: 'Bad Phone Rep',
      phone: '123',
      collegeId: 'COL-001'
    }
  });
  assert.equal(badPhoneRes.status, 400);
  assert.equal(badPhoneRes.data.error.code, 'INVALID_PHONE');

  const missingColRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', fullName: 'Fresh Rep', phone: '9876543210' }
  });
  assert.equal(missingColRes.status, 400);
  assert.equal(missingColRes.data.error.code, 'COLLEGE_REQUIRED');

  const sendRegRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'freshrep@nitblr.edu',
      fullName: '  fresh   rep ',
      phone: '98765 43210',
      collegeId: 'COL-001'
    }
  });
  assert.equal(sendRegRes.status, 200);
  assert.equal(sendRegRes.data.data.fullName, 'Fresh Rep');
  assert.equal(sendRegRes.data.data.phone, '9876543210');
  assert.equal(sendRegRes.data.data.emailSent, true);
  assert.equal(sendRegRes.data.data.devOtp, undefined);
  const regOtp = capturedSmtpOtps.get('freshrep@nitblr.edu');
  assert.match(regOtp, /^\d{6}$/);

  const badRegOtp = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', otp: '000000' }
  });
  assert.equal(badRegOtp.status, 401);
  assert.equal(badRegOtp.data.error.code, 'INVALID_OTP');

  const verifyRegOtp = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', otp: regOtp }
  });
  assert.equal(verifyRegOtp.status, 200);
  const { qrDataUrl, manualKey, otpauthUri } = verifyRegOtp.data.data;
  assert.match(qrDataUrl, /^data:image\/png;base64,/);
  assert.ok(manualKey.length >= 16);
  assert.ok(otpauthUri.startsWith('otpauth://totp/'));

  const bad2fa = await apiFetch('/api/auth/register/verify-2fa', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', code: '000000' }
  });
  assert.equal(bad2fa.status, 401);
  assert.equal(bad2fa.data.error.code, 'INVALID_2FA_CODE');

  const validTotp = generateTotpCode(manualKey);
  const ok2fa = await apiFetch('/api/auth/register/verify-2fa', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', code: validTotp }
  });
  assert.equal(ok2fa.status, 200);
  assert.equal(ok2fa.data.data.user.email, 'freshrep@nitblr.edu');
  assert.equal(ok2fa.data.data.user.collegeId, 'COL-001');
  assert.equal(ok2fa.data.data.user.totpEnabled, true);
  assert.equal(ok2fa.data.data.user.totpSecret, undefined);

  const regCookie = extractCookie(ok2fa);
  assert.ok(regCookie.startsWith('hd_session='));

  const dashRes = await apiFetch('/api/dashboard/summary', { cookie: regCookie });
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.data.data.collegePosition.collegeId, 'COL-001');

  await apiFetch('/api/auth/logout', { method: 'POST', cookie: regCookie });

  // Subsequent login for registered 2FA user displays QR code and uses Authenticator code (no email OTP sent)
  capturedSmtpOtps.delete('freshrep@nitblr.edu');
  const totpInitRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu' }
  });
  assert.equal(totpInitRes.status, 200);
  assert.equal(totpInitRes.data.data.authMethod, 'totp');
  assert.equal(totpInitRes.data.data.requiresAuthenticator, true);
  assert.equal(totpInitRes.data.data.emailSent, false);
  assert.match(totpInitRes.data.data.qrDataUrl, /^data:image\/png;base64,/);
  assert.equal(totpInitRes.data.data.manualKey, manualKey);
  assert.equal(capturedSmtpOtps.get('freshrep@nitblr.edu'), undefined);

  const badTotpLoginRes = await apiFetch('/api/auth/verify-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', otp: '000000' }
  });
  assert.equal(badTotpLoginRes.status, 401);
  assert.equal(badTotpLoginRes.data.error.code, 'INVALID_2FA_CODE');
  assert.match(badTotpLoginRes.data.error.message, /Google Authenticator or Microsoft Authenticator/i);

  const loginTotpCode = generateTotpCode(manualKey);
  const totpLoginRes = await apiFetch('/api/auth/verify-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', otp: loginTotpCode }
  });
  assert.equal(totpLoginRes.status, 200);
  assert.equal(totpLoginRes.data.data.user.collegeId, 'COL-001');
  assert.equal(totpLoginRes.data.data.user.totpEnabled, true);
  await apiFetch('/api/auth/logout', { method: 'POST', cookie: extractCookie(totpLoginRes) });

  // Registered user clicks "Send Mail OTP" option -> confirms email OTP -> receives updated QR -> confirms & logs in
  const mailOptRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', forceEmailOtp: true }
  });
  assert.equal(mailOptRes.status, 200);
  assert.equal(mailOptRes.data.data.authMethod, 'email_otp');
  assert.equal(mailOptRes.data.data.emailSent, true);
  const mailOptOtp = capturedSmtpOtps.get('freshrep@nitblr.edu');
  assert.match(mailOptOtp, /^\d{6}$/);

  const confirmMailOtpRes = await apiFetch('/api/auth/login/verify-email-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', otp: mailOptOtp }
  });
  assert.equal(confirmMailOtpRes.status, 200);
  assert.equal(confirmMailOtpRes.data.data.updatedQr, true);
  assert.match(confirmMailOtpRes.data.data.qrDataUrl, /^data:image\/png;base64,/);
  const updatedManualKey = confirmMailOtpRes.data.data.manualKey;
  assert.ok(updatedManualKey && updatedManualKey !== manualKey);

  const badUpdated2faRes = await apiFetch('/api/auth/login/confirm-2fa', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', code: '000000' }
  });
  assert.equal(badUpdated2faRes.status, 401);
  assert.equal(badUpdated2faRes.data.error.code, 'INVALID_2FA_CODE');

  const updatedTotpCode = generateTotpCode(updatedManualKey);
  const confirmUpdated2faRes = await apiFetch('/api/auth/login/confirm-2fa', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu', code: updatedTotpCode }
  });
  assert.equal(confirmUpdated2faRes.status, 200);
  assert.equal(confirmUpdated2faRes.data.data.user.email, 'freshrep@nitblr.edu');
  const updatedCookie = extractCookie(confirmUpdated2faRes);
  assert.ok(updatedCookie.startsWith('hd_session='));
  const updatedDashRes = await apiFetch('/api/dashboard/summary', { cookie: updatedCookie });
  assert.equal(updatedDashRes.status, 200);
  await apiFetch('/api/auth/logout', { method: 'POST', cookie: updatedCookie });

  // Verify subsequent login init returns the updated QR secret
  const afterUpdateInit = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'freshrep@nitblr.edu' }
  });
  assert.equal(afterUpdateInit.status, 200);
  assert.equal(afterUpdateInit.data.data.manualKey, updatedManualKey);

  // Register with "Others" custom college name -> stored in dashboard custom_colleges & users
  const customSend = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'customrep@newcollege.edu',
      fullName: 'Custom College Rep',
      phone: '9876543211',
      collegeId: '__OTHER__',
      customCollegeName: 'Sri Venkateswara Custom Institute, Tirupati'
    }
  });
  assert.equal(customSend.status, 200);
  const customOtp = capturedSmtpOtps.get('customrep@newcollege.edu');
  const customVerifyOtp = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: 'customrep@newcollege.edu', otp: customOtp }
  });
  assert.equal(customVerifyOtp.status, 200);
  const customTotp = generateTotpCode(customVerifyOtp.data.data.manualKey);
  const custom2fa = await apiFetch('/api/auth/register/verify-2fa', {
    method: 'POST',
    body: { email: 'customrep@newcollege.edu', code: customTotp }
  });
  assert.equal(custom2fa.status, 200);
  assert.equal(custom2fa.data.data.college.name, 'Sri Venkateswara Custom Institute, Tirupati');
  assert.equal(custom2fa.data.data.college.district, 'Tirupati');
  assert.equal(custom2fa.data.data.college.state, 'Andhra Pradesh');
  assert.ok(
    mockStore.dashboard.custom_colleges.some(
      (c) => c.name === 'Sri Venkateswara Custom Institute, Tirupati'
    )
  );

  const customCookie = extractCookie(custom2fa);
  const customDash = await apiFetch('/api/dashboard/summary', { cookie: customCookie });
  assert.equal(customDash.status, 200);
  assert.equal(
    customDash.data.data.collegePosition.collegeName,
    'Sri Venkateswara Custom Institute, Tirupati'
  );
  const customColProfile = await apiFetch('/api/colleges/' + encodeURIComponent(custom2fa.data.data.college.id), {
    cookie: customCookie
  });
  assert.equal(customColProfile.status, 200);
  assert.equal(customColProfile.data.data.college.state, 'Andhra Pradesh');
});

test('Already registered email cannot register with another college or re-register', async () => {
  // 1. User already registered with 2FA (freshrep@nitblr.edu -> COL-001) tries registering with COL-002
  const diffCollegeRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'freshrep@nitblr.edu',
      fullName: 'Fresh Rep',
      collegeId: 'COL-002'
    }
  });
  assert.equal(diffCollegeRes.status, 409);
  assert.equal(diffCollegeRes.data.error.code, 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE');
  assert.match(diffCollegeRes.data.error.message, /already registered/i);
  assert.match(diffCollegeRes.data.error.message, /cannot be registered with another college/i);

  // 2. Same registered email tries registering with "Others" custom college
  const otherCollegeRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'freshrep@nitblr.edu',
      fullName: 'Fresh Rep',
      collegeId: '__OTHER__',
      customCollegeName: 'Completely Different Institute'
    }
  });
  assert.equal(otherCollegeRes.status, 409);
  assert.equal(otherCollegeRes.data.error.code, 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE');

  // 3. Same registered email with totpEnabled=true tries registering again even for same college
  const sameCollegeRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'freshrep@nitblr.edu',
      fullName: 'Fresh Rep',
      collegeId: 'COL-001'
    }
  });
  assert.equal(sameCollegeRes.status, 409);
  assert.equal(sameCollegeRes.data.error.code, 'EMAIL_ALREADY_REGISTERED');

  // 4. Pre-assigned external email (rep@thapar.edu -> COL-015) tries registering with COL-001
  const preAssignedConflictRes = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'rep@thapar.edu',
      fullName: 'Thapar Rep',
      collegeId: 'COL-001'
    }
  });
  assert.equal(preAssignedConflictRes.status, 409);
  assert.equal(preAssignedConflictRes.data.error.code, 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE');

  // 5. Admin cannot reassign an already registered email to another college
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');
  const adminReassignRes = await apiFetch('/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      email: 'freshrep@nitblr.edu',
      fullName: 'Fresh Rep',
      role: 'TPO',
      collegeId: 'COL-002'
    }
  });
  assert.equal(adminReassignRes.status, 409);
  assert.equal(adminReassignRes.data.error.code, 'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE');
});

test('Live data updates reflect immediately on refresh and dashboard user fallback college resolves', async () => {
  // Add a dashboard user with a custom/unmatched college name string
  mockStore.dashboard.users.push({
    id: 'USR-FALLBACK-COL',
    fullName: 'Fallback User',
    email: 'fallbackrep@aditya.edu',
    role: 'TPO',
    collegeId: 'Aditya Custom Autonomous Institute',
    isActive: true
  });

  await dataStore.refresh();
  const fallbackCol = await dataStore.getCollegeById('Aditya Custom Autonomous Institute');
  assert.ok(fallbackCol, 'Fallback college should resolve for dashboard users');
  assert.equal(fallbackCol.name, 'Aditya Custom Autonomous Institute');

  // Verify live data updates when a new completed registration arrives in cluster1
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');
  const beforeLb = await apiFetch('/api/leaderboard?search=NITK&refresh=1', { cookie: adminCookie });
  assert.equal(beforeLb.status, 200);
  const beforeCompleted = beforeLb.data.data.items[0].totalRegistrations;

  mockStore.cluster1.registrations.push({
    registrationId: 'REG-LIVE-NEW-1',
    studentId: 'STU-LIVE-NEW-1',
    collegeId: 'COL-014',
    teamName: 'Individual',
    participationType: 'Individual',
    department: 'CSE',
    event: 'AI Challenge',
    payment_status: 'success',
    registrationCompleted: true,
    registeredAt: new Date().toISOString()
  });

  const afterLb = await apiFetch('/api/leaderboard?search=NITK&refresh=1', { cookie: adminCookie });
  assert.equal(afterLb.status, 200);
  assert.equal(afterLb.data.data.items[0].totalRegistrations, beforeCompleted + 1);
});

test('Admin Mail Management: single mail, bulk Excel upload, search, invite, access toggle, and multi-delete', async () => {
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');

  // 1. Add Single Mail
  const singleRes = await apiFetch('/api/admin/mails', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      email: 'singleinvite@college.edu',
      fullName: 'Single Invitee',
      phone: '9123456780',
      collegeId: 'COL-002'
    }
  });
  assert.equal(singleRes.status, 201);
  assert.equal(singleRes.data.data.item.email, 'singleinvite@college.edu');
  assert.equal(singleRes.data.data.item.invitationSent, false);
  assert.equal(singleRes.data.data.item.accountActivated, false);
  assert.equal(singleRes.data.data.item.isActive, true);

  // 2. Bulk Excel (.xlsx) upload
  const xlsxBuf = buildXlsxBuffer('BulkMails', ['email', 'fullName', 'phone', 'college'], [
    ['bulk1@nitblr.edu', 'Bulk One', '9876500001', 'NIT Bengaluru'],
    ['bulk2@vitv.edu', 'Bulk Two', '9876500002', 'COL-002'],
    ['singleinvite@college.edu', 'Duplicate', '', ''],
    ['not-an-email', 'Invalid', '', '']
  ]);
  const bulkRes = await apiFetch('/api/admin/mails/bulk', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      fileBase64: xlsxBuf.toString('base64'),
      fileName: 'bulk-mails.xlsx'
    }
  });
  assert.equal(bulkRes.status, 201);
  assert.equal(bulkRes.data.data.addedCount, 2);
  assert.equal(bulkRes.data.data.skippedCount, 1);
  assert.equal(bulkRes.data.data.invalidCount, 1);

  // 3. Search bar query
  const searchRes = await apiFetch('/api/admin/mails?search=bulk1@nitblr.edu', { cookie: adminCookie });
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.data.items.length, 1);
  assert.equal(searchRes.data.data.items[0].phone, '9876500001');

  // 4. Send invitation
  const inviteRes = await apiFetch('/api/admin/mails/send-invitation', {
    method: 'POST',
    cookie: adminCookie,
    body: { emails: ['singleinvite@college.edu', 'bulk1@nitblr.edu'] }
  });
  assert.equal(inviteRes.status, 200);
  assert.equal(inviteRes.data.data.sentCount, 2);
  assert.ok(capturedInvitations.some((i) => i.to === 'singleinvite@college.edu'));

  const afterInviteList = await apiFetch('/api/admin/mails?search=singleinvite@college.edu', {
    cookie: adminCookie
  });
  assert.equal(afterInviteList.data.data.items[0].invitationSent, true);

  // 5. Remove Access blocks login and purges active sessions; Activate restores access
  const invitedSession = await loginAs('singleinvite@college.edu');
  assert.ok(invitedSession.cookie);

  const removeAccessRes = await apiFetch('/api/admin/mails/singleinvite%40college.edu/access', {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isActive: false }
  });
  assert.equal(removeAccessRes.status, 200);
  assert.equal(removeAccessRes.data.data.item.isActive, false);

  const blockedMeRes = await apiFetch('/api/auth/me', { cookie: invitedSession.cookie });
  assert.equal(blockedMeRes.status, 401);

  const blockedOtpRes = await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'singleinvite@college.edu' }
  });
  assert.equal(blockedOtpRes.status, 404);

  const restoreAccessRes = await apiFetch('/api/admin/mails/singleinvite%40college.edu/access', {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isActive: true }
  });
  assert.equal(restoreAccessRes.status, 200);
  assert.equal(restoreAccessRes.data.data.item.isActive, true);

  // 6. Multi-select permanent Delete Mail
  const deleteRes = await apiFetch('/api/admin/mails', {
    method: 'DELETE',
    cookie: adminCookie,
    body: { emails: ['singleinvite@college.edu', 'bulk1@nitblr.edu'] }
  });
  assert.equal(deleteRes.status, 200);
  assert.equal(deleteRes.data.data.deletedCount, 2);

  const afterDeleteSearch = await apiFetch('/api/admin/mails?search=singleinvite@college.edu', {
    cookie: adminCookie
  });
  assert.equal(afterDeleteSearch.data.data.items.length, 0);
});

test('Super Admin role: full user details, account control, 2FA reset, and permanent deletion', async () => {
  // Seed a Super Admin user in dashboard store
  mockStore.dashboard.users.push({
    id: 'USR-SUPERADMIN-01',
    fullName: 'Chief Super Admin',
    email: 'superadmin@test.local',
    phone: '9999988888',
    role: 'Super Admin',
    collegeId: null,
    designation: 'Super Administrator',
    isActive: true
  });
  await dataStore.refresh();

  // Regular Admin must be forbidden from /api/super-admin/*
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');
  const forbiddenRes = await apiFetch('/api/super-admin/users', { cookie: adminCookie });
  assert.equal(forbiddenRes.status, 403);

  // Super Admin logs in and gets full user details including phone
  const { cookie: superCookie, user: superUser } = await loginAs('superadmin@test.local');
  assert.equal(superUser.role, 'Super Admin');

  const usersRes = await apiFetch('/api/super-admin/users?search=freshrep@nitblr.edu', {
    cookie: superCookie
  });
  assert.equal(usersRes.status, 200);
  assert.equal(usersRes.data.data.items.length, 1);
  const targetUser = usersRes.data.data.items[0];
  assert.equal(targetUser.phone, '9876543210');
  assert.equal(targetUser.totpEnabled, true);

  // Super Admin edits user details and resets 2FA
  const updateRes = await apiFetch(`/api/super-admin/users/${encodeURIComponent(targetUser.email)}`, {
    method: 'PATCH',
    cookie: superCookie,
    body: {
      fullName: 'Updated Fresh Rep',
      phone: '9111122222',
      role: 'TPO',
      reset2fa: true
    }
  });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.data.data.user.fullName, 'Updated Fresh Rep');
  assert.equal(updateRes.data.data.user.phone, '9111122222');
  assert.equal(updateRes.data.data.user.role, 'TPO');
  assert.equal(updateRes.data.data.user.totpEnabled, false);

  // Super Admin permanently deletes a user account
  const deleteRes = await apiFetch('/api/super-admin/users/bulk2%40vitv.edu', {
    method: 'DELETE',
    cookie: superCookie
  });
  assert.equal(deleteRes.status, 200);
  assert.equal(deleteRes.data.data.deletedCount, 1);
});

test('Traffic Guard: queues 10+ simultaneous requests with staggered delay without crashing', async () => {
  const express = require('express');
  const guard = createTrafficGuard({ maxConcurrent: 2, queueDelayMs: 35, maxQueueLength: 50 });
  const testApp = express();
  let currentInFlight = 0;
  let peakInFlight = 0;

  testApp.use(guard);
  testApp.get('/burst', async (_req, res) => {
    currentInFlight += 1;
    peakInFlight = Math.max(peakInFlight, currentInFlight);
    await new Promise((r) => setTimeout(r, 25));
    currentInFlight -= 1;
    res.json({ ok: true });
  });

  const testSrv = await new Promise((resolve) => {
    const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${testSrv.address().port}/burst`;

  try {
    const t0 = Date.now();
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => fetch(url).then((r) => r.json()))
    );
    const elapsed = Date.now() - t0;
    assert.equal(responses.length, 12);
    assert.ok(responses.every((r) => r.ok === true));
    assert.ok(peakInFlight <= 2, `Expected max 2 concurrent handlers, got ${peakInFlight}`);
    assert.ok(elapsed >= 120, `Expected staggered queueing delay, finished in ${elapsed}ms`);
  } finally {
    await new Promise((resolve) => testSrv.close(resolve));
  }
});

test('Strict .env Admin & Super Admin allowlist restricts admin portals strictly to configured emails', async () => {
  const prevStrict = config.strictEnvAdminAllowlist;
  const prevSuper = config.superAdminEmails;
  const prevAdmin = config.adminEmails;

  config.strictEnvAdminAllowlist = true;
  config.superAdminEmails = ['envsuper@test.local'];
  config.adminEmails = ['envadmin@test.local'];

  try {
    await dataStore.refresh();

    // Non-allowlisted legacy admin cannot log in as Admin or open Admin portal
    const blockedSend = await apiFetch('/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'coordinator@test.local' }
    });
    assert.equal(blockedSend.status, 404);

    // Demo login is blocked under strict .env allowlist
    const blockedDemo = await apiFetch('/api/auth/demo-login', { method: 'POST' });
    assert.equal(blockedDemo.status, 403);
    assert.equal(blockedDemo.data.error.code, 'DEMO_LOGIN_DISABLED');

    // Allowlisted Admin logs in and opens Admin portal, but NOT Super Admin portal
    const { cookie: envAdminCookie, user: envAdminUser } = await loginAs('envadmin@test.local');
    assert.equal(envAdminUser.role, 'Admin');
    const adminMailsRes = await apiFetch('/api/admin/mails', { cookie: envAdminCookie });
    assert.equal(adminMailsRes.status, 200);
    const adminSuperRes = await apiFetch('/api/super-admin/users', { cookie: envAdminCookie });
    assert.equal(adminSuperRes.status, 403);

    // Allowlisted Super Admin logs in and opens both Super Admin and Admin portals
    const { cookie: envSuperCookie, user: envSuperUser } = await loginAs('envsuper@test.local');
    assert.equal(envSuperUser.role, 'Super Admin');
    const superUsersRes = await apiFetch('/api/super-admin/users', { cookie: envSuperCookie });
    assert.equal(superUsersRes.status, 200);
    const superAdminMailsRes = await apiFetch('/api/admin/mails', { cookie: envSuperCookie });
    assert.equal(superAdminMailsRes.status, 200);
  } finally {
    config.strictEnvAdminAllowlist = prevStrict;
    config.superAdminEmails = prevSuper;
    config.adminEmails = prevAdmin;
    await dataStore.refresh();
  }
});

test('Role-locked invitations restrict TPO to assigned college and Admin/Super Admin to specified roles', async () => {
  const { generateTotpCode } = require('../utils/totpUtils');
  const prevStrict = config.strictEnvAdminAllowlist;
  const prevSuper = config.superAdminEmails;
  const prevAdmin = config.adminEmails;

  config.strictEnvAdminAllowlist = true;
  config.superAdminEmails = ['superrole@test.local'];
  config.adminEmails = ['adminrole@test.local'];

  try {
    await dataStore.refresh();
    const { cookie: superCookie } = await loginAs('superrole@test.local');
    const { cookie: adminCookie } = await loginAs('adminrole@test.local');

    // 1. Adding TPO without a college fails cleanly
    const missingCollegeRes = await apiFetch('/api/admin/mails', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        email: 'unscopedtpo@college.edu',
        role: 'TPO'
      }
    });
    assert.equal(missingCollegeRes.status, 400);
    assert.equal(missingCollegeRes.data.error.code, 'COLLEGE_REQUIRED');

    // 2. Adding TPO with an assigned college succeeds
    const addTpoRes = await apiFetch('/api/admin/mails', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        email: 'tpo.vitv@vit.ac.in',
        fullName: 'VIT TPO Officer',
        phone: '9888877777',
        role: 'TPO',
        collegeId: 'COL-002'
      }
    });
    assert.equal(addTpoRes.status, 201);
    assert.equal(addTpoRes.data.data.item.role, 'TPO');
    assert.equal(addTpoRes.data.data.item.collegeId, 'COL-002');
    assert.equal(addTpoRes.data.data.item.accessScope, 'college');

    // 3. Bulk Excel upload supports role column + defaultRole fallback + rejects unscoped college roles
    const bulkRoleXlsx = buildXlsxBuffer('BulkRoles', ['email', 'fullName', 'role', 'college'], [
      ['tpo.col1@nitblr.edu', 'NIT TPO', 'TPO', 'COL-001'],
      ['tpo.missing@none.edu', 'Missing College TPO', 'TPO', ''],
      ['rep.fallback@vit.ac.in', 'VIT Fallback', '', 'COL-002']
    ]);
    const bulkRoleRes = await apiFetch('/api/admin/mails/bulk', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fileBase64: bulkRoleXlsx.toString('base64'),
        fileName: 'bulk-roles.xlsx',
        defaultRole: 'TPO'
      }
    });
    assert.equal(bulkRoleRes.status, 201);
    assert.equal(bulkRoleRes.data.data.addedCount, 2);
    assert.equal(bulkRoleRes.data.data.invalidCount, 1);

    // Removed legacy roles ('Principal', 'College Representative') are rejected on Super Admin role updates
    const legacyRoleReject = await apiFetch('/api/super-admin/users/rep.fallback%40vit.ac.in', {
      method: 'PATCH',
      cookie: superCookie,
      body: { role: 'Principal' }
    });
    assert.equal(legacyRoleReject.status, 400);
    assert.equal(legacyRoleReject.data.error.code, 'INVALID_ROLE');

    // 4. Send TPO invitation and verify invite token metadata
    const inviteTpoRes = await apiFetch('/api/admin/mails/send-invitation', {
      method: 'POST',
      cookie: adminCookie,
      body: { emails: ['tpo.vitv@vit.ac.in'] }
    });
    assert.equal(inviteTpoRes.status, 200);
    assert.equal(inviteTpoRes.data.data.sentCount, 1);

    const tpoInvite = [...capturedInvitations]
      .reverse()
      .find((entry) => entry.to === 'tpo.vitv@vit.ac.in');
    assert.ok(tpoInvite && tpoInvite.inviteToken);
    assert.equal(tpoInvite.role, 'TPO');

    const inviteLookupRes = await apiFetch(
      `/api/auth/invite?token=${encodeURIComponent(tpoInvite.inviteToken)}`
    );
    assert.equal(inviteLookupRes.status, 200);
    assert.equal(inviteLookupRes.data.data.email, 'tpo.vitv@vit.ac.in');
    assert.equal(inviteLookupRes.data.data.role, 'TPO');
    assert.equal(inviteLookupRes.data.data.isCollegeScoped, true);
    assert.equal(inviteLookupRes.data.data.collegeId, 'COL-002');

    // 5. Invited TPO cannot register with a different college
    const mismatchRes = await apiFetch('/api/auth/register/send-otp', {
      method: 'POST',
      body: {
        email: 'tpo.vitv@vit.ac.in',
        fullName: 'VIT TPO Officer',
        phone: '9888877777',
        collegeId: 'COL-001',
        inviteToken: tpoInvite.inviteToken
      }
    });
    assert.equal(mismatchRes.status, 403);
    assert.equal(mismatchRes.data.error.code, 'INVITE_COLLEGE_MISMATCH');

    // 6. Invited TPO activates under COL-002 and is restricted to COL-002 only
    const tpoSendRes = await apiFetch('/api/auth/register/send-otp', {
      method: 'POST',
      body: {
        email: 'tpo.vitv@vit.ac.in',
        fullName: 'VIT TPO Officer',
        phone: '9888877777',
        collegeId: 'COL-002',
        inviteToken: tpoInvite.inviteToken
      }
    });
    assert.equal(tpoSendRes.status, 200);
    const tpoEmailOtp = capturedSmtpOtps.get('tpo.vitv@vit.ac.in');
    const tpoVerifyOtpRes = await apiFetch('/api/auth/register/verify-otp', {
      method: 'POST',
      body: { email: 'tpo.vitv@vit.ac.in', otp: tpoEmailOtp }
    });
    assert.equal(tpoVerifyOtpRes.status, 200);
    const tpo2faRes = await apiFetch('/api/auth/register/verify-2fa', {
      method: 'POST',
      body: {
        email: 'tpo.vitv@vit.ac.in',
        code: generateTotpCode(tpoVerifyOtpRes.data.data.manualKey)
      }
    });
    assert.equal(tpo2faRes.status, 200);
    assert.equal(tpo2faRes.data.data.user.role, 'TPO');
    assert.equal(tpo2faRes.data.data.user.collegeId, 'COL-002');
    const tpoCookie = extractCookie(tpo2faRes);

    // Token is consumed after activation
    const usedInviteRes = await apiFetch(
      `/api/auth/invite?token=${encodeURIComponent(tpoInvite.inviteToken)}`
    );
    assert.equal(usedInviteRes.status, 404);

    // TPO accesses own college COL-002 (200), denied COL-001 (403), denied Admin/Super Admin portals (403)
    const ownCollegeProfile = await apiFetch('/api/colleges/COL-002', { cookie: tpoCookie });
    assert.equal(ownCollegeProfile.status, 200);
    const otherCollegeProfile = await apiFetch('/api/colleges/COL-001', { cookie: tpoCookie });
    assert.equal(otherCollegeProfile.status, 403);
    const otherCollegeDash = await apiFetch('/api/dashboard/summary?collegeId=COL-001', {
      cookie: tpoCookie
    });
    assert.equal(otherCollegeDash.status, 403);
    const tpoAdminPortal = await apiFetch('/api/admin/mails', { cookie: tpoCookie });
    assert.equal(tpoAdminPortal.status, 403);
    const tpoSuperPortal = await apiFetch('/api/super-admin/users', { cookie: tpoCookie });
    assert.equal(tpoSuperPortal.status, 403);

    // 7. Super Admin invites an Admin email -> activates with collegeId=null -> Admin portal only
    const addInvitedAdmin = await apiFetch('/api/admin/mails', {
      method: 'POST',
      cookie: superCookie,
      body: {
        email: 'invited.admin@test.local',
        fullName: 'Invited Admin',
        phone: '9777766666',
        role: 'Admin'
      }
    });
    // Not in ADMIN_EMAILS yet -> blocked by strict allowlist
    assert.equal(addInvitedAdmin.status, 403);

    config.adminEmails = ['adminrole@test.local', 'invited.admin@test.local'];
    config.superAdminEmails = ['superrole@test.local', 'invited.super@test.local'];
    await dataStore.refresh();

    const addAllowedAdmin = await apiFetch('/api/admin/mails', {
      method: 'POST',
      cookie: superCookie,
      body: {
        email: 'invited.admin@test.local',
        fullName: 'Invited Admin',
        phone: '9777766666',
        role: 'Admin'
      }
    });
    assert.equal(addAllowedAdmin.status, 201);
    assert.equal(addAllowedAdmin.data.data.item.collegeId, null);

    const addAllowedSuper = await apiFetch('/api/admin/mails', {
      method: 'POST',
      cookie: superCookie,
      body: {
        email: 'invited.super@test.local',
        fullName: 'Invited Super Admin',
        phone: '9777755555',
        role: 'Super Admin'
      }
    });
    assert.equal(addAllowedSuper.status, 201);
    assert.equal(addAllowedSuper.data.data.item.collegeId, null);

    const inviteAdminsRes = await apiFetch('/api/admin/mails/send-invitation', {
      method: 'POST',
      cookie: superCookie,
      body: { emails: ['invited.admin@test.local', 'invited.super@test.local'] }
    });
    assert.equal(inviteAdminsRes.status, 200);
    assert.equal(inviteAdminsRes.data.data.sentCount, 2);

    const adminInviteEntry = [...capturedInvitations]
      .reverse()
      .find((entry) => entry.to === 'invited.admin@test.local');
    const superInviteEntry = [...capturedInvitations]
      .reverse()
      .find((entry) => entry.to === 'invited.super@test.local');

    // Activate invited Super Admin WITHOUT selecting any college
    const superInviteDetails = await apiFetch(
      `/api/auth/invite?token=${encodeURIComponent(superInviteEntry.inviteToken)}`
    );
    assert.equal(superInviteDetails.status, 200);
    assert.equal(superInviteDetails.data.data.role, 'Super Admin');
    assert.equal(superInviteDetails.data.data.isCollegeScoped, false);
    assert.equal(superInviteDetails.data.data.collegeId, null);

    const superRegSend = await apiFetch('/api/auth/register/send-otp', {
      method: 'POST',
      body: {
        email: 'invited.super@test.local',
        fullName: 'Invited Super Admin',
        phone: '9777755555',
        inviteToken: superInviteEntry.inviteToken
      }
    });
    assert.equal(superRegSend.status, 200);
    const superOtp = capturedSmtpOtps.get('invited.super@test.local');
    const superOtpVerify = await apiFetch('/api/auth/register/verify-otp', {
      method: 'POST',
      body: { email: 'invited.super@test.local', otp: superOtp }
    });
    assert.equal(superOtpVerify.status, 200);
    const super2fa = await apiFetch('/api/auth/register/verify-2fa', {
      method: 'POST',
      body: {
        email: 'invited.super@test.local',
        code: generateTotpCode(superOtpVerify.data.data.manualKey)
      }
    });
    assert.equal(super2fa.status, 200);
    assert.equal(super2fa.data.data.user.role, 'Super Admin');
    assert.equal(super2fa.data.data.user.collegeId, null);
    const newSuperCookie = extractCookie(super2fa);
    assert.equal((await apiFetch('/api/super-admin/users', { cookie: newSuperCookie })).status, 200);
    assert.equal((await apiFetch('/api/admin/mails', { cookie: newSuperCookie })).status, 200);

    // 8. Removing access invalidates pending invitation link
    const revokeRes = await apiFetch('/api/admin/mails/invited.admin%40test.local/access', {
      method: 'PATCH',
      cookie: superCookie,
      body: { isActive: false }
    });
    assert.equal(revokeRes.status, 200);
    const revokedInviteCheck = await apiFetch(
      `/api/auth/invite?token=${encodeURIComponent(adminInviteEntry.inviteToken)}`
    );
    assert.equal(revokedInviteCheck.status, 403);
    assert.equal(revokedInviteCheck.data.error.code, 'ACCOUNT_INACTIVE');
  } finally {
    config.strictEnvAdminAllowlist = prevStrict;
    config.superAdminEmails = prevSuper;
    config.adminEmails = prevAdmin;
    await dataStore.refresh();
  }
});

test('Cross-origin Render HTTPS sets SameSite=None Secure cookies and supports Bearer token fallback', async () => {
  await apiFetch('/api/auth/send-otp', {
    method: 'POST',
    body: { email: 'coordinator@test.local' }
  });
  const otp = capturedSmtpOtps.get('coordinator@test.local');

  const verifyRes = await apiFetch('/api/auth/verify-otp', {
    method: 'POST',
    headers: {
      'X-Forwarded-Proto': 'https'
    },
    body: { email: 'coordinator@test.local', otp }
  });
  assert.equal(verifyRes.status, 200);

  const setCookieHeader = verifyRes.headers.get('set-cookie') || '';
  assert.match(setCookieHeader, /SameSite=None/i);
  assert.match(setCookieHeader, /;\s*Secure/i);

  const bearerToken = verifyRes.data.data.token;
  assert.ok(bearerToken && bearerToken.includes('.'));

  // Without cookie (simulating strict third-party cookie blocking), Bearer token authorizes dashboard endpoints
  const lbRes = await apiFetch('/api/leaderboard?sortBy=rank&sortOrder=asc&page=1&limit=10', {
    headers: { Authorization: `Bearer ${bearerToken}` }
  });
  assert.equal(lbRes.status, 200);

  const adminSumRes = await apiFetch('/api/admin/summary', {
    headers: { Authorization: `Bearer ${bearerToken}` }
  });
  assert.equal(adminSumRes.status, 200);

  const sessionRes = await apiFetch('/api/auth/session', {
    headers: { Authorization: `Bearer ${bearerToken}` }
  });
  assert.equal(sessionRes.status, 200);
  assert.equal(sessionRes.data.data.authenticated, true);

  await apiFetch('/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearerToken}` }
  });

  const expiredRes = await apiFetch('/api/admin/summary', {
    headers: { Authorization: `Bearer ${bearerToken}` }
  });
  assert.equal(expiredRes.status, 401);
});

test('Admin and Super Admin can delete colleges from the rank table without modifying external DBs', async () => {
  const { cookie: tpoCookie } = await loginAs('tpo@nitk.edu');
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');
  const { cookie: superCookie } = await loginAs('superadmin@test.local');

  try {
    // TPO cannot delete any college
    const tpoDelete = await apiFetch('/api/admin/colleges/COL-002', {
      method: 'DELETE',
      cookie: tpoCookie
    });
    assert.equal(tpoDelete.status, 403);

    const beforeSummary = await apiFetch('/api/admin/summary', { cookie: adminCookie });
    const beforeCount = beforeSummary.data.data.overview.totalParticipatingColleges;

    // Admin deletes COL-002
    const adminDelete = await apiFetch('/api/admin/colleges/COL-002', {
      method: 'DELETE',
      cookie: adminCookie
    });
    assert.equal(adminDelete.status, 200);
    assert.equal(adminDelete.data.data.deletedCollegeId, 'COL-002');

    const afterAdminSummary = await apiFetch('/api/admin/summary', { cookie: adminCookie });
    assert.equal(afterAdminSummary.data.data.overview.totalParticipatingColleges, beforeCount - 1);

    const lbSearch = await apiFetch('/api/leaderboard?search=VITV', { cookie: adminCookie });
    assert.equal(lbSearch.status, 200);
    assert.equal(lbSearch.data.data.items.length, 0);

    // Super Admin deletes COL-014
    const superDelete = await apiFetch('/api/admin/colleges/COL-014', {
      method: 'DELETE',
      cookie: superCookie
    });
    assert.equal(superDelete.status, 200);
    assert.equal(superDelete.data.data.deletedCollegeId, 'COL-014');

    const afterSuperSummary = await apiFetch('/api/admin/summary', { cookie: superCookie });
    assert.equal(afterSuperSummary.data.data.overview.totalParticipatingColleges, beforeCount - 2);
  } finally {
    if (Array.isArray(mockStore.dashboard.deleted_colleges)) {
      mockStore.dashboard.deleted_colleges.length = 0;
    }
    await dataStore.refresh();
  }
});

test('Super Admin bulk CSV/Excel import supports TPO sheet headers, slash-separated phones, spaced emails, and unlisted colleges', async () => {
  const { cookie: superCookie } = await loginAs('superadmin@test.local');

  const csvSheet = [
    'Sl.No,Name of the College,Type of college ,College Zone,District,Name of the TPO,Contact # of the TPO,Email ID',
    '1,NIT Bengaluru,Autonomous College,South,Bengaluru,Dr. Ramesh,9963482382 / 8499888135,tpo.nitb.sheet@nitb.edu',
    '2,Chalapathi Univerisity,University,South,Guntur,Jayachandra Medara,9492425010,jayachandra.sheet@cuniv.edu.in',
    '3,Audisankara Deemed to be University,University,South,Nellore,Mrs. Archana,9014500811,placement @ audisankara .ac.in',
    '4,Chalapathi Univerisity,University,South,Guntur,Duplicate Entry,9492425010,jayachandra.sheet@cuniv.edu.in'
  ].join('\n');

  const bulkRes = await apiFetch('/api/admin/mails/bulk', {
    method: 'POST',
    cookie: superCookie,
    body: {
      fileBase64: Buffer.from(csvSheet, 'utf8').toString('base64'),
      fileName: 'tpo-colleges.csv',
      defaultRole: 'TPO'
    }
  });
  assert.equal(bulkRes.status, 201);
  assert.equal(bulkRes.data.data.addedCount, 3);
  assert.equal(bulkRes.data.data.skippedCount, 1);
  assert.equal(bulkRes.data.data.invalidCount, 0);
  assert.equal(bulkRes.data.data.customCollegesAddedCount, 2);

  const searchFirst = await apiFetch('/api/admin/mails?search=tpo.nitb.sheet@nitb.edu', {
    cookie: superCookie
  });
  assert.equal(searchFirst.status, 200);
  assert.equal(searchFirst.data.data.items.length, 1);
  assert.equal(searchFirst.data.data.items[0].fullName, 'Dr. Ramesh');
  assert.equal(searchFirst.data.data.items[0].phone, '9963482382');
  assert.equal(searchFirst.data.data.items[0].collegeId, 'COL-001');
  assert.equal(searchFirst.data.data.items[0].role, 'TPO');

  const searchCleaned = await apiFetch('/api/admin/mails?search=placement@audisankara.ac.in', {
    cookie: superCookie
  });
  assert.equal(searchCleaned.status, 200);
  assert.equal(searchCleaned.data.data.items.length, 1);
  assert.equal(searchCleaned.data.data.items[0].role, 'TPO');

  // Regular Admin also has full access to this TPO bulk sheet import
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');
  const adminSheet = [
    'Sl.No,Name of the College,District,Name of the TPO,Contact # of the TPO,Email ID',
    '1,Admin Sheet Institute,Kurnool,Dr. Kumar,9876512345,tpo.adminsheet@inst.edu'
  ].join('\n');
  const adminBulkRes = await apiFetch('/api/admin/mails/bulk', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      fileBase64: Buffer.from(adminSheet, 'utf8').toString('base64'),
      fileName: 'admin-tpo.csv',
      defaultRole: 'TPO'
    }
  });
  assert.equal(adminBulkRes.status, 201);
  assert.equal(adminBulkRes.data.data.addedCount, 1);

  // Precision tokenized search across Admin Mails ("dr kumar" matches "Dr. Kumar", multi-token cross-field matches)
  const searchAdminMail = await apiFetch(
    '/api/admin/mails?search=' + encodeURIComponent('dr kumar adminsheet'),
    { cookie: adminCookie }
  );
  assert.equal(searchAdminMail.status, 200);
  assert.equal(searchAdminMail.data.data.items.length, 1);
  assert.equal(searchAdminMail.data.data.items[0].email, 'tpo.adminsheet@inst.edu');
});

test('Tokenized precision search utility and leaderboard prefix ranking', async () => {
  const { scoreSearchMatch } = require('../utils/searchUtils');

  const vitScore = scoreSearchMatch('vi', ['Vellore Institute', 'VITV', 'VITV'], ['Vellore']);
  const cityOnlyScore = scoreSearchMatch('vi', ['ABC College', 'ABC', 'ABC'], ['Vijayawada']);
  assert.ok(vitScore > cityOnlyScore, 'Primary prefix match should outrank secondary substring match');

  assert.ok(
    scoreSearchMatch('st ann chirala', ["St.Ann's College of Engineering", 'SACET'], ['Chirala']) > 0,
    'Should normalize apostrophes and punctuation across multi-token queries'
  );
  assert.equal(
    scoreSearchMatch('vit guntur', ['VIT-AP University', 'VITAP'], ['Guntur']) > 0,
    true
  );
  assert.equal(
    scoreSearchMatch('vit kurnool', ['VIT-AP University', 'VITAP'], ['Guntur']),
    0,
    'Missing token should reject record'
  );

  // Live API leaderboard cross-field token search (name + state/city)
  const { cookie } = await loginAs('coordinator@test.local');
  const lbRes = await apiFetch('/api/leaderboard?search=' + encodeURIComponent('vitv vellore'), {
    cookie
  });
  assert.equal(lbRes.status, 200);
  assert.ok(lbRes.data.data.items.length >= 1);
  assert.equal(lbRes.data.data.items[0].code, 'VITV');
});

test('CLUSTER2_COLLEGES_ONLY fetches strictly from cluster2.colleges without custom/fallback or code collisions', async () => {
  const mongoDataStore = require('../services/mongoDataStore');
  const prevFlag = process.env.CLUSTER2_COLLEGES_ONLY;
  const originalGetDb = db.getDb;

  const fakeClusters = {
    dashboard: {
      custom_colleges: [{ id: 'CUSTOM-1', name: 'Custom Excel College', code: 'CUSTOM' }],
      users: [{ id: 'USR-FB', email: 'fb@other.edu', collegeId: 'Fallback Synth College', role: 'TPO', isActive: true }]
    },
    cluster1: {
      colleges: [{ _id: 'C1-1', name: 'Cluster 1 College', code: 'C1' }]
    },
    cluster2: {
      colleges: [
        { _id: 'C2-1', name: 'PRR Institute', code: '43' },
        { _id: 'C2-2', name: 'Vishwa Bharathi Pharmacy', code: '43' }
      ],
      registrations: [{ registrationId: 'REG-FB', collegeName: 'Other Unlisted College', status: 'Pending' }]
    },
    cluster3: {
      colleges: [{ _id: 'C3-1', name: 'Cluster 3 College', code: 'C3' }]
    }
  };

  process.env.CLUSTER2_COLLEGES_ONLY = 'true';
  db.getDb = async (key) => ({
    collection: (name) => makeFakeCollection((fakeClusters[key] && fakeClusters[key][name]) || [])
  });

  try {
    await mongoDataStore.refresh();
    const colleges = await mongoDataStore.getColleges();
    assert.equal(colleges.length, 2);
    assert.deepEqual(
      colleges.map((c) => c.id).sort(),
      ['C2-1', 'C2-2']
    );
  } finally {
    process.env.CLUSTER2_COLLEGES_ONLY = prevFlag;
    db.getDb = originalGetDb;
    await mongoDataStore.refresh();
  }
});

test('CURATED_COLLEGES_ONLY restricts Admin to 58 curated colleges while Super Admin sees overall read-only colleges list', async () => {
  const mongoDataStore = require('../services/mongoDataStore');
  const prevCurated = process.env.CURATED_COLLEGES_ONLY;
  const prevCluster2 = process.env.CLUSTER2_COLLEGES_ONLY;
  const originalGetDb = db.getDb;

  const fakeClusters = {
    dashboard: {},
    cluster1: {
      colleges: [{ _id: 'C1-EXTRA', name: 'EXTRA CLUSTER1 COLLEGE', code: 'EXC1' }],
      users: [{ _id: 'U1-EXTRA', email: 'extra@c1.edu.in', role: 'tpo', college: 'EXTRA CLUSTER1 COLLEGE' }],
      registrations: [
        {
          _id: 'C1-R1',
          collegeName: 'LENDI INSTITUTE OF ENGINEERING AAND TECHNOLOGY',
          status: 'approved',
          payment_status: 'approved',
          registrationCompleted: true
        },
        {
          _id: 'C1-R2',
          collegeName: 'MITS DEEMED TO UNIVERSITY',
          payment: { status: 'pending' },
          registrationCompleted: false
        },
        {
          _id: 'C1-R3-EXTRA',
          collegeName: 'EXTRA CLUSTER1 COLLEGE',
          payment: { status: 'success' },
          registrationCompleted: true
        }
      ]
    },
    cluster2: {
      colleges: [
        { _id: 'C2-LENDI', name: 'LENDI INSTITUTE OF ENGINEERING AAND TECHNOLOGY', code: 'LIET' },
        { _id: 'C2-OTHER-1', name: 'PRR INSTITUTE OF MANAGEMENT SCIENCES', code: '43' },
        { _id: 'C2-OTHER-2', name: 'VISHWA BHARATHI COLLEGE OF PHARMACEUTICAL SCIENCES', code: '43' }
      ],
      registrations: [
        {
          _id: 'R1',
          collegeName: 'LENDI INSTITUTE OF ENGINEERING AAND TECHNOLOGY',
          payment_status: 'pending',
          registrationCompleted: false,
          status: 'Pending Verification'
        },
        {
          _id: 'R2',
          collegeName: 'MITS DEEMED TO UNIVERSITY',
          payment_status: 'success',
          registrationCompleted: true,
          status: 'Confirmed'
        },
        {
          _id: 'R3',
          collegeName: 'PRR INSTITUTE OF MANAGEMENT SCIENCES',
          payment_status: 'pending',
          registrationCompleted: false,
          status: 'Pending Verification'
        }
      ]
    },
    cluster3: {
      colleges: [{ _id: 'C3-EXTRA', name: 'Tirumala Engineering College', code: 'TEC' }],
      registrations: [
        {
          _id: 'C3-R1-APPROVED',
          college: 'NBKR Institute of Science & Technology (NBKRIST)',
          status: 'approved',
          payment_status: 'approved',
          payment: { status: 'success' },
          registrationCompleted: true
        },
        {
          _id: 'C3-R2-PENDING',
          college: 'NBKR Institute of Science & Technology (NBKRIST)',
          payment: { status: 'pending' },
          registrationCompleted: false
        },
        {
          _id: 'C3-R3-EXTRA-APPROVED',
          college: 'Tirumala Engineering College',
          status: 'approved',
          payment: { status: 'success' },
          registrationCompleted: true
        }
      ]
    }
  };

  process.env.CURATED_COLLEGES_ONLY = 'true';
  process.env.CLUSTER2_COLLEGES_ONLY = 'true';
  db.getDb = async (key) => ({
    collection: (name) => makeFakeCollection((fakeClusters[key] && fakeClusters[key][name]) || [])
  });

  try {
    await mongoDataStore.refresh();

    // Admin sees ONLY the 58 curated colleges & curated-college registrations (6 total across clusters)
    // Super Admin sees overall colleges from read-only cluster2.colleges & all registrations across clusters (9 total)
    const adminCols = await mongoDataStore.getColleges({ role: 'Admin' });
    const adminRegs = await mongoDataStore.getRegistrations({ role: 'Admin' });
    const superCols = await mongoDataStore.getColleges({ role: 'Super Admin' });
    const superRegs = await mongoDataStore.getRegistrations({ role: 'Super Admin' });

    assert.equal(adminCols.length, 58);
    assert.ok(!adminCols.some((c) => c.id === 'C2-OTHER-1'));
    assert.equal(adminRegs.length, 6, 'Admin should see only curated-college registrations');
    assert.equal(superCols.length, 3, 'Super Admin should see all overall colleges from cluster2.colleges');
    assert.ok(superCols.some((c) => c.id === 'C2-OTHER-1'));
    assert.ok(superCols.some((c) => c.id === 'C2-OTHER-2'));
    assert.equal(superRegs.length, 9, 'Super Admin should see all overall registrations across read-only clusters');
    assert.ok(adminCols.some((c) => c.id === 'C2-LENDI' && c.name === 'Lendi Institute of engineering and technology'));

    // cluster1 approved & cluster3 approved count in Completed; pending counts in Pending
    const rankingServiceRef = require('../services/rankingService');
    const analyticsServiceRef = require('../services/analyticsService');
    const collegeServiceRef = require('../services/collegeService');
    const adminSummary = await analyticsServiceRef.getAdminDashboardSummary({ role: 'Admin' });
    assert.equal(adminSummary.overview.totalParticipatingColleges, 58);
    assert.equal(adminSummary.overview.totalRegistrations, 6);
    assert.equal(
      adminSummary.overview.completedCount,
      3,
      'C1-R1 approved, R2 confirmed, and C3-R1-APPROVED must all count in Completed'
    );
    assert.equal(
      adminSummary.overview.pendingCount,
      3,
      'C1-R2, R1, and C3-R2-PENDING must count in Pending'
    );

    const superSummary = await analyticsServiceRef.getAdminDashboardSummary({ role: 'Super Admin' });
    assert.equal(superSummary.overview.totalParticipatingColleges, 3);
    assert.equal(superSummary.overview.totalRegistrations, 9);
    assert.equal(superSummary.overview.completedCount, 5);
    assert.equal(superSummary.overview.pendingCount, 4);

    await assert.rejects(
      () => collegeServiceRef.getCollegeById({ user: { role: 'Admin' }, collegeId: 'C2-OTHER-1' }),
      (err) => err?.code === 'COLLEGE_NOT_FOUND'
    );
    const superOtherProfile = await collegeServiceRef.getCollegeById({
      user: { role: 'Super Admin' },
      collegeId: 'C2-OTHER-1'
    });
    assert.equal(superOtherProfile.college.id, 'C2-OTHER-1');

    // Non-AP curated locations (Keesara, Khammam) have their own Location buckets instead of falling into Unknown 2
    const adminLb = await rankingServiceRef.getLeaderboard({ scopeOrUser: { role: 'Admin' } });
    assert.equal(adminLb.districtCounts.Unknown, 0);
    assert.equal(adminLb.districtCounts.Keesara, 1);
    assert.equal(adminLb.districtCounts.Khammam, 1);
    const keesaraLb = await rankingServiceRef.getLeaderboard({
      district: 'Keesara',
      scopeOrUser: { role: 'Admin' }
    });
    assert.equal(keesaraLb.pagination.totalItems, 1);

    // Student-typed typos + trailing "(Autonomous)" / district match starting curated college name, without matching Degree/Arts colleges
    const { normalizeRegistrationDoc } = require('../config/mongoSchemaMap');
    const vemuReg = normalizeRegistrationDoc(
      { _id: 'V1', college: 'vemu institute of technology (antoumus(chittor dirstics', payment_status: 'pending' },
      adminCols
    );
    const pscmrReg = normalizeRegistrationDoc(
      { _id: 'P1', college: 'Potti Sreeramulu Chalavadhi Mallikarjuna Rao College of Engineering and Technology', payment_status: 'success', registrationCompleted: true },
      adminCols
    );
    const kuppamDegReg = normalizeRegistrationDoc(
      { _id: 'K1', college: 'Kuppam Degree College', payment_status: 'pending' },
      adminCols
    );
    assert.ok(adminCols.some((c) => c.id === vemuReg.collegeId && /vemu/i.test(c.name)), 'VEMU typo + district variant should resolve to VEMU');
    assert.ok(adminCols.some((c) => c.id === pscmrReg.collegeId && /pscmr/i.test(c.name)), 'PSCMR full name should resolve to PSCMR');
    assert.ok(!adminCols.some((c) => c.id === kuppamDegReg.collegeId), 'Non-curated Kuppam Degree College must NOT resolve into curated colleges');

    // Exact Teams, Team Members (leader not counted separately), and Individual counts on Rank Table
    const teamWithLeaderAndMembers = normalizeRegistrationDoc(
      {
        _id: 'T-MEM-1',
        college: 'MITS DEEMED TO UNIVERSITY',
        participationMode: 'team',
        team_name: 'TeamA',
        leader: { name: 'Leader One', email: 'l1@mits.ac.in' },
        team_members: [
          { name: 'Member Two', email: 'm2@mits.ac.in' },
          { name: 'Member Three', email: 'm3@mits.ac.in' },
          { name: 'Member Four', email: 'm4@mits.ac.in' }
        ]
      },
      adminCols
    );
    const teamExplicitTotal = normalizeRegistrationDoc(
      {
        _id: 'T-MEM-2',
        college: 'MITS DEEMED TO UNIVERSITY',
        participationMode: 'team',
        team_name: 'TeamB',
        total_members: 3,
        leader: { name: 'Leader B', email: 'lb@mits.ac.in' },
        team_members: [
          { name: 'Member B2', email: 'mb2@mits.ac.in' },
          { name: 'Member B3', email: 'mb3@mits.ac.in' }
        ]
      },
      adminCols
    );
    assert.equal(teamWithLeaderAndMembers.participationType, 'Team');
    assert.equal(teamWithLeaderAndMembers.teamMemberCount, 4);
    assert.equal(teamExplicitTotal.participationType, 'Team');
    assert.equal(teamExplicitTotal.teamMemberCount, 3);
    assert.equal(vemuReg.participationType, 'Individual');
    assert.equal(vemuReg.teamMemberCount, 1);

    // Completed student count includes team members; Teams + Individual student counts tally to Total Registrations
    const dupLb = await rankingServiceRef.getLeaderboard({ scopeOrUser: { role: 'Admin' } });
    const lendiRow = dupLb.items.find((r) => /lendi/i.test(r.collegeName));
    assert.ok(lendiRow);
    assert.equal(
      lendiRow.overallTeamStudentsCount + lendiRow.overallIndividualCount,
      lendiRow.submittedRegistrations
    );
    assert.equal(
      lendiRow.completedCount + lendiRow.pendingTotal,
      lendiRow.submittedRegistrations
    );
    assert.equal(lendiRow.exactStudentsCount, lendiRow.submittedRegistrations);

    // College profile API returns tallySummary + full team/leader/member & individual details
    const lendiProfile = await collegeServiceRef.getCollegeById({
      user: { role: 'Admin' },
      collegeId: lendiRow.collegeId
    });
    assert.ok(lendiProfile.tallySummary);
    assert.equal(
      lendiProfile.tallySummary.completedRegistrations + lendiProfile.tallySummary.pendingRegistrations,
      lendiProfile.tallySummary.totalRegistrations
    );
    assert.equal(
      lendiProfile.tallySummary.totalTeamStudents + lendiProfile.tallySummary.totalIndividuals,
      lendiProfile.tallySummary.totalRegistrations
    );
    assert.ok(Array.isArray(lendiProfile.teams));
    assert.ok(Array.isArray(lendiProfile.individuals));
  } finally {
    process.env.CURATED_COLLEGES_ONLY = prevCurated;
    process.env.CLUSTER2_COLLEGES_ONLY = prevCluster2;
    db.getDb = originalGetDb;
    await mongoDataStore.refresh();
  }
});

test('Invited TPO for any college (curated or overall 317 cluster2) completes invite activation and views dashboard', async () => {
  const { generateTotpCode } = require('../utils/totpUtils');
  const mongoDataStore = require('../services/mongoDataStore');
  const prevCurated = process.env.CURATED_COLLEGES_ONLY;
  const prevCluster2 = process.env.CLUSTER2_COLLEGES_ONLY;
  const originalGetDb = db.getDb;
  const prevSuper = [...config.superAdminEmails];

  const scopedStore = {
    dashboard: {
      users: [
        {
          id: 'USR-SA-INV',
          fullName: 'Chief Super Admin',
          email: 'sa.inv@test.local',
          role: 'Super Admin',
          collegeId: null,
          isActive: true
        }
      ],
      otp_tokens: [],
      user_sessions: [],
      pending_registrations: [],
      login_logs: [],
      custom_colleges: []
    },
    cluster1: { registrations: [] },
    cluster2: {
      colleges: [
        { _id: 'C2-NRI-KN', name: 'NRI INSTITUTE OF TECHNOLOGY', code: 'KN', district: 'NTR', state: 'Andhra Pradesh' }
      ],
      registrations: [
        { _id: 'R-NRI-1', collegeName: 'NRI INSTITUTE OF TECHNOLOGY', payment_status: 'success', registrationCompleted: true, status: 'Confirmed' }
      ],
      students: [],
      users: [],
      admins: [],
      individual_registrations: [],
      nodal_registrations: []
    },
    cluster3: { colleges: [], registrations: [], students: [], users: [], admins: [], individual_registrations: [], nodal_registrations: [] }
  };

  process.env.CURATED_COLLEGES_ONLY = 'true';
  process.env.CLUSTER2_COLLEGES_ONLY = 'true';
  config.superAdminEmails = ['sa.inv@test.local'];
  db.getDb = async (key) => ({
    collection: (name) => {
      if (!scopedStore[key]) scopedStore[key] = {};
      if (!scopedStore[key][name]) scopedStore[key][name] = [];
      return makeFakeCollection(scopedStore[key][name]);
    }
  });

  try {
    await mongoDataStore.refresh();
    const { cookie: superCookie } = await loginAs('sa.inv@test.local');

    // Super Admin adds TPO for non-curated college KN · NRI INSTITUTE OF TECHNOLOGY and sends invitation
    const addTpoRes = await apiFetch('/api/admin/mails', {
      method: 'POST',
      cookie: superCookie,
      body: {
        email: 'navyabalam@gmail.com',
        fullName: 'B Navya Deepika',
        phone: '06281143334',
        role: 'TPO',
        collegeId: 'C2-NRI-KN'
      }
    });
    assert.equal(addTpoRes.status, 201);

    const inviteRes = await apiFetch('/api/admin/mails/send-invitation', {
      method: 'POST',
      cookie: superCookie,
      body: { emails: ['navyabalam@gmail.com'] }
    });
    assert.equal(inviteRes.status, 200);
    assert.equal(inviteRes.data.data.sentCount, 1);

    const inviteRecord = [...capturedInvitations]
      .reverse()
      .find((entry) => entry.to === 'navyabalam@gmail.com');
    assert.ok(inviteRecord?.inviteToken);

    const detailsRes = await apiFetch(
      `/api/auth/invite?token=${encodeURIComponent(inviteRecord.inviteToken)}`
    );
    assert.equal(detailsRes.status, 200);
    assert.equal(detailsRes.data.data.isCollegeScoped, true);
    assert.equal(detailsRes.data.data.collegeId, 'C2-NRI-KN');
    assert.equal(detailsRes.data.data.collegeCode, 'KN');

    const sendOtpRes = await apiFetch('/api/auth/register/send-otp', {
      method: 'POST',
      body: {
        email: 'navyabalam@gmail.com',
        fullName: 'B Navya Deepika',
        phone: '06281143334',
        collegeId: 'C2-NRI-KN',
        inviteToken: inviteRecord.inviteToken
      }
    });
    assert.equal(sendOtpRes.status, 200);

    const otpCode = capturedSmtpOtps.get('navyabalam@gmail.com');
    const verifyOtpRes = await apiFetch('/api/auth/register/verify-otp', {
      method: 'POST',
      body: { email: 'navyabalam@gmail.com', otp: otpCode }
    });
    assert.equal(verifyOtpRes.status, 200);
    assert.equal(verifyOtpRes.data.data.college.id, 'C2-NRI-KN');

    const verify2faRes = await apiFetch('/api/auth/register/verify-2fa', {
      method: 'POST',
      body: {
        email: 'navyabalam@gmail.com',
        code: generateTotpCode(verifyOtpRes.data.data.manualKey)
      }
    });
    assert.equal(verify2faRes.status, 200);
    assert.equal(verify2faRes.data.data.user.role, 'TPO');
    assert.equal(verify2faRes.data.data.user.collegeId, 'C2-NRI-KN');

    const tpoCookie = extractCookie(verify2faRes);
    const dashRes = await apiFetch('/api/dashboard/summary', { cookie: tpoCookie });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.data.data.collegePosition.collegeId, 'C2-NRI-KN');
    assert.equal(dashRes.data.data.collegePosition.completedCount, 1);
  } finally {
    process.env.CURATED_COLLEGES_ONLY = prevCurated;
    process.env.CLUSTER2_COLLEGES_ONLY = prevCluster2;
    config.superAdminEmails = prevSuper;
    db.getDb = originalGetDb;
    await mongoDataStore.refresh();
  }
});

test('Admin/Super Admin can add unlisted college via Others, invite TPO, and load public /auth/colleges', async () => {
  const { generateTotpCode } = require('../utils/totpUtils');
  const { cookie: adminCookie } = await loginAs('coordinator@test.local');

  const addCustomRes = await apiFetch('/api/admin/mails', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      email: 'custom.other.tpo@inst.edu',
      fullName: 'Custom Others TPO',
      phone: '9888877777',
      role: 'TPO',
      collegeId: '__OTHER__',
      customCollegeName: 'Rayalaseema Future Tech Institute'
    }
  });
  assert.equal(addCustomRes.status, 201);
  assert.equal(addCustomRes.data.data.item.collegeName, 'Rayalaseema Future Tech Institute');

  const inviteRes = await apiFetch('/api/admin/mails/send-invitation', {
    method: 'POST',
    cookie: adminCookie,
    body: { emails: ['custom.other.tpo@inst.edu'] }
  });
  assert.equal(inviteRes.status, 200);
  assert.equal(inviteRes.data.data.sentCount, 1);

  const inviteEntry = [...capturedInvitations]
    .reverse()
    .find((entry) => entry.to === 'custom.other.tpo@inst.edu');
  assert.ok(inviteEntry?.inviteToken);

  const publicCols = await apiFetch('/api/auth/colleges');
  assert.equal(publicCols.status, 200);
  assert.ok(
    publicCols.data.data.items.some((c) => c.name === 'Rayalaseema Future Tech Institute'),
    'Custom college should be selectable in public registration search'
  );

  const details = await apiFetch(
    `/api/auth/invite?token=${encodeURIComponent(inviteEntry.inviteToken)}`
  );
  assert.equal(details.status, 200);
  assert.equal(details.data.data.collegeName, 'Rayalaseema Future Tech Institute');

  const sendOtp = await apiFetch('/api/auth/register/send-otp', {
    method: 'POST',
    body: {
      email: 'custom.other.tpo@inst.edu',
      fullName: 'Custom Others TPO',
      phone: '9888877777',
      collegeId: details.data.data.collegeId,
      inviteToken: inviteEntry.inviteToken
    }
  });
  assert.equal(sendOtp.status, 200);

  const otp = capturedSmtpOtps.get('custom.other.tpo@inst.edu');
  const vOtp = await apiFetch('/api/auth/register/verify-otp', {
    method: 'POST',
    body: { email: 'custom.other.tpo@inst.edu', otp }
  });
  assert.equal(vOtp.status, 200);

  const v2fa = await apiFetch('/api/auth/register/verify-2fa', {
    method: 'POST',
    body: {
      email: 'custom.other.tpo@inst.edu',
      code: generateTotpCode(vOtp.data.data.manualKey)
    }
  });
  assert.equal(v2fa.status, 200);
  assert.equal(v2fa.data.data.college.name, 'Rayalaseema Future Tech Institute');
});
