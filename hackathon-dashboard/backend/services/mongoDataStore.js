const config = require('../config/env');
const db = require('../config/db');
const { ROLES } = require('../config/constants');
const { getCuratedColleges } = require('../config/curatedColleges');
const {
  normalizeCollegeNameKey,
  normalizeCollegeDoc,
  normalizeUserDoc,
  normalizeRegistrationDoc,
  normalizeStudentDoc,
  normalizeRole
} = require('../config/mongoSchemaMap');

const CACHE_TTL_MS = 300000;
const EXTERNAL_CLUSTER_KEYS = ['cluster1', 'cluster2', 'cluster3'];

let cache = {
  expiresAt: 0,
  snapshot: null,
  inFlight: null,
  inFlightForced: false
};

function designationForRole(role) {
  switch (role) {
    case ROLES.SUPER_ADMIN:
      return 'Super Administrator';
    case ROLES.ADMIN:
      return 'System Administrator';
    case ROLES.TPO:
    default:
      return 'TPO';
  }
}

function buildDeletedCollegeMatcher(rawDeletedColleges = []) {
  const ids = new Set();
  const keys = new Set();
  for (const doc of rawDeletedColleges) {
    if (!doc) continue;
    const refs = [
      doc.collegeId,
      doc.id,
      doc.code,
      doc.name,
      ...(Array.isArray(doc.aliasIds) ? doc.aliasIds : [])
    ];
    for (const ref of refs) {
      const clean = String(ref || '').trim().toLowerCase();
      if (clean) ids.add(clean);
    }
    if (doc.name) {
      const nk = normalizeCollegeNameKey(doc.name);
      if (nk) keys.add(nk);
    }
  }
  return { ids, keys };
}

function isCollegeDeleted(collegeOrRef, deletedMatcher) {
  if (!deletedMatcher || (deletedMatcher.ids.size === 0 && deletedMatcher.keys.size === 0)) {
    return false;
  }
  if (!collegeOrRef) return false;
  const refs = [
    collegeOrRef.id,
    collegeOrRef.collegeId,
    collegeOrRef.code,
    collegeOrRef.name,
    collegeOrRef.shortName,
    ...(Array.isArray(collegeOrRef.aliasIds) ? collegeOrRef.aliasIds : [])
  ];
  for (const ref of refs) {
    const clean = String(ref || '').trim().toLowerCase();
    if (clean && deletedMatcher.ids.has(clean)) return true;
  }
  const nk = normalizeCollegeNameKey(collegeOrRef.name || collegeOrRef.collegeName || '');
  if (nk && deletedMatcher.keys.has(nk)) return true;
  const sk = normalizeCollegeNameKey(collegeOrRef.shortName || '');
  if (sk && deletedMatcher.keys.has(sk)) return true;
  return false;
}

function buildCluster2CollegesOnly(rawCluster2Colleges) {
  const colleges = [];
  const seenIds = new Set();

  for (const { doc } of rawCluster2Colleges) {
    const norm = normalizeCollegeDoc(doc);
    if (!norm || !norm.id) continue;
    const idKey = norm.id.toLowerCase();
    if (seenIds.has(idKey)) continue;
    seenIds.add(idKey);
    norm.aliasIds = [norm.id];
    colleges.push(norm);
  }

  return colleges;
}

function mergeCollegesAcrossClusters(rawCollegeEntries) {
  const merged = [];
  const byKey = new Map();

  for (const { doc } of rawCollegeEntries) {
    const norm = normalizeCollegeDoc(doc);
    if (!norm || !norm.id) continue;

    const keys = [
      norm.id.toLowerCase(),
      norm.code ? `code:${norm.code.toLowerCase()}` : '',
      norm.name ? `name:${norm.name.toLowerCase()}` : ''
    ].filter(Boolean);

    let existing = null;
    for (const k of keys) {
      if (byKey.has(k)) {
        existing = byKey.get(k);
        break;
      }
    }

    if (!existing) {
      norm.aliasIds = [norm.id];
      merged.push(norm);
      for (const k of keys) {
        byKey.set(k, norm);
      }
      continue;
    }

    if (!existing.aliasIds.includes(norm.id)) {
      existing.aliasIds.push(norm.id);
    }

    // Merge rawEmails across clusters so every registered email maps to the unified college
    const seenEmails = new Set((existing.rawEmails || []).map((e) => e.email));
    for (const entry of norm.rawEmails || []) {
      if (entry.email && !seenEmails.has(entry.email)) {
        existing.rawEmails.push(entry);
        seenEmails.add(entry.email);
      }
    }
    for (const field of ['principalEmail', 'tpoEmail', 'repEmail', 'coordinatorEmail']) {
      if (!existing[field] && norm[field]) {
        existing[field] = norm[field];
      }
    }
    if (!existing.district && norm.district) {
      existing.district = norm.district;
    }
    for (const k of keys) {
      byKey.set(k, existing);
    }
  }

  return merged;
}

