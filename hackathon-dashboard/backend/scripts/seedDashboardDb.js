const config = require('../config/env');
const db = require('../config/db');

async function ensureCollection(database, name) {
  const existing = await database.listCollections({ name }).toArray();
  if (existing.length === 0) {
    await database.createCollection(name);
    console.log(`[Seed] Created collection ${database.databaseName}.${name}`);
  }
  return database.collection(name);
}

async function seedDashboardDatabase() {
  if (!config.mongo.dashboardUri) {
    console.error('[Seed] Missing DASHBOARD_MONGODB_URI in backend/.env. Configure your writable auth DB URI first.');
    process.exitCode = 1;
    return;
  }

  const prevMode = config.dataSource;
  config.dataSource = 'mongodb';

  try {
    await db.connectAllClusters();
    const dashboardDb = await db.getDb('dashboard');
    if (!dashboardDb) {
      throw new Error('Could not connect to dashboard database.');
    }

    // Initialize only the dedicated writable auth/credentials database (never external read-only clusters)
    const dashboardCollections = [
      'users',
      'otp_tokens',
      'user_sessions',
      'login_logs',
      'registration_requests',
      'custom_colleges',
      'login_2fa_updates'
    ];
    for (const colName of dashboardCollections) {
      await ensureCollection(dashboardDb, colName);
    }

    await Promise.all([
      dashboardDb.collection('otp_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      dashboardDb.collection('otp_tokens').createIndex({ email: 1 }, { unique: true }),
      dashboardDb.collection('user_sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      dashboardDb.collection('user_sessions').createIndex({ sessionId: 1 }, { unique: true }),
      dashboardDb.collection('users').createIndex({ email: 1 }, { unique: true }),
      dashboardDb.collection('users').createIndex({ collegeId: 1 }),
      dashboardDb.collection('login_logs').createIndex({ email: 1 }),
      dashboardDb.collection('login_logs').createIndex({ loggedInAt: -1 }),
      dashboardDb.collection('registration_requests').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      dashboardDb.collection('registration_requests').createIndex({ email: 1 }, { unique: true }),
      dashboardDb.collection('custom_colleges').createIndex({ id: 1 }, { unique: true }),
      dashboardDb.collection('login_2fa_updates').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      dashboardDb.collection('login_2fa_updates').createIndex({ email: 1 }, { unique: true })
    ]);

    console.log(
      `[Seed] Initialized ${dashboardCollections.length} auth collections & indexes in ${dashboardDb.databaseName}.`
    );
  } finally {
    config.dataSource = prevMode;
    await db.closeAllClusters();
  }
}

if (require.main === module) {
  seedDashboardDatabase().catch((err) => {
    console.error('[Seed] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = { seedDashboardDatabase };
