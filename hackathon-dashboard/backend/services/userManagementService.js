const crypto = require('crypto');
const config = require('../config/env');
const { ROLES, ADMIN_ROLES, REPRESENTATIVE_ROLES } = require('../config/constants');
const db = require('../config/db');
const dataStore = require('./dataStore');
const emailService = require('./emailService');
const { normalizeRole, normalizeCollegeNameKey, normalizeCollegeDoc } = require('../config/mongoSchemaMap');
const { AppError } = require('../utils/responseUtils');
const {
  isValidEmail,
  normalizePhone,
  isValidPhone,
  paginateArray
} = require('../utils/validationUtils');
const { parseBulkMailBuffer } = require('../utils/xlsxUtils');
const { scoreSearchMatch } = require('../utils/searchUtils');

async function getDashboardCollection(name) {
  const dashboardDb = await db.getDb('dashboard');
  if (!dashboardDb) {
    throw new AppError(
      'Dashboard authentication database is not connected.',
      503,
      'DATABASE_UNAVAILABLE'
    );
  }
  return dashboardDb.collection(name);
}

function toIsoOrNull(val) {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashInvitationToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function createInvitationTokenPair(now = Date.now()) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    tokenHash: hashInvitationToken(rawToken),
    expiresAt: new Date(now + INVITE_TOKEN_TTL_MS)
  };
}

function getAccessScopeInfo(role, collegeName = '') {
  if (role === ROLES.SUPER_ADMIN) {
    return {
      accessScope: 'super_admin_portal',
      accessScopeLabel: 'Super Admin Portal Only'
    };
  }
  if (role === ROLES.ADMIN) {
    return {
      accessScope: 'admin_portal',
      accessScopeLabel: 'Admin Portal Only'
    };
  }
  return {
    accessScope: 'college',
    accessScopeLabel: collegeName ? `${collegeName} Only` : 'Assigned College Only'
  };
}

function resolveRoleValue(rawRole, fallback = ROLES.TPO) {
  const raw = String(rawRole || '').trim();
  if (!raw) return fallback;
  if (Object.values(ROLES).includes(raw)) return raw;
  return normalizeRole(raw) || fallback;
}

async function getAllLookupColleges(actingUser = null) {
  if (actingUser?.role === ROLES.ADMIN) {
    return dataStore.getColleges('curated');
  }
  const [curated, overall] = await Promise.all([
    dataStore.getColleges('curated'),
    dataStore.getColleges('cluster2')
  ]);
  const merged = [];
  const seenIds = new Set();
  for (const c of [...overall, ...curated]) {
    if (c && c.id && !seenIds.has(c.id)) {
      seenIds.add(c.id);
      merged.push(c);
    }
  }
  try {
    const dashboardDb = await db.getDb('dashboard');
    if (dashboardDb) {
      const customDocs = await dashboardDb.collection('custom_colleges').find({}).toArray();
      for (const raw of customDocs) {
        const norm = normalizeCollegeDoc(raw);
        if (norm && norm.id && !seenIds.has(norm.id)) {
          seenIds.add(norm.id);
          merged.push(norm);
        }
      }
    }
  } catch (_err) {
    // Ignore optional custom_colleges lookup fallback
  }
  return merged;
}

function buildCollegeIndex(colleges = []) {
  const byId = new Map();
  const byLowerRef = new Map();
  const byNameKey = new Map();

  for (const c of colleges) {
    if (!c) continue;
    if (c.id && !byId.has(c.id)) {
      byId.set(c.id, c);
    }
    const directRefs = [
      c.id,
      c.code,
      c.name,
      c.shortName,
      ...(Array.isArray(c.aliasIds) ? c.aliasIds : [])
    ];
    for (const ref of directRefs) {
      const clean = String(ref || '').trim().toLowerCase();
      if (clean && !byLowerRef.has(clean)) {
        byLowerRef.set(clean, c);
      }
    }
    for (const rawName of [c.name, c.shortName]) {
      const nk = normalizeCollegeNameKey(rawName);
      if (nk && !byNameKey.has(nk)) {
        byNameKey.set(nk, c);
      }
    }
  }

  return { byId, byLowerRef, byNameKey };
}

function resolveCollegeFromIndex(rawRef, collegeIndex) {
  const ref = String(rawRef || '').trim();
  if (!ref || !collegeIndex) return null;
  const direct = collegeIndex.byId.get(ref);
  if (direct) return direct;
  const byLower = collegeIndex.byLowerRef.get(ref.toLowerCase());
  if (byLower) return byLower;
  const nk = normalizeCollegeNameKey(ref);
  return nk ? collegeIndex.byNameKey.get(nk) || null : null;
}

