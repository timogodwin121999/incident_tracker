import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pino from 'pino';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logDirectory = path.resolve(__dirname, '../../logs');
if (!fs.existsSync(logDirectory)) {
  fs.mkdirSync(logDirectory, { recursive: true });
}

const logFilePath = path.join(logDirectory, 'app.log');

// Pino logger writing to both file (for Filebeat) and stdout
const pinoInstance = pino(
  {
    level: process.env.LOG_LEVEL || 'trace',
    messageKey: 'message',
    timestamp: () => `,"@timestamp":"${new Date().toISOString()}"`,
    formatters: {
      level(label) {
        return { 'log.level': label };
      },
      bindings() {
        return { 'service.name': 'user-management-api' };
      },
    },
  },
  pino.multistream([
    { stream: pino.destination({ dest: logFilePath, sync: true, mkdir: true }), level: 'trace' },
    { stream: pino.destination({ dest: 1, sync: true }), level: 'trace' },
  ])
);

function formatPayload(correlationId, error = null) {
  const payload = {
    'request.id': correlationId || 'N/A',
  };
  if (error) {
    payload.error = {
      message: error.message,
      stack: error.stack,
    };
  }
  return payload;
}

export const logger = {
  info(message, correlationId) {
    pinoInstance.info(formatPayload(correlationId), message);
  },
  trace(message, correlationId) {
    pinoInstance.trace(formatPayload(correlationId), message);
  },
  debug(message, correlationId) {
    pinoInstance.debug(formatPayload(correlationId), message);
  },
  warn(message, correlationId) {
    pinoInstance.warn(formatPayload(correlationId), message);
  },
  error(message, correlationId, error = null) {
    pinoInstance.error(formatPayload(correlationId, error), message);
  },
};

export default logger;