function extractCollegeRef(rawDoc) {
  if (!rawDoc) return null;
  const nestedHolder =
    rawDoc.leader && typeof rawDoc.leader === 'object' ? rawDoc.leader : rawDoc;
  const rawCollegeObj =
    nestedHolder.college &&
    typeof nestedHolder.college === 'object' &&
    !nestedHolder.college._bsontype
      ? nestedHolder.college
      : null;
  const rawRef =
    nestedHolder.collegeId ||
    nestedHolder.college_id ||
    nestedHolder.institutionId ||
    nestedHolder.collegeCode ||
    nestedHolder.collegeName ||
    rawDoc.collegeId ||
    rawDoc.college_id ||
    rawDoc.institutionId ||
    rawDoc.collegeCode ||
    rawDoc.collegeName ||
    (rawCollegeObj
      ? rawCollegeObj.id ||
        rawCollegeObj._id ||
        rawCollegeObj.collegeId ||
        rawCollegeObj.code ||
        rawCollegeObj.name
      : nestedHolder.college || rawDoc.college);
  return { rawRef, rawCollegeObj, holder: nestedHolder };
}

function ensureFallbackColleges(
  colleges,
  rawRegEntries,
  rawExternalUserEntries,
  rawDashboardUserEntries = []
) {
  const knownRefs = new Set();
  const knownKeys = new Set();
  const registerKnown = (c) => {
    knownRefs.add(c.id.toLowerCase());
    if (Array.isArray(c.aliasIds)) {
      c.aliasIds.forEach((aid) => knownRefs.add(aid.toLowerCase()));
    }
    if (c.code) knownRefs.add(c.code.toLowerCase());
    if (c.name) {
      knownRefs.add(c.name.toLowerCase());
      const nk = normalizeCollegeNameKey(c.name);
      if (nk) knownKeys.add(nk);
    }
    if (c.shortName) {
      knownRefs.add(c.shortName.toLowerCase());
      const sk = normalizeCollegeNameKey(c.shortName);
      if (sk) knownKeys.add(sk);
    }
  };
  colleges.forEach(registerKnown);

  const checkAndAdd = (rawDoc) => {
    const extracted = extractCollegeRef(rawDoc);
    if (!extracted || !extracted.rawRef) return;
    const { rawRef, rawCollegeObj, holder } = extracted;
    const refStr = String(rawRef).trim();
    const refKey = normalizeCollegeNameKey(refStr);
    if (
      !refStr ||
      refStr === '[object Object]' ||
      knownRefs.has(refStr.toLowerCase()) ||
      (refKey && knownKeys.has(refKey))
    ) {
      return;
    }

    const synthetic = normalizeCollegeDoc({
      id: refStr,
      name:
        holder.collegeName ||
        rawDoc.collegeName ||
        rawCollegeObj?.name ||
        (typeof holder.college === 'string' ? holder.college : refStr),
      code:
        holder.collegeCode ||
        rawDoc.collegeCode ||
        rawCollegeObj?.code ||
        refStr.slice(0, 8).toUpperCase(),
      city: holder.city || rawDoc.city || rawCollegeObj?.city || '—',
      district: holder.district || rawDoc.district || rawCollegeObj?.district || '',
      state: holder.state || rawDoc.state || rawCollegeObj?.state || '—'
    });
    if (synthetic && synthetic.id) {
      colleges.push(synthetic);
      registerKnown(synthetic);
    }
  };

  for (const { doc } of rawExternalUserEntries) checkAndAdd(doc);
  for (const { doc } of rawDashboardUserEntries) checkAndAdd(doc);
  for (const { doc } of rawRegEntries) checkAndAdd(doc);
  return colleges;
}

function buildCollegeEmailUsers(normalizedColleges) {
  const derived = [];
  for (const college of normalizedColleges) {
    if (!Array.isArray(college.rawEmails)) continue;
    for (const entry of college.rawEmails) {
      if (!entry.email) continue;
      const role = normalizeRole('', entry.field);
      const designation = designationForRole(role);
      derived.push({
        id: `college:${college.id}:${entry.field}`,
        fullName: `${college.shortName || college.name} ${designation}`,
        email: entry.email.toLowerCase(),
        role,
        collegeId: college.id,
        designation,
        isActive: true
      });
    }
  }
  return derived;
}

