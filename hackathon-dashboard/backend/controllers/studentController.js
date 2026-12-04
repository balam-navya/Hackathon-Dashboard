const studentService = require('../services/studentService');
const { parsePagination } = require('../utils/validationUtils');
const { sendSuccess } = require('../utils/responseUtils');

async function listStudents(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query, 10, 100);
    const data = await studentService.listStudents({
      user: req.user,
      query: {
        ...req.query,
        page,
        limit
      }
    });
    return sendSuccess(res, data, 'Students retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function getStudentById(req, res, next) {
  try {
    const data = await studentService.getStudentById({
      user: req.user,
      studentId: req.params.id
    });
    return sendSuccess(res, data, 'Student details retrieved.');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listStudents,
  getStudentById
};
