const express = require('express');
const studentController = require('../controllers/studentController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, studentController.listStudents);
router.get('/:id', requireAuth, studentController.getStudentById);

module.exports = router;