function mergeUsersByEmail(...userLists) {
  const byEmail = new Map();
  for (const list of userLists) {
    for (const user of list) {
      if (!user || !user.email) continue;
      const emailKey = user.email.toLowerCase();
      if (!byEmail.has(emailKey)) {
        byEmail.set(emailKey, user);
      }
    }
  }
  return Array.from(byEmail.values());
}

function expandRegistrationEntry(clusterKey, doc) {
  if (!doc) return [];
  const hasLeaderOrMembers =
    (doc.leader && typeof doc.leader === 'object') ||
    (Array.isArray(doc.team_members) && doc.team_members.length > 0);

  if (!hasLeaderOrMembers) {
    return [{ clusterKey, doc }];
  }

  const baseId = String(doc.registrationId || doc.regId || doc.id || doc.order_id || doc._id || '');
  const sharedTeamId = String(doc.teamId || doc.team_id || doc.order_id || doc._id || '');
  const sharedTeamName = String(
    doc.teamName || doc.team_name || doc.leader?.teamName || doc.fullName || 'Team'
  ).trim();
  const isInd = String(doc.participationMode || doc.participationType || '').toLowerCase() === 'individual';

  const members = [];
  const leaderObj = doc.leader && typeof doc.leader === 'object' ? doc.leader : {};
  const parentRegId = baseId || sharedTeamId;
  members.push({
    ...doc,
    parentRegistrationId: parentRegId,
    registrationId: baseId ? `${baseId}-L` : undefined,
    studentId: leaderObj.studentId || leaderObj.id || leaderObj.email || doc.email || `${baseId}-L`,
    studentName: leaderObj.fullName || leaderObj.name || doc.fullName || 'Team Leader',
    studentEmail: leaderObj.email || doc.email || '',
    phone: leaderObj.mobile || leaderObj.phone || doc.mobile || '',
    collegeId: leaderObj.collegeId || doc.collegeId,
    collegeCode: leaderObj.collegeCode || doc.collegeCode,
    collegeName: leaderObj.collegeName || leaderObj.college || doc.collegeName,
    department: leaderObj.department || leaderObj.branch || doc.department,
    year: leaderObj.year || leaderObj.yearOfStudy || doc.year || '',
    teamId: isInd ? '' : sharedTeamId,
    teamName: isInd ? 'Individual' : sharedTeamName,
    roleInTeam: isInd ? 'Individual' : 'Team Lead'
  });

  if (Array.isArray(doc.team_members)) {
    doc.team_members.forEach((tm, idx) => {
      if (!tm || typeof tm !== 'object') return;
      members.push({
        ...doc,
        parentRegistrationId: parentRegId,
        registrationId: baseId ? `${baseId}-M${idx + 1}` : undefined,
        studentId: tm.studentId || tm.id || tm.email || `${baseId}-M${idx + 1}`,
        studentName: tm.fullName || tm.name || `Member ${idx + 1}`,
        studentEmail: tm.email || '',
        phone: tm.mobile || tm.phone || '',
        collegeId: tm.collegeId || leaderObj.collegeId || doc.collegeId,
        collegeCode: tm.collegeCode || leaderObj.collegeCode || doc.collegeCode,
        collegeName: tm.collegeName || tm.college || leaderObj.collegeName || leaderObj.college || doc.collegeName,
        department: tm.department || tm.branch || leaderObj.department || doc.department,
        year: tm.year || tm.yearOfStudy || '',
        teamId: sharedTeamId,
        teamName: sharedTeamName,
        roleInTeam: 'Member'
      });
    });
  }

  return members.map((m) => ({ clusterKey, doc: m }));
}

function mergeRegistrationsAcrossClusters(rawRegEntries, colleges) {
  const registrations = [];
  const rawDocsAligned = [];
  const seenSignatures = new Set();
  const seenIds = new Set();

  for (const { clusterKey, doc } of rawRegEntries) {
    const norm = normalizeRegistrationDoc(doc, colleges);
    if (!norm || !norm.registrationId) continue;

    // Deduplicate identical replicated documents while keeping distinct records across clusters
    const signature = `${norm.registrationId}::${norm.collegeId}::${norm.studentId}::${norm.teamName}`;
    if (seenSignatures.has(signature)) {
      continue;
    }
    seenSignatures.add(signature);

    if (seenIds.has(norm.registrationId)) {
      norm.registrationId = `${clusterKey}:${norm.registrationId}`;
    }
    seenIds.add(norm.registrationId);

    registrations.push(norm);
    rawDocsAligned.push(doc);
  }

  return { registrations, rawDocsAligned };
}

