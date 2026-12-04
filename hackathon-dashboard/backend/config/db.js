const { MongoClient } = require('mongodb');
const config = require('./env');

/**
 * Manages the 3 MongoDB Atlas cluster connections:
 *  - cluster1, cluster2, cluster3 (Read-Only handles for hackathon data)
 *  - dashboard (`hackathon_dashboard` DB: Read/Write for Admins, OTP tokens, Active sessions;
 *    hosted on Cluster 1 by default unless DASHBOARD_MONGODB_URI is explicitly provided).
 */
const connections = {
  dashboard: { client: null, db: null, status: 'disconnected', ownsClient: false },
  cluster1: { client: null, db: null, status: 'disconnected', ownsClient: true },
  cluster2: { client: null, db: null, status: 'disconnected', ownsClient: true },
  cluster3: { client: null, db: null, status: 'disconnected', ownsClient: true }
};

const ALLOWED_READ_COLLECTION_METHODS = new Set([
  'find',
  'findOne',
  'countDocuments',
  'estimatedDocumentCount',
  'distinct',
  'indexes',
  'indexExists',
  'listIndexes'
]);

const ALLOWED_READ_DB_METHODS = new Set([
  'listCollections',
  'stats'
]);

function createReadOnlyError(clusterKey, operation) {
  const err = new Error(
    `Write operation "${operation}" is blocked on read-only external database "${clusterKey}".`
  );
  err.code = 'READ_ONLY_VIOLATION';
  err.statusCode = 403;
  return err;
}

function wrapReadOnlyCollection(rawCollection, clusterKey, collectionName) {
  if (!rawCollection) return rawCollection;
  return new Proxy(rawCollection, {
    get(target, prop) {
      if (prop === 'aggregate') {
        return (pipeline = [], options) => {
          const hasWriteStage = Array.isArray(pipeline)
            ? pipeline.some((stage) => stage && (stage.$out || stage.$merge))
            : false;
          if (hasWriteStage) {
            throw createReadOnlyError(clusterKey, `${collectionName}.aggregate($out/$merge)`);
          }
          return target.aggregate(pipeline, options);
        };
      }
      if (typeof prop === 'symbol' || prop === 'collectionName' || prop === 'dbName') {
        return Reflect.get(target, prop);
      }
      const value = Reflect.get(target, prop);
      if (typeof value !== 'function') {
        return value;
      }
      if (ALLOWED_READ_COLLECTION_METHODS.has(String(prop))) {
        return value.bind(target);
      }
      return () => {
        throw createReadOnlyError(clusterKey, `${collectionName}.${String(prop)}`);
      };
    }
  });
}

/**
 * Wraps a MongoDB Db handle so external data clusters only permit read operations.
 */
function wrapReadOnlyDb(rawDb, clusterKey) {
  if (!rawDb) return rawDb;
  return new Proxy(rawDb, {
    get(target, prop) {
      if (prop === 'collection') {
        return (name, options) =>
          wrapReadOnlyCollection(target.collection(name, options), clusterKey, name);
      }
      if (prop === 'command') {
        return (commandObj, options) => {
          const keys = commandObj && typeof commandObj === 'object' ? Object.keys(commandObj) : [];
          const isReadCmd =
            keys.length > 0 &&
            keys.every((k) => ['ping', 'hello', 'isMaster', 'ismaster', 'buildInfo'].includes(k));
          if (!isReadCmd) {
            throw createReadOnlyError(clusterKey, `command(${keys.join(',') || 'unknown'})`);
          }
          return target.command(commandObj, options);
        };
      }
      if (typeof prop === 'symbol' || prop === 'databaseName') {
        return Reflect.get(target, prop);
      }
      const value = Reflect.get(target, prop);
      if (typeof value !== 'function') {
        return value;
      }
      if (ALLOWED_READ_DB_METHODS.has(String(prop))) {
        return value.bind(target);
      }
      return () => {
        throw createReadOnlyError(clusterKey, `db.${String(prop)}`);
      };
    }
  });
}

