const express = require('express');
const { ADMIN_ROLES } = require('../config/constants');
const adminController = require('../controllers/adminController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(requireAuth, requireRoles(...ADMIN_ROLES));

router.get('/summary', adminController.getAdminSummary);
router.get('/colleges', adminController.getAdminColleges);
router.delete('/colleges/:id', adminController.deleteAdminCollege);
router.get('/users', adminController.getAdminUsers);
router.post('/users', adminController.registerPortalUser);

router.get('/mails', adminController.listMails);
router.post('/mails', adminController.addSingleMail);
router.post('/mails/bulk', adminController.addBulkMails);
router.delete('/mails', adminController.deleteMails);
router.post('/mails/send-invitation', adminController.sendInvitations);
router.patch('/mails/:id/access', adminController.setMailAccess);

module.exports = router;