function buildStudentsList(
  rawRegDocs,
  normalizedRegs,
  rawExternalUserEntries,
  rawStudentEntries,
  colleges
) {
  const byId = new Map();

  for (const { doc: rawStudent } of rawStudentEntries || []) {
    const normStudent = normalizeStudentDoc(rawStudent, colleges);
    if (!normStudent || !normStudent.id) continue;
    if (!byId.has(normStudent.id)) {
      byId.set(normStudent.id, normStudent);
    }
  }

  for (const { doc: rawUser } of rawExternalUserEntries || []) {
    const normUser = normalizeUserDoc(rawUser, colleges);
    if (!normUser || !normUser.collegeId) continue;
    if (!byId.has(normUser.id)) {
      byId.set(normUser.id, {
        id: normUser.id,
        fullName: normUser.fullName,
        email: normUser.email,
        collegeId: normUser.collegeId,
        department: String(rawUser.department || rawUser.branch || 'General'),
        year: rawUser.year || ''
      });
    }
  }

  for (let i = 0; i < rawRegDocs.length; i += 1) {
    const raw = rawRegDocs[i] || {};
    const norm = normalizedRegs[i];
    if (!norm || !norm.studentId) continue;
    if (byId.has(norm.studentId)) continue;

    const fullName = String(
      raw.studentName ||
        raw.participantName ||
        raw.fullName ||
        raw.name ||
        raw.leaderName ||
        norm.teamName ||
        'Registered Participant'
    );
    const email = String(raw.studentEmail || raw.participantEmail || raw.email || '')
      .trim()
      .toLowerCase();

    byId.set(norm.studentId, {
      id: norm.studentId,
      fullName,
      email,
      collegeId: norm.collegeId,
      department: norm.department,
      year: raw.year || ''
    });
  }

  return Array.from(byId.values());
}

function applyUserAllowlistRules(mergedUsers = []) {
  const strictAllowlist =
    typeof config.isStrictAdminAllowlistEnabled === 'function'
      ? config.isStrictAdminAllowlistEnabled()
      : false;
  const users = [];
  for (const u of mergedUsers) {
    const email = String(u?.email || '').trim().toLowerCase();
    if (!email) continue;
    if (typeof config.isAllowedSuperAdminEmail === 'function' && config.isAllowedSuperAdminEmail(email)) {
      users.push({
        ...u,
        role: ROLES.SUPER_ADMIN,
        collegeId: null,
        designation: 'Super Administrator'
      });
      continue;
    }
    if (typeof config.isAllowedAdminEmail === 'function' && config.isAllowedAdminEmail(email)) {
      users.push({
        ...u,
        role: ROLES.ADMIN,
        collegeId: null,
        designation: 'System Administrator'
      });
      continue;
    }
    if (strictAllowlist && (u.role === ROLES.ADMIN || u.role === ROLES.SUPER_ADMIN)) {
      if (u.collegeId) {
        users.push({
          ...u,
          role: ROLES.TPO,
          designation: 'TPO'
        });
      }
      continue;
    }
    const normalizedUserRole = normalizeRole(u.role) || ROLES.TPO;
    users.push({
      ...u,
      role: normalizedUserRole,
      designation:
        u.designation && !/^(principal|college representative)$/i.test(u.designation)
          ? u.designation
          : designationForRole(normalizedUserRole)
    });
  }
  return users;
}

function buildEnvConfiguredUsers() {
  return [
    ...(config.superAdminEmails || []).map((email, idx) => ({
      id: `USR-ENV-SUPERADMIN-${idx + 1}`,
      fullName: 'Super Administrator',
      email,
      phone: '',
      role: ROLES.SUPER_ADMIN,
      collegeId: null,
      designation: 'Super Administrator',
      isActive: true,
      totpEnabled: false,
      totpSecret: ''
    })),
    ...(config.adminEmails || []).map((email, idx) => ({
      id: `USR-ENV-ADMIN-${idx + 1}`,
      fullName: 'System Administrator',
      email,
      phone: '',
      role: ROLES.ADMIN,
      collegeId: null,
      designation: 'System Administrator',
      isActive: true,
      totpEnabled: false,
      totpSecret: ''
    }))
  ];
}

async function safeFindAll(database, collectionName, projection = null) {
  if (!database || !collectionName) return { docs: [], ok: true };
  try {
    const options = projection ? { projection, batchSize: 1000 } : { batchSize: 1000 };
    const docs = await database.collection(collectionName).find({}, options).toArray();
    return { docs, ok: true };
  } catch (err) {
    console.warn(`[MongoDataStore] Failed reading collection "${collectionName}": ${err.message}`);
    return { docs: [], ok: false };
  }
}