function normalizeUriForCompare(uri) {
  return String(uri || '').trim().replace(/\/+$/, '');
}

function assertIsolatedDashboardUri() {
  if (!config.mongo.strictDashboardIsolation) {
    return;
  }
  const dashNorm = normalizeUriForCompare(config.mongo.dashboardUri);
  if (!dashNorm) {
    throw new Error(
      'STRICT_READ_ONLY_CLUSTERS is enabled: DASHBOARD_MONGODB_URI must be set to a separate writable auth database.'
    );
  }
  for (const cluster of config.mongo.clusters) {
    const extNorm = normalizeUriForCompare(cluster.uri);
    if (extNorm && extNorm === dashNorm) {
      throw new Error(
        `STRICT_READ_ONLY_CLUSTERS violation: DASHBOARD_MONGODB_URI cannot match read-only ${cluster.key} URI.`
      );
    }
  }
}

let initPromise = null;

function buildClientOptions({ readOnly = true } = {}) {
  const opts = {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
    socketTimeoutMS: 20000
  };
  if (readOnly) {
    opts.readPreference = 'secondaryPreferred';
  }
  return opts;
}

async function connectSingleCluster(key, uri, dbName, { readOnly = true, enforceReadOnlyProxy = false } = {}) {
  if (!uri) {
    connections[key].status = 'unconfigured';
    return null;
  }

  const client = new MongoClient(uri, buildClientOptions({ readOnly }));
  client.on('error', (err) => {
    console.warn(`[MongoDB:${key}] Client warning:`, err?.message || err);
  });
  await client.connect();
  const rawDb = client.db(
    dbName,
    readOnly ? { readPreference: 'secondaryPreferred' } : undefined
  );
  await rawDb.command({ ping: 1 });

  const dbHandle = enforceReadOnlyProxy ? wrapReadOnlyDb(rawDb, key) : rawDb;
  connections[key] = {
    client,
    db: dbHandle,
    status: 'connected',
    ownsClient: true
  };
  return dbHandle;
}

async function ensureDashboardIndexes(dashboardDb) {
  if (!dashboardDb) return;
  await Promise.all([
    dashboardDb
      .collection('otp_tokens')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    dashboardDb
      .collection('otp_tokens')
      .createIndex({ email: 1 }, { unique: true }),
    dashboardDb
      .collection('user_sessions')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    dashboardDb
      .collection('user_sessions')
      .createIndex({ sessionId: 1 }, { unique: true }),
    dashboardDb
      .collection('users')
      .createIndex({ email: 1 }, { unique: true }),
    dashboardDb
      .collection('users')
      .createIndex({ collegeId: 1 }),
    dashboardDb
      .collection('login_logs')
      .createIndex({ email: 1 }),
    dashboardDb
      .collection('login_logs')
      .createIndex({ loggedInAt: -1 }),
    dashboardDb
      .collection('registration_requests')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    dashboardDb
      .collection('registration_requests')
      .createIndex({ email: 1 }, { unique: true }),
    dashboardDb
      .collection('custom_colleges')
      .createIndex({ id: 1 }, { unique: true }),
    dashboardDb
      .collection('login_2fa_updates')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    dashboardDb
      .collection('login_2fa_updates')
      .createIndex({ email: 1 }, { unique: true })
  ]);
}

