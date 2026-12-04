const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');
const {
  validateSendOtp,
  validateVerifyOtp,
  validateVerify2fa
} = require('../middleware/validateMiddleware');

const router = express.Router();

router.get('/colleges', authController.getRegistrationColleges);
router.get('/invite', authController.getInviteDetails);
router.post('/send-otp', validateSendOtp, authController.sendOtp);
router.post('/verify-otp', validateVerifyOtp, authController.verifyOtp);
router.post('/login/verify-email-otp', validateVerifyOtp, authController.loginVerifyEmailOtp);
router.post('/login/confirm-2fa', validateVerify2fa, authController.loginConfirm2fa);
router.post('/register/send-otp', validateSendOtp, authController.registerSendOtp);
router.post('/register/verify-otp', validateVerifyOtp, authController.registerVerifyOtp);
router.post('/register/verify-2fa', validateVerify2fa, authController.registerVerify2fa);
router.post('/demo-login', authController.demoLogin);
router.post('/logout', authController.logout);
router.get('/session', authController.getSession);
router.get('/me', requireAuth, authController.getMe);

module.exports = router;