async function loadSnapshot(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cache.snapshot) {
    if (now < cache.expiresAt) {
      return cache.snapshot;
    }
    if (!cache.inFlight) {
      loadSnapshot(true).catch(() => {});
    }
    return cache.snapshot;
  }

  if (cache.inFlight) {
    if (!forceRefresh || cache.inFlightForced) {
      return cache.inFlight;
    }
    await cache.inFlight.catch(() => {});
  }

  cache.inFlightForced = Boolean(forceRefresh);
  cache.inFlight = (async () => {
    if (typeof db.reconnectFailedClusters === 'function') {
      await db.reconnectFailedClusters();
    }

    const [dashboardDb, ...externalDbs] = await Promise.all([
      db.getDb('dashboard'),
      ...EXTERNAL_CLUSTER_KEYS.map((key) => db.getDb(key))
    ]);

    const [dashUsersRes, customColsRes, deletedColsRes] = await Promise.all([
      safeFindAll(dashboardDb, 'users'),
      safeFindAll(dashboardDb, 'custom_colleges'),
      safeFindAll(dashboardDb, 'deleted_colleges')
    ]);
    const rawDashboardUsers = dashUsersRes.docs;
    const rawCustomColleges = customColsRes.docs;
    const rawDeletedColleges = deletedColsRes.docs;
    const deletedMatcher = buildDeletedCollegeMatcher(rawDeletedColleges);

    const curatedCollegesOnly =
      process.env.CURATED_COLLEGES_ONLY !== undefined
        ? process.env.CURATED_COLLEGES_ONLY !== 'false'
        : Boolean(config.mongo.curatedCollegesOnly);
    const cluster2CollegesOnly =
      process.env.CLUSTER2_COLLEGES_ONLY !== undefined
        ? process.env.CLUSTER2_COLLEGES_ONLY !== 'false'
        : Boolean(config.mongo.cluster2CollegesOnly);

    const hasPendingOrCompletedSignal = (doc) => {
      if (!doc || typeof doc !== 'object') return false;
      if (typeof doc.registrationCompleted === 'boolean') return true;
      const st = String(doc.status || doc.registrationStatus || '').trim().toLowerCase();
      const ps = String(
        doc.payment_status ||
          doc.paymentStatus ||
          (doc.payment && typeof doc.payment === 'object' ? doc.payment.status : '') ||
          ''
      )
        .trim()
        .toLowerCase();
      const valid = new Set([
        'pending',
        'created',
        'initiated',
        'unpaid',
        'incomplete',
        'failed',
        'waitlisted',
        'pending verification',
        'completed',
        'confirmed',
        'verified',
        'approved',
        'success',
        'paid'
      ]);
      return valid.has(st) || valid.has(ps);
    };

    let hasReadError = !dashUsersRes.ok || !customColsRes.ok || !deletedColsRes.ok;
    const perClusterResults = await Promise.all(
      externalDbs.map(async (extDb, idx) => {
        const clusterKey = EXTERNAL_CLUSTER_KEYS[idx];
        const clusterConfigured = Boolean(config.mongo.clusters[idx]?.uri);
        if (!extDb) {
          if (clusterConfigured) {
            hasReadError = true;
          }
          return { clusterKey, colleges: [], students: [], users: [], registrations: [] };
        }
        const overrides = config.mongo.clusters[idx]?.collections || {};
        // In curated production mode, cluster1 is strictly used for pending/completed registration counts only.
        if (curatedCollegesOnly && clusterKey === 'cluster1') {
          const regRes = await safeFindAll(
            extDb,
            overrides.registrations || config.mongo.registrationsCollection,
            { 'payment.receipt': 0, password: 0 }
          );
          if (!regRes.ok) {
            hasReadError = true;
          }
          const combinedRegs = regRes.docs.filter(hasPendingOrCompletedSignal);
          return {
            clusterKey,
            colleges: [],
            students: [],
            users: [],
            registrations: combinedRegs.map((doc) => ({ clusterKey, doc }))
          };
        }

        const [colRes, stuRes, userRes, adminRes, regRes, indRegRes, nodalRes] =
          await Promise.all([
            safeFindAll(extDb, overrides.colleges || config.mongo.collegesCollection),
            safeFindAll(extDb, overrides.students || config.mongo.studentsCollection, { password: 0 }),
            safeFindAll(extDb, overrides.users || config.mongo.usersCollection, { password: 0 }),
            safeFindAll(extDb, overrides.admins || config.mongo.adminsCollection, { password: 0 }),
            safeFindAll(
              extDb,
              overrides.registrations || config.mongo.registrationsCollection,
              { 'payment.receipt': 0, password: 0 }
            ),
            safeFindAll(
              extDb,
              overrides.individualRegistrations || config.mongo.individualRegistrationsCollection,
              { 'payment.receipt': 0, password: 0 }
            ),
            safeFindAll(
              extDb,
              overrides.nodalRegistrations || config.mongo.nodalRegistrationsCollection,
              { password: 0 }
            )
          ]);
        if (
          !colRes.ok ||
          !stuRes.ok ||
          !userRes.ok ||
          !adminRes.ok ||
          !regRes.ok ||
          !indRegRes.ok ||
          !nodalRes.ok
        ) {
          hasReadError = true;
        }
        const colDocs = colRes.docs;
        const stuDocs = stuRes.docs;
        const userDocs = userRes.docs;
        const adminDocs = adminRes.docs;
        const regDocs = regRes.docs;
        const nodalDocs = nodalRes.docs;

        const normalizedAdminDocs = adminDocs.map((doc) => ({
          ...doc,
          role: doc.role || ROLES.ADMIN
        }));
        const taggedNodalColleges = nodalDocs.map((doc) => ({
          ...doc,
          role: doc.role || ROLES.TPO
        }));
        return {
          clusterKey,
          colleges: colDocs.map((doc) => ({ clusterKey, doc })),
          students: stuDocs.map((doc) => ({ clusterKey, doc })),
          users: [...userDocs, ...normalizedAdminDocs, ...taggedNodalColleges].map((doc) => ({
            clusterKey,
            doc
          })),
          registrations: regDocs.map((doc) => ({ clusterKey, doc }))
        };
      })
    );

    const cluster2Result = perClusterResults.find((r) => r.clusterKey === 'cluster2');
    const rawStudentEntries = perClusterResults.flatMap((r) => r.students);
    const rawExternalUserEntries = perClusterResults.flatMap((r) => r.users);
    const rawRegEntries = perClusterResults.flatMap((r) => r.registrations);

    const filterDeletedColleges = (collegeList) => {
      const active = [];
      for (const col of collegeList) {
        if (isCollegeDeleted(col, deletedMatcher)) {
          if (col.id) deletedMatcher.ids.add(String(col.id).toLowerCase());
          if (Array.isArray(col.aliasIds)) {
            col.aliasIds.forEach((aid) => deletedMatcher.ids.add(String(aid).toLowerCase()));
          }
          continue;
        }
        active.push(col);
      }
      return active;
    };

    const buildScopedDataset = (candidateColleges, restrictRegsToColleges) => {
      const colleges = filterDeletedColleges(candidateColleges);
      const activeCollegeIds = new Set(colleges.map((c) => c.id));
      const { registrations: mergedRegs, rawDocsAligned: mergedRawDocs } =
        mergeRegistrationsAcrossClusters(rawRegEntries, candidateColleges);

      const registrations = [];
      const rawDocsAligned = [];
      for (let i = 0; i < mergedRegs.length; i += 1) {
        const reg = mergedRegs[i];
        if (reg.collegeId && isCollegeDeleted({ id: reg.collegeId }, deletedMatcher)) {
          continue;
        }
        if (restrictRegsToColleges && (!reg.collegeId || !activeCollegeIds.has(reg.collegeId))) {
          continue;
        }
        registrations.push(reg);
        rawDocsAligned.push(mergedRawDocs[i]);
      }

      const students = buildStudentsList(
        rawDocsAligned,
        registrations,
        rawExternalUserEntries,
        rawStudentEntries,
        candidateColleges
      ).filter((s) => {
        if (s.collegeId && isCollegeDeleted({ id: s.collegeId }, deletedMatcher)) {
          return false;
        }
        if (restrictRegsToColleges && (!s.collegeId || !activeCollegeIds.has(s.collegeId))) {
          return false;
        }
        return true;
      });

      return { colleges, registrations, students };
    };

    let allColleges;
    let views;
    if (curatedCollegesOnly) {
      const rawCluster2Cols = buildCluster2CollegesOnly(cluster2Result?.colleges || []);
      const curatedColsAll = getCuratedColleges(rawCluster2Cols);
      const curatedView = buildScopedDataset(curatedColsAll, true);
      const overallColsAll = cluster2CollegesOnly
        ? rawCluster2Cols
        : ensureFallbackColleges(
            mergeCollegesAcrossClusters([
              ...perClusterResults.flatMap((r) => r.colleges),
              ...rawCustomColleges.map((doc) => ({ clusterKey: 'dashboard', doc }))
            ]),
            rawRegEntries,
            rawExternalUserEntries,
            rawDashboardUsers.map((doc) => ({ doc }))
          );
      const overallView = buildScopedDataset(overallColsAll, false);
      allColleges = [...curatedColsAll, ...overallColsAll];
      views = {
        curated: curatedView,
        cluster2: overallView
      };
    } else {
      const rawCollegeEntries = cluster2CollegesOnly
        ? cluster2Result?.colleges || []
        : [
            ...perClusterResults.flatMap((r) => r.colleges),
            ...rawCustomColleges.map((doc) => ({ clusterKey: 'dashboard', doc }))
          ];
      const baseColleges = cluster2CollegesOnly
        ? buildCluster2CollegesOnly(rawCollegeEntries)
        : ensureFallbackColleges(
            mergeCollegesAcrossClusters(rawCollegeEntries),
            rawRegEntries,
            rawExternalUserEntries,
            rawDashboardUsers.map((doc) => ({ doc }))
          );
      const defaultView = buildScopedDataset(baseColleges, false);
      allColleges = baseColleges;
      views = {
        curated: defaultView,
        cluster2: defaultView
      };
    }

    const { colleges, registrations, students } = views.curated;

    const dashboardUsers = rawDashboardUsers
      .map((doc) => normalizeUserDoc(doc, allColleges))
      .filter(Boolean);

    const externalUsers = rawExternalUserEntries
      .map(({ doc }) => normalizeUserDoc(doc, allColleges))
      .filter(Boolean);

    const collegeDerivedUsers = buildCollegeEmailUsers(allColleges);

    const envConfiguredUsers = buildEnvConfiguredUsers();

    // Priority: dashboard accounts > external users > college record emails > env seed fallback
    const nonDashboardUsers = mergeUsersByEmail(
      externalUsers,
      collegeDerivedUsers,
      envConfiguredUsers
    );
    const mergedUsers = mergeUsersByEmail(dashboardUsers, nonDashboardUsers);
    const users = applyUserAllowlistRules(mergedUsers);

    const snapshot = {
      colleges,
      allColleges,
      nonDashboardUsers,
      customColleges: rawCustomColleges.map((d) => normalizeCollegeDoc(d)).filter(Boolean),
      users,
      registrations,
      students,
      views
    };

    cache.snapshot = snapshot;
    cache.expiresAt = hasReadError ? 0 : Date.now() + CACHE_TTL_MS;
    return snapshot;
  })();

  try {
    return await cache.inFlight;
  } finally {
    cache.inFlight = null;
    cache.inFlightForced = false;
  }
}

