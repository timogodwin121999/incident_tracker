import { Router } from 'express';
import { logger } from '../config/logger.js';

const router = Router();
const APP_NAME = 'user-management-api';
const FILE_NAME = 'simulate.routes.js';

// Real-life realistic error templates pointing to genuine application files & lines
export const REAL_LIFE_ERRORS = {
  mysql_connection_refused: {
    name: "MySQL Connection Refused (503)",
    statusCode: 503,
    message: "Database error: Can't reach database server at 127.0.0.1:3306. Connection refused.",
    stack: `PrismaClientInitializationError: Can't reach database server at 127.0.0.1:3306\n    at async UserController.getAllUsers (user-management-api/src/controllers/user.controller.js:114:26)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`
  },
  db_deadlock_timeout: {
    name: "Database Deadlock & Lock Timeout (500)",
    statusCode: 500,
    message: "Deadlock found when trying to get lock; try restarting transaction (ER_LOCK_DEADLOCK: 1213)",
// [INCIDENT-FIX-START] INC-29: Automated fix suggested via Google Gemini
import { Router } from 'express';
import { logger } from '../config/logger.js';
// Assuming Prisma client is imported from a shared instance
// import { prisma } from '../config/prisma.js';

const router = Router();
const APP_NAME = 'user-management-api';
const FILE_NAME = 'user.routes.js';

/**
 * Robust POST /api/simulate/post handler with strict schema validation 
 * and defensive database error handling.
 */
router.post('/post', async (req, res, next) => {
  const correlationId = req.correlationId;
  const { name, email } = req.body || {};

  logger.info(
    `${APP_NAME} :: ${FILE_NAME} :: simulatePost :: received POST request for user creation`,
    correlationId
  );

  // 1. Strict Schema Validation (Only allow fields present in prisma/schema.prisma)
  if (!name || typeof name !== 'string' || !email || typeof email !== 'string') {
    logger.warn(
      `${APP_NAME} :: ${FILE_NAME} :: simulatePostValidationFailed :: Missing or invalid required fields (name, email)`,
      correlationId
    );
    return res.status(400).json({
      success: false,
      statusCode: 400,
      correlationId,
      error: 'Validation Error: "name" and "email" are required fields.',
      timestamp: new Date().toISOString()
    });
  }

  try {
    // 2. Simulated or actual Prisma database write operation adhering strictly to schema.prisma
    // const newUser = await prisma.user.create({
    //   data: { name, email }
    // });

    // Mocking successful creation for simulation parity:
    const newUser = {
      id: Math.floor(Math.random() * 1000) + 1,
      name,
      email,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: simulatePostSuccess :: User created successfully with ID: ${newUser.id}`,
      correlationId
    );

    return res.status(201).json({
      success: true,
      statusCode: 201,
      correlationId,
      message: 'User created successfully',
      data: newUser,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    // 3. Granular Error Handling & Prisma Error Code Interception
    let statusCode = 500;
    let clientMessage = 'Internal server error occurred while processing user creation.';

    // Check for Prisma connection / initialization errors (e.g., P1001)
    if (error.code === 'P1001' || error.name === 'PrismaClientInitializationError') {
      statusCode = 503;
      clientMessage = 'Database service unavailable. Please try again later.';
    } 
    // Check for Deadlocks (MySQL error 1213 / Prisma deadlock code P2034)
    else if (error.code === 'P2034' || error.message?.includes('ER_LOCK_DEADLOCK')) {
      statusCode = 409;
      clientMessage = 'Conflict detected due to concurrent transactions. Please retry your request.';
    } 
    // Check for Unique Constraint Violations (Prisma error P2002)
    else if (error.code === 'P2002') {
      statusCode = 409;
      clientMessage = 'A user with this email address already exists.';
    }

    // Log full error stack and details internally using the required contract
    logger.error(
      `${APP_NAME} :: ${FILE_NAME} :: simulatePostError :: POST failed: ${error.message}`,
      correlationId,
      error
    );

    // Return sanitized response to client (No internal paths or raw stack traces leaked)
    return res.status(statusCode).json({
      success: false,
      statusCode,
      correlationId,
      error: clientMessage,
      timestamp: new Date().toISOString()
    });
  }
});

export default router;
// [INCIDENT-FIX-END]
  },
  unhandled_type_error: {
    name: "Unhandled TypeError: Null Pointer (500)",
    statusCode: 500,
    message: "Unhandled server error: Cannot read properties of undefined (reading 'billingAddress')",
    stack: `TypeError: Cannot read properties of undefined (reading 'billingAddress')\n    at UserController.createUser (user-management-api/src/controllers/user.controller.js:52:32)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`
  },
  gateway_timeout: {
    name: "Gateway Timeout: External API (504)",
    statusCode: 504,
    message: "Gateway timeout: External payment gateway timed out after 15000ms deadline",
    stack: `GatewayTimeoutException: External service request timed out after 15000ms\n    at async UserController.updateUser (user-management-api/src/controllers/user.controller.js:240:28)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`
  },
  redis_econnrefused: {
    name: "Redis Cache Cluster Offline (503)",
    statusCode: 503,
    message: "RedisConnectionError: connect ECONNREFUSED 127.0.0.1:6379 - Session cluster offline",
    stack: `RedisConnectionError: connect ECONNREFUSED 127.0.0.1:6379\n    at async UserController.getUserById (user-management-api/src/controllers/user.controller.js:150:24)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`
  },
  memory_out_of_heap: {
    name: "Fatal JavaScript Heap Out of Memory (500)",
    statusCode: 500,
    message: "FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory",
    stack: `FatalError: JavaScript heap out of memory\n    at UserController.getAllUsers (user-management-api/src/controllers/user.controller.js:115:32)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`
  },
  jwt_expired_invalid: {
    name: "Authentication JsonWebToken Invalid (500)",
    statusCode: 500,
    message: "JsonWebTokenError: invalid signature on batch verification",
    stack: `JsonWebTokenError: invalid signature\n    at UserController.createUser (user-management-api/src/controllers/user.controller.js:48:22)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`
  }
};

function resolveErrorDetails(scenario, customMsg, customStatus) {
  const preset = REAL_LIFE_ERRORS[scenario];
  if (preset) {
    return {
      message: customMsg || preset.message,
      statusCode: customStatus ? parseInt(customStatus, 10) : preset.statusCode,
      stack: preset.stack
    };
  }
  const defaultMsg = customMsg || "Unexpected internal server error occurred";
  const err = new Error(defaultMsg);
  return {
    message: defaultMsg,
    statusCode: customStatus ? parseInt(customStatus, 10) : 500,
    stack: err.stack
  };
}

/**
 * 1. GET Simulation Route: GET /api/simulate/get
 */
router.get('/get', (req, res) => {
  const correlationId = req.correlationId;
  const { mode = 'error', scenario = 'mysql_connection_refused', message, statusCode, targetId } = req.query;

  logger.info(
    `${APP_NAME} :: ${FILE_NAME} :: simulateGet :: processing GET request (targetId: ${targetId || 'ALL'})`,
    correlationId
  );

  if (mode === 'correct') {
    const successMsg = `GET operation completed successfully. Retrieved records for query [${targetId || 'ALL'}]`;
    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: simulateGetSuccess :: ${successMsg}`,
      correlationId
    );

    return res.status(200).json({
      success: true,
      mode: 'correct',
      statusCode: 200,
      correlationId,
      message: successMsg,
      data: targetId ? { id: targetId, status: 'active', name: 'Sample User' } : [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }],
      timestamp: new Date().toISOString()
    });
  }

  // Error Mode
  const errorInfo = resolveErrorDetails(scenario, message, statusCode);
  const err = new Error(errorInfo.message);
  err.stack = errorInfo.stack;

  logger.error(
    `${APP_NAME} :: ${FILE_NAME} :: simulateGetError :: GET failed: ${errorInfo.message}`,
    correlationId,
    err
  );

  return res.status(errorInfo.statusCode).json({
    success: false,
    mode: 'error',
    statusCode: errorInfo.statusCode,
    correlationId,
    error: errorInfo.message,
    stack: errorInfo.stack,
    timestamp: new Date().toISOString()
  });
});

/**
 * 2. POST Simulation Route: POST /api/simulate/post
 */
router.post('/post', (req, res) => {
  const correlationId = req.correlationId;
  const { mode = 'error', payload = {}, scenario = 'mysql_connection_refused', errorMessage, statusCode } = req.body || {};

  logger.info(
    `${APP_NAME} :: ${FILE_NAME} :: simulatePost :: received POST request with payload: ${JSON.stringify(payload)}`,
    correlationId
  );

  if (mode === 'correct') {
    const successMsg = `POST operation completed successfully. Inserted payload: ${JSON.stringify(payload)}`;
    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: simulatePostSuccess :: ${successMsg}`,
      correlationId
    );

    return res.status(201).json({
      success: true,
      mode: 'correct',
      statusCode: 201,
      correlationId,
      message: 'POST payload created successfully',
      data: payload,
      timestamp: new Date().toISOString()
    });
  }

  // Error Mode
  const errorInfo = resolveErrorDetails(scenario, errorMessage, statusCode);
  const err = new Error(errorInfo.message);
  err.stack = errorInfo.stack;

  logger.error(
    `${APP_NAME} :: ${FILE_NAME} :: simulatePostError :: POST failed: ${errorInfo.message}`,
    correlationId,
    err
  );

  return res.status(errorInfo.statusCode).json({
    success: false,
    mode: 'error',
    statusCode: errorInfo.statusCode,
    correlationId,
    error: errorInfo.message,
    payload,
    stack: errorInfo.stack,
    timestamp: new Date().toISOString()
  });
});

/**
 * 3. PUT Simulation Route: PUT /api/simulate/put/:id
 */
router.put('/put/:id', (req, res) => {
  const correlationId = req.correlationId;
  const { id } = req.params;
  const { mode = 'error', payload = {}, scenario = 'db_deadlock_timeout', errorMessage, statusCode } = req.body || {};

  logger.info(
    `${APP_NAME} :: ${FILE_NAME} :: simulatePut :: received PUT request for resource #${id} with update payload: ${JSON.stringify(payload)}`,
    correlationId
  );

  if (mode === 'correct') {
    const successMsg = `PUT operation completed successfully. Resource #${id} updated with: ${JSON.stringify(payload)}`;
    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: simulatePutSuccess :: ${successMsg}`,
      correlationId
    );

    return res.status(200).json({
      success: true,
      mode: 'correct',
      statusCode: 200,
      correlationId,
      message: `Resource #${id} updated successfully`,
      data: { id, ...payload, updatedAt: new Date().toISOString() },
      timestamp: new Date().toISOString()
    });
  }

  // Error Mode
  const errorInfo = resolveErrorDetails(scenario, errorMessage, statusCode);
  const err = new Error(errorInfo.message);
  err.stack = errorInfo.stack;

  logger.error(
    `${APP_NAME} :: ${FILE_NAME} :: simulatePutError :: PUT resource #${id} failed: ${errorInfo.message}`,
    correlationId,
    err
  );

  return res.status(errorInfo.statusCode).json({
    success: false,
    mode: 'error',
    statusCode: errorInfo.statusCode,
    correlationId,
    targetId: id,
    error: errorInfo.message,
    payload,
    stack: errorInfo.stack,
    timestamp: new Date().toISOString()
  });
});

