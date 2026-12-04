const fs = require('fs');
const path = require('path');
const config = require('../config/env');
const db = require('../config/db');
const {
  readZipEntries,
  parseSharedStrings,
  parseWorksheetRows
} = require('../utils/xlsxUtils');

const DEFAULT_XLSX_PATH = path.resolve(__dirname, '../../pending_students_2026-12-01_12-22-31.xlsx');

function cleanNa(val, fallback = '') {
  const s = String(val ?? '').trim();
  if (!s || s.toUpperCase() === 'N/A') return fallback;
  return s;
}

function parseRegistrationIso(dateStr) {
  const clean = cleanNa(dateStr, '');
  const m = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) {
    return new Date(`${m[3]}-${m[2]}-${m[1]}T09:00:00+05:30`);
  }
  const d = new Date(clean);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function makeCollegeCode(name, usedCodes) {
  const stopWords = new Set(['OF', 'AND', 'THE', 'FOR', 'IN', 'AT', 'A']);
  const words = String(name || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim().toUpperCase())
    .filter((w) => w && !stopWords.has(w));

  let base = words
    .slice(0, 5)
    .map((w) => w[0])
    .join('');
  if (base.length < 3 && words[0]) {
    base = words[0].slice(0, 4);
  }
  base = (base || 'COL').slice(0, 6);

  let candidate = base;
  let counter = 2;
  while (usedCodes.has(candidate)) {
    candidate = `${base.slice(0, 4)}${counter}`;
    counter += 1;
  }
  usedCodes.add(candidate);
  return candidate;
}

function buildPendingMemberDoc(row, studentId, collegeName) {
  return {
    studentId,
    role: row.B || 'Member',
    participantId: cleanNa(row.C, ''),
    rollNumber: cleanNa(row.D, ''),
    currentYear: cleanNa(row.E, ''),
    fullName: cleanNa(row.F, 'Participant'),
    email: cleanNa(row.G, '').toLowerCase(),
    mobile: cleanNa(row.H, ''),
    collegeName,
    branch: cleanNa(row.J, 'General'),
    city: cleanNa(row.K, '—')
  };
}

function buildOrderId(prefix, row, index) {
  const utr = cleanNa(row.S, '');
  if (utr) return utr;
  const sno = String(row.A || index).padStart(4, '0');
  return `${prefix}_${sno}`;
}

function transformRowsToCollections(dataRows) {
  const collegeByName = new Map();
  const usedCodes = new Set();

  function ensureCollege(rawName, rawCity) {
    const name = cleanNa(rawName, 'Unknown College');
    const key = name.toLowerCase();
    if (!collegeByName.has(key)) {
      const idx = collegeByName.size + 1;
      collegeByName.set(key, {
        id: `COL-${String(idx).padStart(3, '0')}`,
        code: makeCollegeCode(name, usedCodes),
        name,
        shortName: name,
        city: cleanNa(rawCity, '—'),
        state: 'Andhra Pradesh',
        type: 'Participating Institution'
      });
    }
    return collegeByName.get(key);
  }

  const users = [];
  const teamRegistrations = [];
  const individualRegistrations = [];
  const teams = [];

  // Pre-group sequential Team Leader -> Team Member 1..N rows and Individual rows
  const groupedTeams = [];
  let activeTeam = null;

  dataRows.forEach((row, idx) => {
    const serial = Number(row.A) || idx + 1;
    const studentId = `SPX-STU-${String(serial).padStart(4, '0')}`;
    const col = ensureCollege(row.I, row.K);
    const role = row.B || 'Individual';
    const memberObj = buildPendingMemberDoc(row, studentId, col.name);

    users.push({
      id: studentId,
      fullName: memberObj.fullName,
      email: memberObj.email,
      mobile: memberObj.mobile,
      collegeId: col.id,
      collegeCode: col.code,
      collegeName: col.name,
      branch: memberObj.branch,
      rollNumber: memberObj.rollNumber,
      currentYear: memberObj.currentYear,
      city: memberObj.city,
      role,
      participationMode: String(row.L || '').toLowerCase() === 'team' ? 'team' : 'individual',
      payment_status: String(row.Q || 'pending').toLowerCase(),
      exam_status: cleanNa(row.U, 'Not Submitted')
    });

    if (role === 'Team Leader') {
      activeTeam = { row, col, studentId, memberObj, members: [] };
      groupedTeams.push(activeTeam);
    } else if (role.startsWith('Team Member') && activeTeam) {
      activeTeam.members.push({ ...memberObj, collegeId: col.id, collegeCode: col.code });
    } else {
      activeTeam = null;
      const orderId = buildOrderId('SPX_IND_PENDING', row, serial);
      const createdAt = parseRegistrationIso(row.T);
      const paymentStatus = String(row.Q || 'pending').toLowerCase();
      const amount = Number(row.R) || 0;

      individualRegistrations.push({
        order_id: orderId,
        email: memberObj.email,
        Reviewedby: null,
        createdAt,
        feedback: '',
        fullName: memberObj.fullName,
        github_link: cleanNa(row.V, ''),
        is_reviewed: false,
        is_selected: false,
        mobile: memberObj.mobile,
        participationMode: 'individual',
        password: '',
        payment: {
          amount,
          currency: 'INR',
          status: paymentStatus,
          utr: cleanNa(row.S, '')
        },
        project_selected: cleanNa(row.O, 'General Track'),
        registeredAt: null,
        registrationCompleted: false,
        task_selected: cleanNa(row.P, 'Not Assigned'),
        updatedAt: createdAt,
        user_feedback: null,
        leader: {
          ...memberObj,
          collegeId: col.id,
          collegeCode: col.code,
          teamName: 'Individual'
        },
        payment_status: paymentStatus,
        registrationDate: cleanNa(row.T, ''),
        team_members: [],
        total_members: 1,
        exam_status: cleanNa(row.U, 'Not Submitted'),
        mail_sent: String(row.W || '').toLowerCase() === 'yes',
        mail_sent_at: cleanNa(row.X, null)
      });
    }
  });

  groupedTeams.forEach((entry, idx) => {
    const { row, col, memberObj, members } = entry;
    const serial = Number(row.A) || idx + 1;
    const orderId = buildOrderId('SPX_TEAM_PENDING', row, serial);
    const createdAt = parseRegistrationIso(row.T);
    const paymentStatus = String(row.Q || 'pending').toLowerCase();
    const amount = Number(row.R) || 0;
    const explicitTeamName = cleanNa(row.M, '');
    const teamName = explicitTeamName || `${memberObj.fullName} Team`;
    const totalMembers = 1 + members.length;

    const regDoc = {
      order_id: orderId,
      email: memberObj.email,
      Reviewedby: null,
      createdAt,
      feedback: '',
      fullName: memberObj.fullName,
      github_link: cleanNa(row.V, ''),
      is_reviewed: false,
      is_selected: false,
      mobile: memberObj.mobile,
      participationMode: 'team',
      password: '',
      payment: {
        amount,
        currency: 'INR',
        status: paymentStatus,
        utr: cleanNa(row.S, '')
      },
      project_selected: cleanNa(row.O, 'General Track'),
      registeredAt: null,
      registrationCompleted: false,
      task_selected: cleanNa(row.P, 'Not Assigned'),
      updatedAt: createdAt,
      user_feedback: null,
      leader: {
        ...memberObj,
        collegeId: col.id,
        collegeCode: col.code,
        teamName
      },
      payment_status: paymentStatus,
      registrationDate: cleanNa(row.T, ''),
      team_members: members,
      total_members: totalMembers,
      exam_status: cleanNa(row.U, 'Not Submitted'),
      mail_sent: String(row.W || '').toLowerCase() === 'yes',
      mail_sent_at: cleanNa(row.X, null)
    };

    teamRegistrations.push(regDoc);
    teams.push({
      order_id: orderId,
      teamName,
      leaderEmail: memberObj.email,
      leaderName: memberObj.fullName,
      collegeId: col.id,
      collegeCode: col.code,
      collegeName: col.name,
      project_selected: regDoc.project_selected,
      payment_status: paymentStatus,
      registrationCompleted: false,
      total_members: totalMembers,
      createdAt
    });
  });

  return {
    colleges: Array.from(collegeByName.values()),
    users,
    registrations: teamRegistrations,
    individual_registrations: individualRegistrations,
    teams
  };
}