function resolveSnapshotScope(snapshot, scopeOrUser = null) {
  if (!snapshot?.views) return 'curated';
  if (scopeOrUser === 'cluster2' || scopeOrUser === 'curated') {
    return scopeOrUser;
  }
  const role = scopeOrUser && typeof scopeOrUser === 'object' ? scopeOrUser.role : '';
  if (role === ROLES.SUPER_ADMIN) {
    return 'cluster2';
  }
  if (role === ROLES.ADMIN) {
    return 'curated';
  }
  if (role === ROLES.TPO && scopeOrUser?.collegeId) {
    const inCurated = (snapshot.views.curated?.colleges || []).some(
      (c) => c.id === scopeOrUser.collegeId
    );
    if (!inCurated) {
      const inCluster2 = (snapshot.views.cluster2?.colleges || []).some(
        (c) => c.id === scopeOrUser.collegeId
      );
      if (inCluster2) return 'cluster2';
    }
  }
  return 'curated';
}

class MongoDataStore {
  async warmUp() {
    return loadSnapshot(false);
  }

  async refresh() {
    cache.expiresAt = 0;
    return loadSnapshot(true);
  }

  async refreshUsersOnly() {
    if (!cache.snapshot) {
      return null;
    }
    const dashboardDb = await db.getDb('dashboard');
    if (!dashboardDb) {
      return this.refresh();
    }
    const [dashUsersRes, customColsRes] = await Promise.all([
      safeFindAll(dashboardDb, 'users'),
      safeFindAll(dashboardDb, 'custom_colleges')
    ]);
    if (!dashUsersRes.ok || !customColsRes.ok) {
      return this.refresh();
    }
    const lookupColleges =
      cache.snapshot.allColleges || cache.snapshot.colleges || getCuratedColleges([]);
    const dashboardUsers = dashUsersRes.docs
      .map((doc) => normalizeUserDoc(doc, lookupColleges))
      .filter(Boolean);
    const merged = mergeUsersByEmail(
      dashboardUsers,
      cache.snapshot.nonDashboardUsers || buildEnvConfiguredUsers()
    );
    cache.snapshot.users = applyUserAllowlistRules(merged);
    cache.snapshot.customColleges = customColsRes.docs
      .map((d) => normalizeCollegeDoc(d))
      .filter(Boolean);
    return cache.snapshot;
  }