async function connectAllClusters() {
  if (config.dataSource !== 'mongodb') {
    return connections;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    assertIsolatedDashboardUri();

    const enforceProxy = config.mongo.externalReadOnly !== false;
    const clusterTargets = config.mongo.clusters.map((c) => ({
      key: c.key,
      uri: c.uri,
      dbName: c.dbName,
      // Cluster 1's client stays read/write capable only when explicitly sharing URI in legacy mode
      readOnly:
        config.mongo.strictDashboardIsolation ||
        !(c.key === 'cluster1' && config.mongo.dashboardUri === c.uri)
    }));

    const results = await Promise.allSettled(
      clusterTargets.map((target) =>
        connectSingleCluster(target.key, target.uri, target.dbName, {
          readOnly: target.readOnly,
          enforceReadOnlyProxy: enforceProxy
        })
      )
    );

    results.forEach((res, idx) => {
      const { key } = clusterTargets[idx];
      if (res.status === 'rejected') {
        connections[key].status = 'error';
        console.error(`[MongoDB:${key}] Connection failed:`, res.reason?.message || res.reason);
      } else if (connections[key].status === 'connected') {
        console.log(`[MongoDB:${key}] Connected cleanly (read-only).`);
      }
    });

    // Ensure Cluster 1 read-only db handle prefers secondaries and stays read-only proxied
    if (connections.cluster1.client && connections.cluster1.db) {
      const c1ReadDb = connections.cluster1.client.db(config.mongo.clusters[0].dbName, {
        readPreference: 'secondaryPreferred'
      });
      connections.cluster1.db = enforceProxy ? wrapReadOnlyDb(c1ReadDb, 'cluster1') : c1ReadDb;
    }

    // Bind dashboard DB to separate DASHBOARD_MONGODB_URI (or Cluster 1 only in legacy mode)
    const cluster1Uri = config.mongo.clusters[0]?.uri;
    if (!config.mongo.dashboardUri) {
      connections.dashboard.status = 'unconfigured';
    } else if (
      !config.mongo.strictDashboardIsolation &&
      config.mongo.dashboardUri === cluster1Uri &&
      connections.cluster1.client
    ) {
      console.warn(
        '[MongoDB:dashboard] Sharing Cluster 1 URI in legacy mode. Set DASHBOARD_MONGODB_URI + STRICT_READ_ONLY_CLUSTERS=true for strict 4-DB isolation.'
      );
      const dashDb = connections.cluster1.client.db(config.mongo.dashboardDbName);
      await dashDb.command({ ping: 1 });
      connections.dashboard = {
        client: connections.cluster1.client,
        db: dashDb,
        status: 'connected',
        ownsClient: false
      };
      console.log(`[MongoDB:dashboard] Connected on Cluster 1 (${config.mongo.dashboardDbName}).`);
    } else if (
      !config.mongo.strictDashboardIsolation &&
      config.mongo.dashboardUri === cluster1Uri &&
      !connections.cluster1.client
    ) {
      connections.dashboard.status = connections.cluster1.status;
    } else {
      try {
        await connectSingleCluster(
          'dashboard',
          config.mongo.dashboardUri,
          config.mongo.dashboardDbName,
          { readOnly: false, enforceReadOnlyProxy: false }
        );
        console.log('[MongoDB:dashboard] Connected cleanly (auth/credentials DB).');
      } catch (err) {
        connections.dashboard.status = 'error';
        console.error('[MongoDB:dashboard] Connection failed:', err?.message || err);
      }
    }

    if (connections.dashboard.db) {
      await ensureDashboardIndexes(connections.dashboard.db);
    }

    return connections;
  })();

  return initPromise;
}

async function getDb(key) {
  if (config.dataSource !== 'mongodb') {
    return null;
  }
  await connectAllClusters();
  return connections[key]?.db || null;
}

async function getExternalDbs() {
  if (config.dataSource !== 'mongodb') {
    return [];
  }
  await connectAllClusters();
  return ['cluster1', 'cluster2', 'cluster3']
    .map((key) => ({ key, db: connections[key]?.db || null }))
    .filter((entry) => Boolean(entry.db));
}

let reconnectPromise = null;

