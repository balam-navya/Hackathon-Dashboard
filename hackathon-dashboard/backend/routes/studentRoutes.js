const express = require('express');
const studentController = require('../controllers/studentController');
const { ADMIN_ROLES } = require('../config/constants');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.get('/', requireAuth, requireRoles(...ADMIN_ROLES), studentController.listStudents);
router.get('/:id', requireAuth, requireRoles(...ADMIN_ROLES), studentController.getStudentById);

module.exports = router;
