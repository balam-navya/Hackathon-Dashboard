const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  frontendPort: Number(process.env.FRONTEND_PORT) || 3000,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  sessionSecret: process.env.SESSION_SECRET || 'dev-stage1-session-secret-do-not-use-in-prod',
  otpPepper: process.env.OTP_PEPPER || 'dev-stage1-otp-pepper-do-not-use-in-prod',
  otpExpiryMs: Number(process.env.OTP_EXPIRY_MS) || 5 * 60 * 1000,
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,
  otpResendCooldownMs: Number(process.env.OTP_RESEND_COOLDOWN_MS) || 30 * 1000,
  sessionExpiryMs: Number(process.env.SESSION_EXPIRY_MS) || 2 * 60 * 60 * 1000,
  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.RESEND_FROM || ''
  },
  trafficGuard: {
    maxConcurrentRequests: Number(process.env.MAX_CONCURRENT_REQUESTS) || 4,
    queueDelayMs:
      process.env.QUEUE_DELAY_MS !== undefined ? Number(process.env.QUEUE_DELAY_MS) : 250,
    maxQueueLength: Number(process.env.MAX_QUEUE_LENGTH) || 60,
    refreshCooldownMs:
      process.env.REFRESH_COOLDOWN_MS !== undefined
        ? Number(process.env.REFRESH_COOLDOWN_MS)
        : 5000,
    emailPaceMs:
      process.env.EMAIL_PACE_MS !== undefined ? Number(process.env.EMAIL_PACE_MS) : 600
  },
  superAdminEmails: String(process.env.SUPER_ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  adminEmails: String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  strictEnvAdminAllowlist: process.env.STRICT_ENV_ADMIN_ALLOWLIST === 'true',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || ''
  },
  dataSource: (process.env.DATA_SOURCE || 'mongodb').toLowerCase(),
  mongo: {
    externalReadOnly: process.env.EXTERNAL_CLUSTERS_READ_ONLY !== 'false',
    strictDashboardIsolation: process.env.STRICT_READ_ONLY_CLUSTERS === 'true',
    curatedCollegesOnly: process.env.CURATED_COLLEGES_ONLY !== 'false',
    cluster2CollegesOnly: process.env.CLUSTER2_COLLEGES_ONLY !== 'false',
    dashboardUri:
      process.env.DASHBOARD_MONGODB_URI ||
      (process.env.STRICT_READ_ONLY_CLUSTERS === 'true'
        ? ''
        : process.env.CLUSTER_1_MONGODB_URI || process.env.MONGODB_URI || ''),
    dashboardDbName: process.env.DASHBOARD_DB_NAME || 'hackathon_dashboard',
    clusters: [
      {
        key: 'cluster1',
        uri: process.env.CLUSTER_1_MONGODB_URI || '',
        dbName: process.env.CLUSTER_1_DB_NAME || process.env.EXTERNAL_DB_NAME || 'spheronix_db',
        collections: {
          colleges: process.env.CLUSTER_1_COLLEGES_COLLECTION || '',
          students: process.env.CLUSTER_1_STUDENTS_COLLECTION || '',
          users: process.env.CLUSTER_1_USERS_COLLECTION || '',
          admins: process.env.CLUSTER_1_ADMINS_COLLECTION || '',
          registrations: process.env.CLUSTER_1_REGISTRATIONS_COLLECTION || '',
          individualRegistrations: process.env.CLUSTER_1_INDIVIDUAL_REGISTRATIONS_COLLECTION || '',
          nodalRegistrations: process.env.CLUSTER_1_NODAL_REGISTRATIONS_COLLECTION || ''
        }
      },
      {
        key: 'cluster2',
        uri: process.env.CLUSTER_2_MONGODB_URI || '',
        dbName: process.env.CLUSTER_2_DB_NAME || process.env.EXTERNAL_DB_NAME || 'spheronix_db',
        collections: {
          colleges: process.env.CLUSTER_2_COLLEGES_COLLECTION || '',
          students: process.env.CLUSTER_2_STUDENTS_COLLECTION || '',
          users: process.env.CLUSTER_2_USERS_COLLECTION || '',
          admins: process.env.CLUSTER_2_ADMINS_COLLECTION || '',
          registrations: process.env.CLUSTER_2_REGISTRATIONS_COLLECTION || '',
          individualRegistrations: process.env.CLUSTER_2_INDIVIDUAL_REGISTRATIONS_COLLECTION || '',
          nodalRegistrations: process.env.CLUSTER_2_NODAL_REGISTRATIONS_COLLECTION || ''
        }
      },
      {
        key: 'cluster3',
        uri: process.env.CLUSTER_3_MONGODB_URI || '',
        dbName: process.env.CLUSTER_3_DB_NAME || process.env.EXTERNAL_DB_NAME || 'spheronix_db',
        collections: {
          colleges: process.env.CLUSTER_3_COLLEGES_COLLECTION || '',
          students: process.env.CLUSTER_3_STUDENTS_COLLECTION || '',
          users: process.env.CLUSTER_3_USERS_COLLECTION || '',
          admins: process.env.CLUSTER_3_ADMINS_COLLECTION || '',
          registrations: process.env.CLUSTER_3_REGISTRATIONS_COLLECTION || '',
          individualRegistrations: process.env.CLUSTER_3_INDIVIDUAL_REGISTRATIONS_COLLECTION || '',
          nodalRegistrations: process.env.CLUSTER_3_NODAL_REGISTRATIONS_COLLECTION || ''
        }
      }
    ],
    collegesCollection: process.env.COLLEGES_COLLECTION || 'colleges',
    studentsCollection: process.env.STUDENTS_COLLECTION || 'students',
    usersCollection: process.env.USERS_COLLECTION || 'users',
    adminsCollection: process.env.ADMINS_COLLECTION || 'admins',
    registrationsCollection: process.env.REGISTRATIONS_COLLECTION || 'registrations',
    individualRegistrationsCollection:
      process.env.INDIVIDUAL_REGISTRATIONS_COLLECTION || 'individual_registrations',
    nodalRegistrationsCollection:
      process.env.NODAL_REGISTRATIONS_COLLECTION || 'nodal_registrations',
    teamsCollection: process.env.TEAMS_COLLECTION || 'teams',
    challengesCollection:
      process.env.HACKATHON_CHALLENGES_COLLECTION || 'hackathon_challenges',
    submissionsCollection: process.env.SUBMISSIONS_COLLECTION || 'submissions',
    settingsCollection: process.env.SETTINGS_COLLECTION || 'settings'
  },
  sessionCookieName: 'hd_session',
  isStrictAdminAllowlistEnabled() {
    return Boolean(
      this.strictEnvAdminAllowlist ||
        (this.superAdminEmails && this.superAdminEmails.length > 0) ||
        (this.adminEmails && this.adminEmails.length > 0)
    );
  },
  isAllowedSuperAdminEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    return Boolean(clean && this.superAdminEmails.includes(clean));
  },
  isAllowedAdminEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    return Boolean(
      clean && (this.adminEmails.includes(clean) || this.superAdminEmails.includes(clean))
    );
  }
};

module.exports = config;