function resolveCollegeFromList(rawRef, colleges = []) {
  return resolveCollegeFromIndex(rawRef, buildCollegeIndex(colleges));
}

function formatUserAccount(doc, collegesByIdOrIndex = new Map(), colleges = []) {
  const email = String(doc.email || '').trim().toLowerCase();
  const ref = doc.collegeId || doc.customCollegeName || '';
  const matchedCollege =
    collegesByIdOrIndex && collegesByIdOrIndex.byId
      ? resolveCollegeFromIndex(doc.collegeId, collegesByIdOrIndex) ||
        resolveCollegeFromIndex(doc.customCollegeName, collegesByIdOrIndex)
      : (doc.collegeId ? collegesByIdOrIndex.get(doc.collegeId) : null) ||
        resolveCollegeFromList(ref, colleges);
  const isActive = doc.isActive !== false;
  const totpEnabled = Boolean(doc.totpEnabled);
  const loginCount = Number(doc.loginCount || 0);
  const accountActivated =
    doc.accountActivated !== undefined
      ? Boolean(doc.accountActivated)
      : Boolean(totpEnabled || loginCount > 0);
  const invitationSent = Boolean(doc.invitationSent);
  const role = resolveRoleValue(doc.role, ROLES.TPO);
  const isAdminRole = ADMIN_ROLES.includes(role);
  const collegeName = isAdminRole ? '' : matchedCollege?.name || doc.customCollegeName || doc.collegeId || '';
  const { accessScope, accessScopeLabel } = getAccessScopeInfo(role, collegeName);

  return {
    id: doc.id || String(doc._id || email),
    fullName: doc.fullName || email.split('@')[0],
    email,
    phone: String(doc.phone || doc.mobile || '').trim(),
    role,
    collegeId: isAdminRole ? null : matchedCollege?.id || doc.collegeId || null,
    collegeName,
    collegeCode: isAdminRole ? '' : matchedCollege?.code || '',
    accessScope,
    accessScopeLabel,
    designation: doc.designation && !/^(principal|college representative)$/i.test(doc.designation)
      ? doc.designation
      : role || ROLES.TPO,
    isActive,
    invitationSent,
    invitationSentAt: toIsoOrNull(doc.invitationSentAt),
    accountActivated,
    totpEnabled,
    source: doc.source || 'dashboard',
    loginCount,
    lastLoginAt: toIsoOrNull(doc.lastLoginAt),
    registeredAt: toIsoOrNull(doc.registeredAt),
    accessRemovedAt: toIsoOrNull(doc.accessRemovedAt),
    createdAt: toIsoOrNull(doc.createdAt),
    updatedAt: toIsoOrNull(doc.updatedAt)
  };
}

async function listManagedUsers({
  search = '',
  role = '',
  status = '',
  page = 1,
  limit = 25
} = {}) {
  const [usersCol, colleges] = await Promise.all([
    getDashboardCollection('users'),
    getAllLookupColleges()
  ]);
  const docs = await usersCol
    .find({}, { projection: { totpSecret: 0, invitationTokenHash: 0 }, batchSize: 1000 })
    .toArray();
  const collegeIndex = buildCollegeIndex(colleges);

  const formatted = docs
    .map((doc) => formatUserAccount(doc, collegeIndex, colleges))
    .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));

  const searchRaw = String(search || '').trim();
  const roleFilter = String(role || '').trim().toLowerCase();
  const statusFilter = String(status || '').trim().toLowerCase();
  const scoreMap = searchRaw ? new Map() : null;

  const filtered = formatted.filter((u) => {
    if (searchRaw) {
      const score = scoreSearchMatch(
        searchRaw,
        [u.fullName, u.email, u.collegeName, u.collegeCode],
        [u.phone, u.role, u.id]
      );
      if (score <= 0) return false;
      scoreMap.set(u.id || u.email, score);
    }
    if (roleFilter && roleFilter !== 'all' && u.role.toLowerCase() !== roleFilter) {
      return false;
    }
    if (statusFilter && statusFilter !== 'all') {
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'removed' && u.isActive) return false;
      if (statusFilter === 'activated' && (!u.isActive || !u.accountActivated)) return false;
      if (statusFilter === 'not_activated' && u.accountActivated) return false;
      if (statusFilter === 'invited' && !u.invitationSent) return false;
      if (statusFilter === 'not_invited' && u.invitationSent) return false;
    }
    return true;
  });

  if (scoreMap && filtered.length > 1) {
    filtered.sort(
      (a, b) =>
        (scoreMap.get(b.id || b.email) || 0) - (scoreMap.get(a.id || a.email) || 0)
    );
  }

  const summary = {
    total: formatted.length,
    active: formatted.filter((u) => u.isActive).length,
    accessRemoved: formatted.filter((u) => !u.isActive).length,
    activated: formatted.filter((u) => u.isActive && u.accountActivated).length,
    notActivated: formatted.filter((u) => !u.accountActivated).length,
    invitationSent: formatted.filter((u) => u.invitationSent).length,
    invitationNotSent: formatted.filter((u) => !u.invitationSent).length
  };

  const paged = paginateArray(filtered, page, limit);
  return {
    items: paged.items,
    pagination: paged.pagination,
    summary
  };
}

