import crypto from 'crypto';
import { logger, appContextStorage } from '../config/logger.js';

const DEFAULT_APP_NAME = process.env.SERVICE_NAME || 'network-operations';
const FILE_NAME = 'requestLogger.js';

export function requestLogger(req, res, next) {
  const startTime = Date.now();

  // Determine target application name (network-operations, payment-network, or any onboarded app)
  const rawAppName = req.headers['x-app-name'] || req.query?.app_name || DEFAULT_APP_NAME;
  const appName = String(rawAppName).trim().toLowerCase() || DEFAULT_APP_NAME;
  req.appName = appName;

  // Extract correlationId sent from frontend, or generate fallback
  const correlationId =
    req.headers['x-correlation-id'] ||
    req.headers['x-request-id'] ||
    crypto.randomUUID();

  req.correlationId = correlationId;
  res.setHeader('x-correlation-id', correlationId);
  res.setHeader('x-app-name', appName);

  appContextStorage.run({ appName }, () => {
    // Log incoming request
    logger.info(
      `${appName} :: ${FILE_NAME} :: requestReceived :: ${req.method} ${req.originalUrl || req.url}`,
      correlationId
    );

    res.on('finish', () => {
      const duration = Date.now() - startTime;
      appContextStorage.run({ appName }, () => {
        logger.info(
          `${appName} :: ${FILE_NAME} :: responseSent :: ${req.method} ${req.originalUrl || req.url} status ${res.statusCode} in ${duration}ms`,
          correlationId
        );
      });
    });

    next();
  });
}

export default requestLogger;
