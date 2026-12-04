const express = require('express');
const leaderboardController = require('../controllers/leaderboardController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, leaderboardController.getLeaderboard);
router.get('/top-three', requireAuth, leaderboardController.getTopThree);
router.get('/export', requireAuth, leaderboardController.exportLeaderboard);

module.exports = router;
