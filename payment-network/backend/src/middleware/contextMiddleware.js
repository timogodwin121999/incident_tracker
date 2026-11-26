import { isFaultActive, isProduction } from '../utils/faultInjector.js';
import { logger, getAppName } from '../config/logger.js';

const FILE_NAME = 'contextMiddleware.js';

/**
 * Context & Authentication Simulation Middleware
 *
 * Attaches verified tenant and user context to incoming requests.
 * In development, supports the 'middleware-corrupt-context' fault simulation
 * to test downstream cascade resilience without throwing in middleware.
 */
export function contextMiddleware(req, res, next) {
  const appName = req.appName || getAppName();
  const correlationId = req.correlationId || 'N/A';

  // Standard safe context
  const defaultContext = {
    tenantId: 'tenant-enterprise-01',
    user: {
      id: 101,
      email: 'service-operator@company.org',
      role: 'admin',
    },
    clientIp: req.ip || '127.0.0.1',
    initiatedAt: Date.now(),
  };

  // Check for Scenario 2: Silent Middleware Mutation
  if (!isProduction() && isFaultActive(req, 'middleware-corrupt-context')) {
    logger.warn(
      `${appName} :: ${FILE_NAME} :: contextMiddleware :: [SIMULATION] Silently corrupting request security context for downstream crash test`,
      correlationId
    );
    // Silent mutation: context stripped without throwing
    req.context = null;
    req.user = undefined;
    return next();
  }

  // Normal attach
  req.context = defaultContext;
  req.user = defaultContext.user;

  next();
}

export default contextMiddleware;
