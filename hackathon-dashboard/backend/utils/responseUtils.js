class AppError extends Error {
  constructor(message, statusCode = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function sendSuccess(res, data, message = 'OK', statusCode = 200) {
  return res.status(statusCode).json({
    success: true,
    message,
    data
  });
}

function sendError(res, message, statusCode = 400, code = 'BAD_REQUEST', details = null) {
  const payload = {
    success: false,
    error: {
      code,
      message
    }
  };
  if (details !== null && details !== undefined) {
    payload.error.details = details;
  }
  return res.status(statusCode).json(payload);
}

module.exports = {
  AppError,
  sendSuccess,
  sendError
};
