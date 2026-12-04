const express = require('express');
const config = require('../config/env');
const db = require('../config/db');
const dataStore = require('../services/dataStore');
const { trafficGuardMiddleware } = require('../middleware/trafficGuardMiddleware');
const authRoutes = require('./authRoutes');
const dashboardRoutes = require('./dashboardRoutes');
const leaderboardRoutes = require('./leaderboardRoutes');
const studentRoutes = require('./studentRoutes');
const collegeRoutes = require('./collegeRoutes');
const adminRoutes = require('./adminRoutes');
const superAdminRoutes = require('./superAdminRoutes');
const { sendSuccess } = require('../utils/responseUtils');

const router = express.Router();
let lastForcedRefreshAt = 0;

router.get('/health', (req, res) => {
  return sendSuccess(
    res,
    {
      status: 'healthy',
      stage: 'MongoDB Multi-Cluster Mode',
      dataSource: config.dataSource,
      clusters: db.getClusterHealth(),
      traffic: trafficGuardMiddleware.getStats(),
      timestamp: new Date().toISOString()
    },
    'Backend API is operational.'
  );
});

router.use(trafficGuardMiddleware);

router.use(async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    if (req.query.refresh === '1' && typeof dataStore.refresh === 'function') {
      const cooldownMs = Math.max(0, Number(config.trafficGuard?.refreshCooldownMs) || 0);
      const now = Date.now();
      if (now - lastForcedRefreshAt >= cooldownMs) {
        lastForcedRefreshAt = now;
        await dataStore.refresh();
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
});

router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/leaderboard', leaderboardRoutes);
router.use('/students', studentRoutes);
router.use('/colleges', collegeRoutes);
router.use('/admin', adminRoutes);
router.use('/super-admin', superAdminRoutes);

module.exports = router;
