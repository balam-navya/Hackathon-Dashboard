const express = require('express');
const collegeController = require('../controllers/collegeController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, collegeController.listColleges);
router.get('/:id', requireAuth, collegeController.getCollegeById);

module.exports = router;
