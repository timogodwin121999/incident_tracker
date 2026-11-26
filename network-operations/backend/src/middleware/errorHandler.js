import { logger, getAppName } from '../config/logger.js';

const FILE_NAME = 'errorHandler.js';

export function errorHandler(err, req, res, next) {
  const appName = req?.appName || getAppName();
  const correlationId = req?.correlationId || 'N/A';
  const statusCode = err.statusCode || (typeof err.status === 'number' ? err.status : 500);
  const method = req?.method || '';
  const url = req?.originalUrl || req?.url || '';

  if (statusCode >= 500) {
    logger.error(
      `${appName} :: ${FILE_NAME} :: errorHandler :: ${method} ${url} server error: ${err.message}`,
      correlationId,
      err
    );
  } else {
    logger.warn(
      `${appName} :: ${FILE_NAME} :: errorHandler :: ${method} ${url} client error (${statusCode}): ${err.message}`,
      correlationId
    );
  }

  if (res.headersSent) {
    return next(err);
  }

  res.status(statusCode).json({
    success: false,
    error: err.message || 'Internal Server Error',
    correlationId,
  });
}

export default errorHandler;
