const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const config = require('./config/env');
const db = require('./config/db');
const apiRoutes = require('./routes');
const { keepAlive } = require('./keepAlive');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.set('etag', false);

  app.get('/health', (req, res) => res.status(200).send('ok'));

  const normalizeOrigin = (val) => String(val || '').trim().replace(/\/+$/, '');
  const allowedOrigins = Array.from(
    new Set(
      [
        ...String(config.frontendUrl || '').split(','),
        ...String(process.env.FRONTEND_URLS || '').split(','),
        `http://localhost:${config.frontendPort}`,
        `http://127.0.0.1:${config.frontendPort}`
      ]
        .map(normalizeOrigin)
        .filter(Boolean)
    )
  );

  app.use(
    cors({
      origin(origin, callback) {
        const cleanOrigin = normalizeOrigin(origin);
        if (!cleanOrigin || allowedOrigins.includes(cleanOrigin)) {
          return callback(null, true);
        }
        if (
          config.nodeEnv !== 'production' &&
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cleanOrigin)
        ) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} is not allowed by CORS policy.`));
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  app.get('/', (req, res) => {
    res.json({
      success: true,
      message: 'Hackathon College Registration Management Dashboard API (Stage 1)',
      healthEndpoint: '/api/health'
    });
  });

  app.use('/api', apiRoutes);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

async function startServer(port = config.port) {
  if (config.dataSource === 'mongodb') {
    await db.connectAllClusters();
    const dataStore = require('./services/dataStore');
    if (typeof dataStore.warmUp === 'function') {
      dataStore.warmUp().catch((err) => {
        console.warn('[Startup Warmup] Snapshot warm-up deferred:', err?.message || err);
      });
    }
  }
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      console.log(
        `[Backend Server] Running at http://localhost:${port} (${config.nodeEnv} mode | dataSource=${config.dataSource})`
      );
      keepAlive();
      resolve(server);
    });
    // Prevent 5s default Node keepAliveTimeout race with browser connection reuse (ERR_CONNECTION_RESET)
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(
          `[Backend Server] Port ${port} is already in use by an older server process. Stop the old process and restart.`
        );
      }
      reject(err);
    });
  });
}

if (require.main === module) {
  process.on('unhandledRejection', (reason) => {
    console.error('[Backend Server] Unhandled promise rejection:', reason);
  });
  startServer().catch((err) => {
    console.error('[Backend Server] Failed to start:', err);
    process.exit(1);
  });
}

module.exports = {
  app,
  createApp,
  startServer
};
