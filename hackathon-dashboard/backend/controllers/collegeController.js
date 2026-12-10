const collegeService = require('../services/collegeService');
const { parsePagination } = require('../utils/validationUtils');
const { sendSuccess } = require('../utils/responseUtils');

async function listColleges(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query, 15, 500);
    const data = await collegeService.listColleges({
      search: req.query.search || '',
      district: req.query.district || '',
      performance: req.query.performance || '',
      sortBy: req.query.sortBy || 'rank',
      sortOrder: req.query.sortOrder || 'asc',
      page,
      limit,
      scopeOrUser: req.user
    });
    return sendSuccess(res, data, 'Colleges retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function getCollegeById(req, res, next) {
  try {
    const data = await collegeService.getCollegeById({
      user: req.user,
      collegeId: req.params.id
    });
    return sendSuccess(res, data, 'College profile retrieved.');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listColleges,
  getCollegeById
};