  async resolveScopeForUser(scopeOrUser = null) {
    const snapshot = await loadSnapshot();
    return resolveSnapshotScope(snapshot, scopeOrUser);
  }

  async getColleges(scopeOrUser = null) {
    const snapshot = await loadSnapshot();
    const scope = resolveSnapshotScope(snapshot, scopeOrUser);
    return snapshot.views?.[scope]?.colleges || snapshot.colleges;
  }

  async getCollegeById(collegeId, scopeOrUser = null) {
    const colleges = await this.getColleges(scopeOrUser);
    const direct = colleges.find((c) => c.id === collegeId);
    if (direct) return direct;
    const snapshot = await loadSnapshot();
    const customCols = snapshot.customColleges || [];
    if (!scopeOrUser) {
      const c2Cols = snapshot.views?.cluster2?.colleges || [];
      const fromCluster2 = c2Cols.find((c) => c.id === collegeId);
      if (fromCluster2) return fromCluster2;
      return customCols.find((c) => c.id === collegeId) || null;
    }
    if (
      scopeOrUser &&
      typeof scopeOrUser === 'object' &&
      (scopeOrUser.role === ROLES.SUPER_ADMIN ||
        (scopeOrUser.role === ROLES.TPO && scopeOrUser.collegeId === collegeId))
    ) {
      return customCols.find((c) => c.id === collegeId) || null;
    }
    return null;
  }