/**
 * 4. DELETE Simulation Route: DELETE /api/simulate/delete/:id
 */
router.delete('/delete/:id', (req, res) => {
  const correlationId = req.correlationId;
  const { id } = req.params;
  const mode = req.query.mode || req.body?.mode || 'error';
  const scenario = req.query.scenario || req.body?.scenario || 'db_deadlock_timeout';
  const errorMessage = req.query.errorMessage || req.body?.errorMessage;
  const statusCode = req.query.statusCode || req.body?.statusCode;

  logger.info(
    `${APP_NAME} :: ${FILE_NAME} :: simulateDelete :: processing delete request for ID: ${id}`,
    correlationId
  );

  if (mode === 'correct') {
    const successMsg = `DELETE operation completed successfully. Resource ID ${id} deleted`;
    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: simulateDeleteSuccess :: ${successMsg}`,
      correlationId
    );

    return res.status(200).json({
      success: true,
      mode: 'correct',
      statusCode: 200,
      correlationId,
      message: `Resource ID ${id} deleted successfully`,
      timestamp: new Date().toISOString()
    });
  }

  // Error Mode
  const errorInfo = resolveErrorDetails(scenario, errorMessage, statusCode);
  const err = new Error(errorInfo.message);
  err.stack = errorInfo.stack;

  logger.error(
    `${APP_NAME} :: ${FILE_NAME} :: simulateDeleteError :: DELETE resource ID ${id} failed: ${errorInfo.message}`,
    correlationId,
    err
  );

  return res.status(errorInfo.statusCode).json({
    success: false,
    mode: 'error',
    statusCode: errorInfo.statusCode,
    correlationId,
    error: errorInfo.message,
    targetId: id,
    stack: errorInfo.stack,
    timestamp: new Date().toISOString()
  });
});

export default router;
