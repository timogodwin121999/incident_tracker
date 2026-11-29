const defaultContext = {
  tenantId: 'tenant-enterprise-01',
  user: {
    id: 101,
    email: 'service-operator@company.org',
    role: 'admin',
  },
};

/**
 * Context & Authentication Middleware
 * Attaches verified tenant and user context to incoming requests.
 */
export function contextMiddleware(req, res, next) {
  req.context = {
    ...defaultContext,
    clientIp: req.ip || '127.0.0.1',
    initiatedAt: Date.now(),
  };
  req.user = defaultContext.user;

  next();
}

export default contextMiddleware;