  async getStudents(scopeOrUser = null) {
    const snapshot = await loadSnapshot();
    const scope = resolveSnapshotScope(snapshot, scopeOrUser);
    return snapshot.views?.[scope]?.students || snapshot.students;
  }

  async getStudentById(studentId, scopeOrUser = null) {
    const students = await this.getStudents(scopeOrUser);
    return students.find((s) => s.id === studentId) || null;
  }

  async getRegistrations(scopeOrUser = null) {
    const snapshot = await loadSnapshot();
    const scope = resolveSnapshotScope(snapshot, scopeOrUser);
    return snapshot.views?.[scope]?.registrations || snapshot.registrations;
  }

  async getRegistrationById(registrationId, scopeOrUser = null) {
    const registrations = await this.getRegistrations(scopeOrUser);
    return registrations.find((r) => r.registrationId === registrationId) || null;
  }

  async getUsers() {
    const { users } = await loadSnapshot();
    return users;
  }

  async findUserByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return null;
    if (cache.snapshot?.users) {
      return cache.snapshot.users.find((u) => u.email.toLowerCase() === normalized) || null;
    }
    const dashboardDb = await db.getDb('dashboard');
    if (dashboardDb) {
      try {
        const doc = await dashboardDb.collection('users').findOne({ email: normalized });
        if (doc) {
          const norm = normalizeUserDoc(doc, getCuratedColleges([]));
          if (norm) {
            return applyUserAllowlistRules([norm])[0] || null;
          }
        }
      } catch (_err) {
        // Fallback to full snapshot load below
      }
    }
    const envMatch = buildEnvConfiguredUsers().find((u) => u.email.toLowerCase() === normalized);
    if (envMatch) {
      return applyUserAllowlistRules([envMatch])[0] || null;
    }
    const users = await this.getUsers();
    return users.find((u) => u.email.toLowerCase() === normalized) || null;
  }

  async findUserById(userId) {
    const cleanId = String(userId || '').trim();
    if (!cleanId) return null;
    if (cache.snapshot?.users) {
      return cache.snapshot.users.find((u) => u.id === cleanId) || null;
    }
    const dashboardDb = await db.getDb('dashboard');
    if (dashboardDb) {
      try {
        const doc = await dashboardDb.collection('users').findOne({ id: cleanId });
        if (doc) {
          const norm = normalizeUserDoc(doc, getCuratedColleges([]));
          if (norm) {
            return applyUserAllowlistRules([norm])[0] || null;
          }
        }
      } catch (_err) {
        // Fallback to full snapshot load below
      }
    }
    const envMatch = buildEnvConfiguredUsers().find((u) => u.id === cleanId);
    if (envMatch) {
      return applyUserAllowlistRules([envMatch])[0] || null;
    }
    const users = await this.getUsers();
    return users.find((u) => u.id === cleanId) || null;
  }
}

module.exports = new MongoDataStore();
module.exports.MongoDataStore = MongoDataStore;
