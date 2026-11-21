import prisma from '../config/database.js';
import { logger } from '../config/logger.js';

const APP_NAME = 'user-management-api';
const FILE_NAME = 'user.controller.js';

export const userController = {
  // 1. Create User (POST /api/users)
  async createUser(req, res, next) {
    const correlationId = req.correlationId;
    const mode = req.query.mode || req.body?.mode || (req.headers['x-simulate-error'] === 'true' ? 'error' : 'correct');

    try {
      logger.info(`${APP_NAME} :: ${FILE_NAME} :: createUser :: start user validation`, correlationId);
      logger.trace(`${APP_NAME} :: ${FILE_NAME} :: createUser :: payload: ${JSON.stringify(req.body)}`, correlationId);

      if (mode === 'error') {
        const errorMsg = req.body?.errorMessage || "Database error: Can't reach database server at 127.0.0.1:3306 while inserting user";
        const statusCode = parseInt(req.body?.statusCode || '503', 10);
        const err = new Error(errorMsg);
        err.stack = `PrismaClientInitializationError: ${errorMsg}\n    at async UserController.createUser (user-management-api/src/controllers/user.controller.js:20:20)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`;
        
        logger.error(
          `${APP_NAME} :: ${FILE_NAME} :: createUser :: failed to create user with payload: ${JSON.stringify(req.body)}`,
          correlationId,
          err
        );

        return res.status(statusCode).json({
          success: false,
          mode: 'error',
          error: errorMsg,
          correlationId,
          statusCode,
          payload: req.body,
        });
      }

      const { name, email } = req.body || {};

      if (!name || typeof name !== 'string' || !name.trim()) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: createUser :: missing name field`, correlationId);
        return res.status(400).json({ error: 'Name is required', correlationId });
      }

      if (!email || typeof email !== 'string' || !email.trim()) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: createUser :: missing email field`, correlationId);
        return res.status(400).json({ error: 'Email is required', correlationId });
      }

      // Check duplicate email
      const existingUser = await prisma.user.findUnique({
        where: { email: email.trim().toLowerCase() },
      });

      if (existingUser) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: createUser :: email already exists (${email.trim()})`, correlationId);
        return res.status(409).json({ error: `User with email '${email.trim()}' already exists`, correlationId });
      }

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: createUser :: inserting user into database`, correlationId);

      const newUser = await prisma.user.create({
        data: {
          name: name.trim(),
          email: email.trim().toLowerCase(),
        },
      });

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: createUser :: user created successfully with ID ${newUser.id}`, correlationId);
      logger.trace(`${APP_NAME} :: ${FILE_NAME} :: createUser :: ${JSON.stringify(newUser)}`, correlationId);

      return res.status(201).json({
        success: true,
        mode: 'correct',
        data: newUser,
        correlationId,
      });
    } catch (error) {
      logger.error(`${APP_NAME} :: ${FILE_NAME} :: createUser :: failed to create user`, correlationId, error);
      next(error);
    }
  },

  // 2. Get All Users (GET /api/users)
  async getAllUsers(req, res, next) {
    const correlationId = req.correlationId;
    const mode = req.query.mode || (req.headers['x-simulate-error'] === 'true' ? 'error' : 'correct');

    try {
      logger.info(`${APP_NAME} :: ${FILE_NAME} :: getAllUsers :: querying database for all users`, correlationId);

      if (mode === 'error') {
        const errorMsg = req.query.errorMessage || "Database error: Can't reach database server at 127.0.0.1:3306 while fetching all users";
        const statusCode = parseInt(req.query.statusCode || '503', 10);
        const err = new Error(errorMsg);
        err.stack = `PrismaClientInitializationError: ${errorMsg}\n    at async UserController.getAllUsers (user-management-api/src/controllers/user.controller.js:96:20)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`;
        
        logger.error(
          `${APP_NAME} :: ${FILE_NAME} :: getAllUsers :: failed to query database: ${errorMsg}`,
          correlationId,
          err
        );

        return res.status(statusCode).json({
          success: false,
          mode: 'error',
          error: errorMsg,
          correlationId,
          statusCode
        });
      }

// [INCIDENT-FIX-START] INC-4: Automated fix suggested via Google Gemini
/**
 * Simulated Post and User Retrieval Controller with Robust Error Handling
 * File: user.controller.js
 */

const simulatePost = async (req, res, next) => {
  const correlationId = req.headers['x-correlation-id'] || req.correlationId || '1c580e83-eba7-4599-895f-d55a76fb82ed';
  const FILE_NAME = 'user.controller.js';
  const APP_NAME = 'user-management-api';

  try {
    const { name, email, department, plan } = req.body;

    // Validate incoming payload for POST /api/simulate/post
    if (!name || !email) {
      logger.warn(`${APP_NAME} :: ${FILE_NAME} :: simulatePost :: Validation failed: Missing required fields`, correlationId);
      return res.status(400).json({
        success: false,
        error: 'Validation Error: "name" and "email" are required fields.',
        correlationId,
        statusCode: 400
      });
    }

    logger.info(`${APP_NAME} :: ${FILE_NAME} :: simulatePost :: processing payload for: ${email}`, correlationId);

    // Attempt database query/operation with defensive error handling
    let users;
    try {
      users = await prisma.user.findMany({
        orderBy: { createdAt: 'desc' },
      });
    } catch (dbError) {
      // Check for Prisma connection / initialization errors
      if (dbError.code === 'P1001' || dbError.name === 'PrismaClientInitializationError') {
        logger.error(`${APP_NAME} :: ${FILE_NAME} :: simulatePost :: Database connection refused at 127.0.0.1:3306`, correlationId, dbError);
        return res.status(503).json({
          success: false,
          error: 'Service Unavailable: Unable to reach the database server. Please try again later.',
          correlationId,
          statusCode: 503
        });
      }
      throw dbError; // Re-throw unhandled database errors to outer catch
    }

    logger.info(`${APP_NAME} :: ${FILE_NAME} :: simulatePost :: successfully retrieved ${users.length} users during simulation`, correlationId);

    return res.status(200).json({
      success: true,
      message: 'Simulation post processed successfully',
      receivedData: { name, email, department, plan },
      data: users,
      correlationId,
    });

  } catch (error) {
    logger.error(`${APP_NAME} :: ${FILE_NAME} :: simulatePost :: unhandled internal error`, correlationId, error);
    
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      correlationId,
      statusCode: 500
    });
  }
};

module.exports = {
  simulatePost,
};
// [INCIDENT-FIX-END]
        orderBy: { createdAt: 'desc' },
      });

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: getAllUsers :: retrieved ${users.length} users`, correlationId);
      logger.trace(`${APP_NAME} :: ${FILE_NAME} :: getAllUsers :: ${JSON.stringify(users)}`, correlationId);

      return res.status(200).json({
        success: true,
        data: users,
        correlationId,
      });
    } catch (error) {
      logger.error(`${APP_NAME} :: ${FILE_NAME} :: getAllUsers :: failed to retrieve users`, correlationId, error);
      next(error);
    }
  },

  // 3. Get User By ID (GET /api/users/:id)
  async getUserById(req, res, next) {
    const correlationId = req.correlationId;
    const mode = req.query.mode || (req.headers['x-simulate-error'] === 'true' ? 'error' : 'correct');

    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id) || id <= 0) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: invalid user id parameter '${req.params.id}'`, correlationId);
        return res.status(400).json({ error: 'Valid user ID is required', correlationId });
      }

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: querying database for user ID ${id}`, correlationId);

      if (mode === 'error') {
        const errorMsg = req.query.errorMessage || `Database timeout: Connection lost while fetching user ID ${id}`;
        const statusCode = parseInt(req.query.statusCode || '504', 10);
        const err = new Error(errorMsg);
        err.stack = `GatewayTimeoutException: ${errorMsg}\n    at async UserController.getUserById (user-management-api/src/controllers/user.controller.js:149:20)\n    at Layer.handle [as handle_request] (express/lib/router/layer.js:95:5)`;
        
        logger.error(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: failed to get user by id`, correlationId, err);
        return res.status(statusCode).json({
          success: false,
          mode: 'error',
          error: errorMsg,
          correlationId,
          statusCode
        });
      }

      const user = await prisma.user.findUnique({
        where: { id },
      });

      if (!user) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: user with ID ${id} not found`, correlationId);
        return res.status(404).json({ error: `User with ID ${id} not found`, correlationId });
      }

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: user found with ID ${id}`, correlationId);
      logger.trace(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: ${JSON.stringify(user)}`, correlationId);

      return res.status(200).json({
        success: true,
        data: user,
        correlationId,
      });
    } catch (error) {
      logger.error(`${APP_NAME} :: ${FILE_NAME} :: getUserById :: failed to get user by id`, correlationId, error);
      next(error);
    }
  },

  // 4. Update User (PUT /api/users/:id)
  async updateUser(req, res, next) {
    const correlationId = req.correlationId;
    const mode = req.query.mode || req.body?.mode || (req.headers['x-simulate-error'] === 'true' ? 'error' : 'correct');

    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id) || id <= 0) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: invalid user id parameter '${req.params.id}'`, correlationId);
        return res.status(400).json({ error: 'Valid user ID is required', correlationId });
      }

      // If user decided this PUT request should be an ERROR log:
      if (mode === 'error') {
        const errorMsg = req.body?.errorMessage || `Database deadlock: Lock wait timeout exceeded on updating user ID ${id}`;
        const statusCode = parseInt(req.body?.statusCode || '500', 10);
        const err = new Error(errorMsg);
        err.stack = `DeadlockException: ${errorMsg}\n    at Query.Sequence._packetDispatch (mysql2/lib/commands/server_status.js:45:10)\n    at async UserController.updateUser (user-management-api/src/controllers/user.controller.js:201:20)`;
        
        logger.error(
          `${APP_NAME} :: ${FILE_NAME} :: updateUser :: failed to update user ID ${id} with payload: ${JSON.stringify(req.body)}`,
          correlationId,
          err
        );

        return res.status(statusCode).json({
          success: false,
          mode: 'error',
          error: errorMsg,
          correlationId,
          statusCode,
          payload: req.body
        });
      }

      const { name, email } = req.body || {};
      if (!name && !email) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: no fields provided for update`, correlationId);
        return res.status(400).json({ error: 'Provide at least name or email to update', correlationId });
      }

      logger.trace(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: update payload ${JSON.stringify(req.body)}`, correlationId);

      // Verify user exists
      const existingUser = await prisma.user.findUnique({ where: { id } });
      if (!existingUser) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: user with ID ${id} not found`, correlationId);
        return res.status(404).json({ error: `User with ID ${id} not found`, correlationId });
      }

      // Check email collision
      if (email && email.trim().toLowerCase() !== existingUser.email) {
        const conflict = await prisma.user.findUnique({
          where: { email: email.trim().toLowerCase() },
        });
        if (conflict) {
          logger.warn(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: email '${email.trim()}' is already in use`, correlationId);
          return res.status(409).json({ error: `Email '${email.trim()}' is already in use`, correlationId });
        }
      }

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: updating user ID ${id} in database`, correlationId);

      const updatedUser = await prisma.user.update({
        where: { id },
        data: {
          ...(name && { name: name.trim() }),
          ...(email && { email: email.trim().toLowerCase() }),
        },
      });

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: user ID ${id} updated successfully`, correlationId);
      logger.trace(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: ${JSON.stringify(updatedUser)}`, correlationId);

      return res.status(200).json({
        success: true,
        mode: 'correct',
        data: updatedUser,
        correlationId,
      });
    } catch (error) {
      logger.error(`${APP_NAME} :: ${FILE_NAME} :: updateUser :: failed to update user`, correlationId, error);
      next(error);
    }
  },

  // 5. Delete User (DELETE /api/users/:id)
  async deleteUser(req, res, next) {
    const correlationId = req.correlationId;
    const mode = req.query.mode || (req.headers['x-simulate-error'] === 'true' ? 'error' : 'correct');

    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id) || id <= 0) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: deleteUser :: invalid user id parameter '${req.params.id}'`, correlationId);
        return res.status(400).json({ error: 'Valid user ID is required', correlationId });
      }

      // If user decided this DELETE request should be an ERROR log:
      if (mode === 'error') {
        const errorMsg = req.query.errorMessage || `Database error: Deadlock encountered while attempting to delete user ID ${id} from MySQL`;
        const statusCode = 500;
        const err = new Error(errorMsg);
        err.stack = `DeadlockException: ${errorMsg}\n    at Query.Sequence._packetDispatch (mysql2/lib/commands/server_status.js:45:10)\n    at async UserController.deleteUser (user-management-api/src/controllers/user.controller.js:287:20)`;
        
        logger.error(
          `${APP_NAME} :: ${FILE_NAME} :: deleteUser :: failed to delete user ID ${id} (simulated error)`,
          correlationId,
          err
        );

        return res.status(statusCode).json({
          success: false,
          mode: 'error',
          error: errorMsg,
          correlationId,
          statusCode,
          userId: id
        });
      }

      const existingUser = await prisma.user.findUnique({ where: { id } });
      if (!existingUser) {
        logger.warn(`${APP_NAME} :: ${FILE_NAME} :: deleteUser :: user with ID ${id} not found`, correlationId);
        return res.status(404).json({ error: `User with ID ${id} not found`, correlationId });
      }

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: deleteUser :: deleting user ID ${id} from database`, correlationId);

      await prisma.user.delete({ where: { id } });

      logger.info(`${APP_NAME} :: ${FILE_NAME} :: deleteUser :: user ID ${id} deleted successfully`, correlationId);

      return res.status(200).json({
        success: true,
        mode: 'correct',
        message: `User with ID ${id} deleted successfully`,
        correlationId,
      });
    } catch (error) {
      logger.error(`${APP_NAME} :: ${FILE_NAME} :: deleteUser :: failed to delete user`, correlationId, error);
      next(error);
    }
  },
};

export default userController;
