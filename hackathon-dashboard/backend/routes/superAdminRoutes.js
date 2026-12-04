const express = require('express');
const { ROLES } = require('../config/constants');
const superAdminController = require('../controllers/superAdminController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(requireAuth, requireRoles(ROLES.SUPER_ADMIN));

router.get('/users', superAdminController.listUsers);
router.patch('/users/:id', superAdminController.updateUser);
router.delete('/users/:id', superAdminController.deleteUser);
router.delete('/users', superAdminController.bulkDeleteUsers);

module.exports = router;