async function importPendingStudents(xlsxPath = DEFAULT_XLSX_PATH) {
  if (config.mongo.externalReadOnly !== false) {
    const err = new Error(
      'Import blocked: external data clusters are in strict read-only mode (EXTERNAL_CLUSTERS_READ_ONLY=true).'
    );
    err.code = 'READ_ONLY_VIOLATION';
    throw err;
  }
  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`Excel file not found: ${xlsxPath}`);
  }
  const zipEntries = readZipEntries(fs.readFileSync(xlsxPath));
  const sharedStrings = parseSharedStrings(zipEntries.get('xl/sharedStrings.xml'));
  const sheetXml = zipEntries.get('xl/worksheets/sheet1.xml');
  if (!sheetXml) {
    throw new Error('Could not read xl/worksheets/sheet1.xml from XLSX file.');
  }

  const allRows = parseWorksheetRows(sheetXml, sharedStrings);
  const dataRows = allRows.slice(1).filter((r) => r.A || r.F || r.G);
  const payload = transformRowsToCollections(dataRows);

  const prevMode = config.dataSource;
  config.dataSource = 'mongodb';
  try {
    await db.connectAllClusters();
    const dashboardDb = await db.getDb('dashboard');
    if (!dashboardDb) {
      throw new Error('MongoDB connection unavailable.');
    }

    const dbName = config.mongo.clusters[0]?.dbName || 'spheronix_db';
    const targetDb = dashboardDb.client.db(dbName);

    const bulkUpsert = async (collectionName, docs, keyField) => {
      if (!docs.length) return 0;
      const col = targetDb.collection(collectionName);
      const ops = docs.map((doc) => ({
        updateOne: {
          filter: { [keyField]: doc[keyField] },
          update: { $set: doc },
          upsert: true
        }
      }));
      await col.bulkWrite(ops, { ordered: false });
      return docs.length;
    };

    const [colN, usrN, regN, indN, teamN] = await Promise.all([
      bulkUpsert(config.mongo.collegesCollection, payload.colleges, 'id'),
      bulkUpsert(config.mongo.usersCollection, payload.users, 'id'),
      bulkUpsert(config.mongo.registrationsCollection, payload.registrations, 'order_id'),
      bulkUpsert(
        config.mongo.individualRegistrationsCollection,
        payload.individual_registrations,
        'order_id'
      ),
      bulkUpsert(config.mongo.teamsCollection, payload.teams, 'order_id')
    ]);

    console.log(
      `[Import] Imported into ${dbName} -> colleges: ${colN}, users: ${usrN}, registrations (teams): ${regN}, individual_registrations: ${indN}, teams: ${teamN}`
    );
    return payload;
  } finally {
    config.dataSource = prevMode;
    await db.closeAllClusters();
  }
}

if (require.main === module) {
  const customPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_XLSX_PATH;
  importPendingStudents(customPath).catch((err) => {
    console.error('[Import] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  readZipEntries,
  parseWorksheetRows,
  transformRowsToCollections,
  importPendingStudents
};
