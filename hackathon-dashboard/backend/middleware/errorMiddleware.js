const config = require('../config/env');
const { sendError } = require('../utils/responseUtils');

function notFoundHandler(req, res) {
  return sendError(res, `API endpoint not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND');
}

function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || 500;
  const code = err.code || (statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR');
  const message =
    statusCode === 500 && config.nodeEnv === 'production'
      ? 'An unexpected server error occurred.'
      : err.message || 'An unexpected error occurred.';

  if (statusCode >= 500) {
    console.error('[Server Error]', err);
  }

  return sendError(res, message, statusCode, code, err.details || null);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
