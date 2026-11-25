import { logger } from '../config/logger.js';
import { userHelper } from '../helpers/user.helper.js';
import { maybeInjectFault } from '../utils/faultInjector.js';

const APP_NAME = 'user-management-api';
const FILE_NAME = 'user.service.js';

export const userService = {
  /**
   * Service Layer: Orchestrate user creation business workflow
   *
   * Coordinates validation, context assertions, duplicate checks,
   * database insertion via Helper, and rollback/cleanup routines.
   */
  async createUser(userData, options = {}) {
    const correlationId = options.correlationId || 'N/A';
    const faultContext = {
      correlationId,
      headers: options.headers || options.context?.req?.headers || {},
    };

    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: createUser :: service execution started for ${userData.email}`,
      correlationId
    );

    // Scenario 2 Assertion: Downstream crash when middleware corrupted context
    if (!options.context || !options.context.user || !options.context.tenantId) {
const userRole = context?.user?.role || 'guest';
        "Cannot read properties of undefined (reading 'role'): Security context corrupted or absent"
      );
      contextErr.statusCode = 500;
      logger.error(
        `${APP_NAME} :: ${FILE_NAME} :: createUser :: context corruption failure: user or tenant missing from execution context`,
        correlationId,
        contextErr
      );
      throw contextErr;
    }

    // Scenario 3: Primary Service Failure + Broken Cleanup Handler
    try {
      maybeInjectFault(faultContext, 'service-fail');
    } catch (primaryErr) {
      // ERROR #1: Primary failure inside the service layer
      logger.error(
        `${APP_NAME} :: ${FILE_NAME} :: createUser :: primary service operation failed during user registration`,
        correlationId,
        primaryErr
      );

      // Attempt recovery / rollback cleanup in secondary helper
      try {
        await userHelper.executeCleanupAlert({
          correlationId,
          context: options.context,
          error: primaryErr,
          headers: options.headers,
        });
      } catch (cleanupErr) {
        // ERROR #2 was logged inside userHelper.executeCleanupAlert
        cleanupErr.statusCode = 500;
        throw cleanupErr;
      }

      primaryErr.statusCode = 500;
      throw primaryErr;
    }

    // Business check: duplicate email
    const existingUser = await userHelper.findUserByEmail(userData.email, options);
    if (existingUser) {
      const conflictErr = new Error(`User with email '${userData.email.trim()}' already exists`);
      conflictErr.statusCode = 409;
      logger.warn(
        `${APP_NAME} :: ${FILE_NAME} :: createUser :: email already exists (${userData.email.trim()})`,
        correlationId
      );
      throw conflictErr;
    }

    // Scenario 1: Catch-and-Rethrow Cascade
    // Deepest layer (userHelper.insertUserRecord) will log ERROR #1 if 'helper-db' fault is active
    try {
      const createdUser = await userHelper.insertUserRecord(userData, options);
      logger.info(
        `${APP_NAME} :: ${FILE_NAME} :: createUser :: service completed user creation with ID ${createdUser.id}`,
        correlationId
      );
      return createdUser;
    } catch (downstreamErr) {
      // ERROR #2: Cascading symptom logged at Service level with the exact same correlationId
      logger.error(
        `${APP_NAME} :: ${FILE_NAME} :: createUser :: service failed processing user creation due to downstream helper failure`,
        correlationId,
        downstreamErr
      );
      downstreamErr.statusCode = downstreamErr.statusCode || 500;
      throw downstreamErr;
    }
  },
};

export default userService;