async function refreshUsersCache() {
  if (typeof dataStore.refreshUsersOnly === 'function') {
    await dataStore.refreshUsersOnly();
  } else if (typeof dataStore.refresh === 'function') {
    await dataStore.refresh();
  }
}

async function resolveOrCreateCustomCollege(rawName, existingColleges = [], actingEmail = '') {
  const cleanName = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (cleanName.length < 3) {
    throw new AppError(
      'Please enter the full college / institution name (at least 3 characters).',
      400,
      'CUSTOM_COLLEGE_REQUIRED'
    );
  }
  const matched = resolveCollegeFromList(cleanName, existingColleges);
  if (matched) {
    return { college: matched, createdCustom: false };
  }
  const codeBase = cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
  const customDoc = normalizeCollegeDoc({
    id: cleanName,
    name: cleanName,
    shortName: cleanName,
    code: codeBase || 'INST',
    type: 'Participating Institution'
  });
  const customCol = await getDashboardCollection('custom_colleges');
  const now = new Date();
  await customCol.updateOne(
    { id: customDoc.id },
    {
      $set: {
        ...customDoc,
        isCustom: true,
        addedBy: actingEmail || '',
        updatedAt: now
      },
      $setOnInsert: { createdAt: now }
    },
    { upsert: true }
  );
  return { college: customDoc, createdCustom: true };
}

