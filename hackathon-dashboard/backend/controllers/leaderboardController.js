const rankingService = require('../services/rankingService');
const { parsePagination } = require('../utils/validationUtils');
const { AppError, sendSuccess } = require('../utils/responseUtils');
const { buildCsvBuffer, buildXlsxBuffer } = require('../utils/exportUtils');

async function getLeaderboard(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query, 10, 500);
    const data = await rankingService.getLeaderboard({
      search: req.query.search || '',
      district: req.query.district || '',
      performance: req.query.performance || '',
      sortBy: req.query.sortBy || 'rank',
      sortOrder: req.query.sortOrder || 'asc',
      page,
      limit,
      loggedInCollegeId: req.user.collegeId || null,
      scopeOrUser: req.user
    });
    return sendSuccess(res, data, 'Leaderboard retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function getTopThree(req, res, next) {
  try {
    const topThree = await rankingService.getTopThree(req.user);
    return sendSuccess(res, { items: topThree }, 'Top three colleges retrieved.');
  } catch (err) {
    return next(err);
  }
}

async function exportLeaderboard(req, res, next) {
  try {
    const format = String(req.query.format || 'xlsx').trim().toLowerCase();
    if (format !== 'csv' && format !== 'xlsx') {
      throw new AppError('Unsupported export format. Use "csv" or "xlsx".', 400, 'INVALID_FORMAT');
    }

    const items = await rankingService.getExportRankings(
      {
        search: req.query.search || '',
        district: req.query.district || '',
        performance: req.query.performance || '',
        sortBy: req.query.sortBy || 'rank',
        sortOrder: req.query.sortOrder || 'asc'
      },
      req.user
    );

    const headers = [
      'Rank',
      'College Name',
      'Code',
      'Location',
      'Total Registrations',
      'Completed Registrations',
      'Pending'
    ];

    const rows = items.map((item) => {
      const totalRegs = item.totalRegistrations ?? 0;
      const submittedRegs = item.submittedRegistrations ?? totalRegs;
      const pendingCount = item.pendingTotal ?? Math.max(0, submittedRegs - totalRegs);
      const verifiedCount = item.completedCount ?? totalRegs;
      return [
        item.rank,
        item.collegeName,
        item.code,
        item.district || (item.city && item.city !== '—' ? `${item.city}, ${item.state}` : 'Unknown'),
        submittedRegs,
        verifiedCount,
        pendingCount
      ];
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const csvBuf = buildCsvBuffer(headers, rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="institutional-rank-table-${dateTag}.csv"`
      );
      return res.send(csvBuf);
    }

    const xlsxBuf = buildXlsxBuffer(
      'Institutional Rank Table',
      headers,
      rows,
      [8, 46, 12, 28, 22, 24, 12]
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="institutional-rank-table-${dateTag}.xlsx"`
    );
    return res.send(xlsxBuf);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getLeaderboard,
  getTopThree,
  exportLeaderboard
};
