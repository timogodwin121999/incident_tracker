import crypto from 'crypto';
import { logger } from '../config/logger.js';

const APP_NAME = 'sampleTestApplication';
const FILE_NAME = 'requestLogger.js';

export function requestLogger(req, res, next) {
  const startTime = Date.now();

  // Extract correlationId sent from frontend, or generate fallback
  const correlationId =
    req.headers['x-correlation-id'] ||
    req.headers['x-request-id'] ||
    crypto.randomUUID();

  req.correlationId = correlationId;
  res.setHeader('x-correlation-id', correlationId);

  // Log incoming request
  logger.info(
    `${APP_NAME} :: ${FILE_NAME} :: requestReceived :: ${req.method} ${req.originalUrl || req.url}`,
    correlationId
  );

  res.on('finish', () => {
    const duration = Date.now() - startTime;
    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: responseSent :: ${req.method} ${req.originalUrl || req.url} status ${res.statusCode} in ${duration}ms`,
      correlationId
    );
  });

  next();
}

export default requestLogger;