async function addSingleMail({
  email: rawEmail,
  fullName = '',
  phone = '',
  collegeId = '',
  customCollegeName = '',
  role = ROLES.TPO,
  actingUser = null
} = {}) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    throw new AppError('Please enter a valid email address.', 400, 'INVALID_EMAIL');
  }

  const normalizedRole = resolveRoleValue(role, ROLES.TPO);
  const isAdminRole = ADMIN_ROLES.includes(normalizedRole);

  if (normalizedRole === ROLES.SUPER_ADMIN && actingUser?.role !== ROLES.SUPER_ADMIN) {
    throw new AppError(
      'Only a Super Admin can create Super Admin accounts.',
      403,
      'FORBIDDEN'
    );
  }
  if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
    if (normalizedRole === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(email)) {
      throw new AppError(
        'Super Admin role is restricted to emails listed in SUPER_ADMIN_EMAILS in .env.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
    if (normalizedRole === ROLES.ADMIN && !config.isAllowedAdminEmail(email)) {
      throw new AppError(
        'Admin role is restricted to emails listed in ADMIN_EMAILS in .env.',
        403,
        'ADMIN_EMAIL_NOT_IN_ENV'
      );
    }
  }

  const cleanPhone = normalizePhone(phone);
  if (cleanPhone && !isValidPhone(cleanPhone)) {
    throw new AppError('Please enter a valid phone number (10–15 digits).', 400, 'INVALID_PHONE');
  }

  const usersCol = await getDashboardCollection('users');
  const existing = await usersCol.findOne({ email });
  if (existing) {
    throw new AppError(
      `The email "${email}" is already added in the database.`,
      409,
      'EMAIL_ALREADY_EXISTS'
    );
  }

  const colleges = await getAllLookupColleges(actingUser);
  let resolvedCollege = null;
  let customCollegeUsed = '';
  const selectedCollegeRef = String(collegeId || '').trim();
  const typedCustom = String(customCollegeName || '').replace(/\s+/g, ' ').trim();
  if (!isAdminRole) {
    if (selectedCollegeRef === '__OTHER__' || (!selectedCollegeRef && typedCustom)) {
      const { college } = await resolveOrCreateCustomCollege(
        typedCustom,
        colleges,
        actingUser?.email || ''
      );
      resolvedCollege = college;
      customCollegeUsed = college.name;
    } else if (selectedCollegeRef) {
      resolvedCollege = resolveCollegeFromList(selectedCollegeRef, colleges);
      if (!resolvedCollege) {
        throw new AppError('Selected institution was not found.', 404, 'COLLEGE_NOT_FOUND');
      }
    }
  }

  const storeUser = await dataStore.findUserByEmail(email);
  if (storeUser && storeUser.collegeId && resolvedCollege && storeUser.collegeId !== resolvedCollege.id) {
    const existingCol = await dataStore.getCollegeById(storeUser.collegeId);
    throw new AppError(
      `This email (${email}) is already registered with ${existingCol?.name || storeUser.collegeId}.`,
      409,
      'EMAIL_ALREADY_REGISTERED_OTHER_COLLEGE'
    );
  }

  const assignedCollegeId = isAdminRole
    ? null
    : resolvedCollege?.id || storeUser?.collegeId || null;

  if (!isAdminRole && !assignedCollegeId) {
    throw new AppError(
      `Please select an institution for ${normalizedRole} access. TPO accounts can access only their assigned college.`,
      400,
      'COLLEGE_REQUIRED'
    );
  }

  const now = new Date();
  const idPrefix =
    normalizedRole === ROLES.SUPER_ADMIN
      ? 'SA'
      : normalizedRole === ROLES.ADMIN
      ? 'ADMIN'
      : 'TPO';
  const doc = {
    id: `USR-${idPrefix}-${Date.now().toString(36).toUpperCase()}`,
    fullName: String(fullName || '').trim() || storeUser?.fullName || email.split('@')[0],
    email,
    phone: cleanPhone,
    role: normalizedRole,
    collegeId: assignedCollegeId,
    customCollegeName: isAdminRole ? '' : customCollegeUsed || resolvedCollege?.name || '',
    designation: normalizedRole,
    isActive: true,
    invitationSent: false,
    invitationSentAt: null,
    accountActivated: false,
    totpEnabled: false,
    totpSecret: '',
    loginCount: 0,
    source: 'admin-added-mail',
    addedBy: actingUser?.email || '',
    createdAt: now,
    updatedAt: now
  };

  await usersCol.insertOne(doc);
  await refreshUsersCache();

  const effectiveColleges = resolvedCollege && !colleges.some((c) => c.id === resolvedCollege.id)
    ? [...colleges, resolvedCollege]
    : colleges;
  const collegesById = new Map(effectiveColleges.map((c) => [c.id, c]));
  return formatUserAccount(doc, collegesById, effectiveColleges);
}