async function reconnectFailedClusters() {
  if (config.dataSource !== 'mongodb') return;
  if (!initPromise) {
    await connectAllClusters();
    return;
  }
  await initPromise;

  const failedClusters = config.mongo.clusters.filter(
    (c) => c.uri && (connections[c.key]?.status === 'error' || connections[c.key]?.status === 'disconnected')
  );
  const dashboardNeedsReconnect =
    Boolean(config.mongo.dashboardUri) &&
    (connections.dashboard.status === 'error' || connections.dashboard.status === 'disconnected');

  if (failedClusters.length === 0 && !dashboardNeedsReconnect) return;
  if (reconnectPromise) {
    await reconnectPromise;
    return;
  }

  reconnectPromise = (async () => {
    const enforceProxy = config.mongo.externalReadOnly !== false;
    await Promise.allSettled(
      failedClusters.map(async (c) => {
        const readOnly =
          config.mongo.strictDashboardIsolation ||
          !(c.key === 'cluster1' && config.mongo.dashboardUri === c.uri);
        try {
          if (connections[c.key]?.client && connections[c.key]?.ownsClient) {
            await connections[c.key].client.close().catch(() => {});
          }
          await connectSingleCluster(c.key, c.uri, c.dbName, {
            readOnly,
            enforceReadOnlyProxy: enforceProxy
          });
          console.log(`[MongoDB:${c.key}] Reconnected cleanly (read-only).`);
        } catch (err) {
          connections[c.key].status = 'error';
          console.warn(`[MongoDB:${c.key}] Reconnect failed:`, err?.message || err);
        }
      })
    );

    if (dashboardNeedsReconnect) {
      const cluster1Uri = config.mongo.clusters[0]?.uri;
      if (
        !config.mongo.strictDashboardIsolation &&
        config.mongo.dashboardUri === cluster1Uri &&
        connections.cluster1.client
      ) {
        try {
          const dashDb = connections.cluster1.client.db(config.mongo.dashboardDbName);
          await dashDb.command({ ping: 1 });
          connections.dashboard = {
            client: connections.cluster1.client,
            db: dashDb,
            status: 'connected',
            ownsClient: false
          };
          await ensureDashboardIndexes(dashDb);
        } catch (err) {
          connections.dashboard.status = 'error';
          console.warn('[MongoDB:dashboard] Reconnect failed:', err?.message || err);
        }
      } else {
        try {
          if (connections.dashboard?.client && connections.dashboard?.ownsClient) {
            await connections.dashboard.client.close().catch(() => {});
          }
          await connectSingleCluster(
            'dashboard',
            config.mongo.dashboardUri,
            config.mongo.dashboardDbName,
            { readOnly: false, enforceReadOnlyProxy: false }
          );
          if (connections.dashboard.db) {
            await ensureDashboardIndexes(connections.dashboard.db);
          }
          console.log('[MongoDB:dashboard] Reconnected cleanly (auth/credentials DB).');
        } catch (err) {
          connections.dashboard.status = 'error';
          console.warn('[MongoDB:dashboard] Reconnect failed:', err?.message || err);
        }
      }
    }
  })().finally(() => {
    reconnectPromise = null;
  });

  await reconnectPromise;
}

function getClusterHealth() {
  return {
    dashboard: connections.dashboard.status,
    cluster1: connections.cluster1.status,
    cluster2: connections.cluster2.status,
    cluster3: connections.cluster3.status
  };
}

async function closeAllClusters() {
  const keys = ['dashboard', 'cluster1', 'cluster2', 'cluster3'];
  await Promise.all(
    keys.map(async (key) => {
      if (connections[key].client && connections[key].ownsClient) {
        await connections[key].client.close();
      }
      connections[key] = { client: null, db: null, status: 'disconnected', ownsClient: true };
    })
  );
  initPromise = null;
}

module.exports = {
  connectAllClusters,
  reconnectFailedClusters,
  getDb,
  getExternalDbs,
  getClusterHealth,
  closeAllClusters,
  wrapReadOnlyDb,
  wrapReadOnlyCollection
};