async function addBulkMails({
  fileBase64 = '',
  fileBuffer = null,
  fileName = '',
  defaultCollegeId = '',
  defaultRole = ROLES.TPO,
  actingUser = null
} = {}) {
  let buffer = fileBuffer;
  if (!buffer && fileBase64) {
    const cleanB64 = String(fileBase64).replace(/^data:[^;]+;base64,/, '');
    buffer = Buffer.from(cleanB64, 'base64');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('Please upload a valid Excel (.xlsx or .csv) file.', 400, 'FILE_REQUIRED');
  }

  let parsedRows;
  try {
    parsedRows = parseBulkMailBuffer(buffer, fileName);
  } catch (err) {
    throw new AppError(`Could not parse Excel sheet: ${err.message}`, 400, 'INVALID_EXCEL_FILE');
  }

  if (!parsedRows.length) {
    throw new AppError('No rows found in the uploaded Excel sheet.', 400, 'EMPTY_EXCEL_FILE');
  }

  const [usersCol, colleges] = await Promise.all([
    getDashboardCollection('users'),
    getAllLookupColleges(actingUser)
  ]);
  const existingDocs = await usersCol.find({}).toArray();
  const existingEmailSet = new Set(existingDocs.map((d) => String(d.email || '').toLowerCase()));
  const seenInSheet = new Set();

  const fallbackRole = resolveRoleValue(defaultRole, ROLES.TPO);
  const workingColleges = [...colleges];
  const defaultCollege = defaultCollegeId
    ? resolveCollegeFromList(defaultCollegeId, workingColleges)
    : null;
  const added = [];
  const skipped = [];
  const invalid = [];
  const docsToInsert = [];
  const customCollegesToSave = [];
  const now = new Date();

  for (let idx = 0; idx < parsedRows.length; idx += 1) {
    const row = parsedRows[idx];
    const email = String(row.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      invalid.push({ row: idx + 1, email: row.email || '', reason: 'Invalid email format' });
      continue;
    }
    if (seenInSheet.has(email) || existingEmailSet.has(email)) {
      skipped.push({ row: idx + 1, email, reason: 'Already exists' });
      continue;
    }
    seenInSheet.add(email);

    const resolvedRole = row.role ? resolveRoleValue(row.role, fallbackRole) : fallbackRole;
    if (resolvedRole === ROLES.SUPER_ADMIN && actingUser?.role !== ROLES.SUPER_ADMIN) {
      invalid.push({
        row: idx + 1,
        email,
        reason: 'Only Super Admin can add Super Admin accounts'
      });
      continue;
    }
    if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
      if (resolvedRole === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(email)) {
        invalid.push({
          row: idx + 1,
          email,
          reason: 'Super Admin email is not listed in SUPER_ADMIN_EMAILS in .env'
        });
        continue;
      }
      if (resolvedRole === ROLES.ADMIN && !config.isAllowedAdminEmail(email)) {
        invalid.push({
          row: idx + 1,
          email,
          reason: 'Admin email is not listed in ADMIN_EMAILS in .env'
        });
        continue;
      }
    }

    const isAdminRole = ADMIN_ROLES.includes(resolvedRole);
    const rawCollegeRef = String(row.collegeRef || '').replace(/\s+/g, ' ').trim();
    let matchedCollege = rawCollegeRef ? resolveCollegeFromList(rawCollegeRef, workingColleges) : null;

    if (
      !isAdminRole &&
      !matchedCollege &&
      rawCollegeRef.length >= 3 &&
      !['n/a', 'na', 'none', '-'].includes(rawCollegeRef.toLowerCase())
    ) {
      const codeBase = rawCollegeRef.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
      matchedCollege = normalizeCollegeDoc({
        id: rawCollegeRef,
        name: rawCollegeRef,
        shortName: rawCollegeRef,
        code: codeBase || 'INST',
        district: String(row.district || '').trim(),
        city: String(row.district || '').trim() || '—',
        type: String(row.collegeType || '').trim() || 'Participating Institution'
      });
      if (matchedCollege && matchedCollege.id) {
        workingColleges.push(matchedCollege);
        customCollegesToSave.push(matchedCollege);
      }
    }

    if (!matchedCollege) {
      matchedCollege = defaultCollege;
    }

    if (!isAdminRole && !matchedCollege) {
      invalid.push({
        row: idx + 1,
        email,
        reason: `Missing valid college/institution for ${resolvedRole} role`
      });
      continue;
    }
    const cleanPhone = row.phone && isValidPhone(row.phone) ? normalizePhone(row.phone) : '';

    const doc = {
      id: `USR-BULK-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
      fullName: String(row.fullName || '').trim() || email.split('@')[0],
      email,
      phone: cleanPhone,
      role: resolvedRole,
      collegeId: isAdminRole ? null : matchedCollege.id,
      customCollegeName: isAdminRole ? '' : matchedCollege.name || '',
      designation: resolvedRole,
      isActive: true,
      invitationSent: false,
      invitationSentAt: null,
      accountActivated: false,
      totpEnabled: false,
      totpSecret: '',
      loginCount: 0,
      source: 'admin-bulk-excel',
      addedBy: actingUser?.email || '',
      createdAt: now,
      updatedAt: now
    };
    docsToInsert.push(doc);
    added.push(email);
  }

  if (customCollegesToSave.length > 0) {
    const customCols = await getDashboardCollection('custom_colleges');
    const BATCH_SIZE = 10;
    for (let i = 0; i < customCollegesToSave.length; i += BATCH_SIZE) {
      const batch = customCollegesToSave.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((colDoc) =>
          customCols.updateOne(
            { id: colDoc.id },
            {
              $set: {
                ...colDoc,
                isCustom: true,
                createdByEmail: actingUser?.email || '',
                updatedAt: now
              },
              $setOnInsert: {
                createdAt: now
              }
            },
            { upsert: true }
          )
        )
      );
    }
  }

  const BATCH_SIZE = 15;
  for (let i = 0; i < docsToInsert.length; i += BATCH_SIZE) {
    const batch = docsToInsert.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map((doc) =>
        usersCol.updateOne({ email: doc.email }, { $setOnInsert: doc }, { upsert: true })
      )
    );
  }

  if (docsToInsert.length > 0 || customCollegesToSave.length > 0) {
    await refreshUsersCache();
  }

  return {
    totalRows: parsedRows.length,
    addedCount: added.length,
    skippedCount: skipped.length,
    invalidCount: invalid.length,
    customCollegesAddedCount: customCollegesToSave.length,
    addedEmails: added,
    skipped,
    invalid
  };
}

async function purgeUserArtifacts(email, userId) {
  const [sessionsCol, otpCol, regReqCol, login2faCol] = await Promise.all([
    getDashboardCollection('user_sessions'),
    getDashboardCollection('otp_tokens'),
    getDashboardCollection('registration_requests'),
    getDashboardCollection('login_2fa_updates')
  ]);

  await Promise.all([
    sessionsCol.deleteOne({ email }),
    ...(userId ? [sessionsCol.deleteOne({ userId })] : []),
    otpCol.deleteOne({ email }),
    otpCol.deleteOne({ email: `totp:${email}` }),
    regReqCol.deleteOne({ email }),
    login2faCol.deleteOne({ email })
  ]);

  // Also purge any remaining sessions when deleteOne only removes one in fake collection
  const allSessions = await sessionsCol.find({ email }).toArray();
  for (const s of allSessions) {
    if (s.sessionId) {
      await sessionsCol.deleteOne({ sessionId: s.sessionId });
    }
  }
}

async function findUserDocByIdOrEmail(usersCol, target) {
  const ref = String(target || '').trim();
  if (!ref) return null;
  const byId = await usersCol.findOne({ id: ref });
  if (byId) return byId;
  return usersCol.findOne({ email: ref.toLowerCase() });
}

async function deleteMails({ emails = [], ids = [], actingUser = null } = {}) {
  const refs = [
    ...(Array.isArray(emails) ? emails : []),
    ...(Array.isArray(ids) ? ids : [])
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  if (refs.length === 0) {
    throw new AppError('Please select at least one mail/account to delete.', 400, 'SELECTION_REQUIRED');
  }

  const usersCol = await getDashboardCollection('users');
  const deleted = [];
  const blocked = [];

  for (const ref of refs) {
    const doc = await findUserDocByIdOrEmail(usersCol, ref);
    if (!doc) continue;
    const targetEmail = String(doc.email || '').toLowerCase();

    if (actingUser && (targetEmail === actingUser.email?.toLowerCase() || doc.id === actingUser.id)) {
      blocked.push({ email: targetEmail, reason: 'Cannot delete your own active account' });
      continue;
    }
    if (doc.role === ROLES.SUPER_ADMIN && actingUser?.role !== ROLES.SUPER_ADMIN) {
      blocked.push({ email: targetEmail, reason: 'Only Super Admin can delete a Super Admin account' });
      continue;
    }

    await usersCol.deleteOne({ email: targetEmail });
    await purgeUserArtifacts(targetEmail, doc.id);
    deleted.push(targetEmail);
  }

  if (deleted.length > 0) {
    await refreshUsersCache();
  }

  return {
    deletedCount: deleted.length,
    deletedEmails: deleted,
    blocked
  };
}

async function sendInvitations({ emails = [], onlyUnsent = false, portalUrl = '' } = {}) {
  const emailConfigured =
    typeof emailService.isEmailConfigured === 'function'
      ? emailService.isEmailConfigured()
      : emailService.isSmtpConfigured();

  if (!emailConfigured) {
    throw new AppError(
      'Email delivery is not configured. Set RESEND_API_KEY or SMTP settings in .env to send invitations.',
      503,
      'SMTP_NOT_CONFIGURED'
    );
  }

  const [usersCol, colleges] = await Promise.all([
    getDashboardCollection('users'),
    getAllLookupColleges()
  ]);
  const collegesById = new Map(colleges.map((c) => [c.id, c]));

  let targetDocs = [];
  const requestedEmails = (Array.isArray(emails) ? emails : [])
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(Boolean);

  if (requestedEmails.length > 0) {
    for (const em of requestedEmails) {
      const doc = await usersCol.findOne({ email: em });
      if (doc && doc.isActive !== false) {
        targetDocs.push(doc);
      }
    }
  } else {
    const allDocs = await usersCol.find({}).toArray();
    targetDocs = allDocs.filter((d) => d.isActive !== false && (!onlyUnsent || !d.invitationSent));
  }

  if (targetDocs.length === 0) {
    throw new AppError(
      'No eligible active email accounts found to invite.',
      400,
      'NO_INVITATION_TARGETS'
    );
  }

  const sentEmails = [];
  const failed = [];

  for (const doc of targetDocs) {
    const email = String(doc.email || '').trim().toLowerCase();
    const docRole = resolveRoleValue(doc.role, ROLES.TPO);
    const isAdminRole = ADMIN_ROLES.includes(docRole);
    const college =
      !isAdminRole && doc.collegeId
        ? collegesById.get(doc.collegeId) || resolveCollegeFromList(doc.collegeId, colleges)
        : null;

    if (!isAdminRole && !college) {
      failed.push({
        email,
        reason: `Assign an institution to ${email} before sending a ${docRole} invitation.`
      });
      continue;
    }

    if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
      if (docRole === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(email)) {
        failed.push({ email, reason: 'Email is not listed in SUPER_ADMIN_EMAILS in .env.' });
        continue;
      }
      if (docRole === ROLES.ADMIN && !config.isAllowedAdminEmail(email)) {
        failed.push({ email, reason: 'Email is not listed in ADMIN_EMAILS in .env.' });
        continue;
      }
    }

    const { rawToken, tokenHash, expiresAt } = createInvitationTokenPair();
    try {
      const res = await emailService.sendInvitationEmail({
        to: email,
        fullName: doc.fullName || email.split('@')[0],
        role: docRole,
        collegeName: isAdminRole ? '' : college.name,
        portalUrl,
        inviteToken: rawToken,
        isActivated: Boolean(doc.totpEnabled || doc.accountActivated)
      });
      if (!res?.sent) {
        throw new Error('Email provider returned unsent.');
      }
      const now = new Date();
      await usersCol.updateOne(
        { email },
        {
          $set: {
            invitationSent: true,
            invitationSentAt: now,
            invitationTokenHash: tokenHash,
            invitationTokenExpiresAt: expiresAt,
            updatedAt: now
          }
        }
      );
      sentEmails.push(email);
    } catch (err) {
      failed.push({ email, reason: err.message });
    }
  }

  if (sentEmails.length > 0) {
    await refreshUsersCache();
  }

  return {
    sentCount: sentEmails.length,
    failedCount: failed.length,
    sentEmails,
    failed
  };
}

async function setUserAccess({ target, isActive, actingUser = null } = {}) {
  const usersCol = await getDashboardCollection('users');
  const doc = await findUserDocByIdOrEmail(usersCol, target);
  if (!doc) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  const targetEmail = String(doc.email || '').toLowerCase();
  if (actingUser && (targetEmail === actingUser.email?.toLowerCase() || doc.id === actingUser.id)) {
    throw new AppError('You cannot remove access from your own active account.', 400, 'SELF_ACTION_BLOCKED');
  }
  if (doc.role === ROLES.SUPER_ADMIN && actingUser?.role !== ROLES.SUPER_ADMIN) {
    throw new AppError('Only a Super Admin can modify another Super Admin account.', 403, 'FORBIDDEN');
  }

  const nextActive = Boolean(isActive);
  const now = new Date();

  await usersCol.updateOne(
    { email: targetEmail },
    {
      $set: {
        isActive: nextActive,
        accessRemovedAt: nextActive ? null : now,
        updatedAt: now
      }
    }
  );

  if (!nextActive) {
    const sessionsCol = await getDashboardCollection('user_sessions');
    const sessions = await sessionsCol.find({ email: targetEmail }).toArray();
    for (const s of sessions) {
      if (s.sessionId) {
        await sessionsCol.deleteOne({ sessionId: s.sessionId });
      }
    }
  }

  await refreshUsersCache();

  const updated = await usersCol.findOne({ email: targetEmail });
  const colleges = await getAllLookupColleges();
  const collegesById = new Map(colleges.map((c) => [c.id, c]));
  return formatUserAccount(updated, collegesById, colleges);
}

async function superAdminUpdateUser({ target, updates = {}, actingUser = null } = {}) {
  const usersCol = await getDashboardCollection('users');
  const doc = await findUserDocByIdOrEmail(usersCol, target);
  if (!doc) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  const targetEmail = String(doc.email || '').toLowerCase();
  const isSelf =
    actingUser && (targetEmail === actingUser.email?.toLowerCase() || doc.id === actingUser.id);

  const patch = { updatedAt: new Date() };

  if (updates.fullName !== undefined) {
    const cleanName = String(updates.fullName || '').replace(/\s+/g, ' ').trim();
    if (cleanName.length < 2) {
      throw new AppError('Full name must be at least 2 characters.', 400, 'INVALID_FULL_NAME');
    }
    patch.fullName = cleanName;
  }

  if (updates.phone !== undefined) {
    const cleanPhone = normalizePhone(updates.phone);
    if (cleanPhone && !isValidPhone(cleanPhone)) {
      throw new AppError('Please provide a valid phone number (10–15 digits).', 400, 'INVALID_PHONE');
    }
    patch.phone = cleanPhone;
  }

  if (updates.role !== undefined) {
    const validRoles = Object.values(ROLES);
    if (!validRoles.includes(updates.role)) {
      throw new AppError(`Invalid role. Allowed: ${validRoles.join(', ')}`, 400, 'INVALID_ROLE');
    }
    if (isSelf && updates.role !== ROLES.SUPER_ADMIN) {
      throw new AppError('You cannot demote your own Super Admin role.', 400, 'SELF_ACTION_BLOCKED');
    }
    if (typeof config.isStrictAdminAllowlistEnabled === 'function' && config.isStrictAdminAllowlistEnabled()) {
      if (updates.role === ROLES.SUPER_ADMIN && !config.isAllowedSuperAdminEmail(targetEmail)) {
        throw new AppError(
          'Super Admin role is restricted to emails listed in SUPER_ADMIN_EMAILS in .env.',
          403,
          'ADMIN_EMAIL_NOT_IN_ENV'
        );
      }
      if (updates.role === ROLES.ADMIN && !config.isAllowedAdminEmail(targetEmail)) {
        throw new AppError(
          'Admin role is restricted to emails listed in ADMIN_EMAILS in .env.',
          403,
          'ADMIN_EMAIL_NOT_IN_ENV'
        );
      }
    }
    patch.role = updates.role;
    if (updates.role === ROLES.ADMIN || updates.role === ROLES.SUPER_ADMIN) {
      patch.collegeId = null;
    }
  }

  if (updates.collegeId !== undefined || updates.customCollegeName !== undefined) {
    const nextRole = patch.role || doc.role;
    if (!ADMIN_ROLES.includes(nextRole)) {
      const ref = String(updates.collegeId || '').trim();
      const typedCustom = String(updates.customCollegeName || '').replace(/\s+/g, ' ').trim();
      const colleges = await getAllLookupColleges(actingUser);
      if (ref === '__OTHER__' || (!ref && typedCustom)) {
        const { college } = await resolveOrCreateCustomCollege(
          typedCustom,
          colleges,
          actingUser?.email || ''
        );
        patch.collegeId = college.id;
        patch.customCollegeName = college.name;
      } else {
        if (!ref) {
          throw new AppError(
            `Please select an institution for ${nextRole} access.`,
            400,
            'COLLEGE_REQUIRED'
          );
        }
        const resolved = resolveCollegeFromList(ref, colleges);
        if (!resolved) {
          throw new AppError('Selected college was not found.', 404, 'COLLEGE_NOT_FOUND');
        }
        patch.collegeId = resolved.id;
        patch.customCollegeName = resolved.name || '';
      }
    }
  } else if (patch.role && !ADMIN_ROLES.includes(patch.role) && !doc.collegeId) {
    throw new AppError(
      `Please select an institution when assigning the ${patch.role} role.`,
      400,
      'COLLEGE_REQUIRED'
    );
  }

  if (updates.designation !== undefined) {
    patch.designation = String(updates.designation || '').trim() || patch.role || doc.designation;
  }

  if (updates.isActive !== undefined) {
    if (isSelf && updates.isActive === false) {
      throw new AppError('You cannot disable your own active account.', 400, 'SELF_ACTION_BLOCKED');
    }
    patch.isActive = Boolean(updates.isActive);
    patch.accessRemovedAt = patch.isActive ? null : new Date();
  }

  if (updates.accountActivated !== undefined) {
    patch.accountActivated = Boolean(updates.accountActivated);
  }

  if (updates.reset2fa === true) {
    patch.totpEnabled = false;
    patch.totpSecret = '';
  }

  await usersCol.updateOne({ email: targetEmail }, { $set: patch });

  if (patch.isActive === false) {
    const sessionsCol = await getDashboardCollection('user_sessions');
    const sessions = await sessionsCol.find({ email: targetEmail }).toArray();
    for (const s of sessions) {
      if (s.sessionId) {
        await sessionsCol.deleteOne({ sessionId: s.sessionId });
      }
    }
  }

  await refreshUsersCache();

  const updated = await usersCol.findOne({ email: targetEmail });
  const colleges = await getAllLookupColleges();
  const collegesById = new Map(colleges.map((c) => [c.id, c]));
  return formatUserAccount(updated, collegesById, colleges);
}

module.exports = {
  hashInvitationToken,
  listManagedUsers,
  addSingleMail,
  addBulkMails,
  deleteMails,
  sendInvitations,
  setUserAccess,
  superAdminUpdateUser
};
