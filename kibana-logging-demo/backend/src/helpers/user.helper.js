import prisma from '../config/database.js';
import { logger } from '../config/logger.js';
import { maybeInjectFault } from '../utils/faultInjector.js';

const APP_NAME = 'user-management-api';
const FILE_NAME = 'user.helper.js';

export const userHelper = {
  /**
   * Database Helper: Insert a new user record into MySQL
   * Deepest layer in the execution stack.
   */
  async insertUserRecord(userData, options = {}) {
    const correlationId = options.correlationId || 'N/A';
    const faultContext = {
      correlationId,
      headers: options.headers || options.context?.req?.headers || {},
    };

    try {
      // Hook: Deepest layer fault injection (Scenario 1: helper-db)
      maybeInjectFault(faultContext, 'helper-db');

      logger.info(
        `${APP_NAME} :: ${FILE_NAME} :: insertUserRecord :: executing database insert for ${userData.email}`,
        correlationId
      );

      const user = await prisma.user.create({
        data: {
          name: userData.name,
          email: userData.email,
        },
      });

      return user;
    } catch (err) {
      // ERROR #1: Root cause logged at the helper/database layer
      logger.error(
        `${APP_NAME} :: ${FILE_NAME} :: insertUserRecord :: database insertion failed for user '${userData.email}': ${err.message}`,
        correlationId,
        err
      );
      throw err;
    }
  },

  /**
   * Database Helper: Find a user by email
   */
  async findUserByEmail(email, options = {}) {
    const correlationId = options.correlationId || 'N/A';
    const faultContext = {
      correlationId,
      headers: options.headers || options.context?.req?.headers || {},
    };

    maybeInjectFault(faultContext, 'helper-find-email');

    return await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
  },

  /**
   * Database Helper: Find a user by ID
   */
  async findUserById(id, options = {}) {
    const correlationId = options.correlationId || 'N/A';
    const faultContext = {
      correlationId,
      headers: options.headers || options.context?.req?.headers || {},
    };

    maybeInjectFault(faultContext, 'helper-find-id');

    return await prisma.user.findUnique({
      where: { id },
    });
  },

  /**
   * Secondary Cleanup & Alert Helper
   * Executed inside service catch blocks to dispatch rollback notifications.
   * Target for Scenario 3: Broken cleanup routine (cleanup-fail)
   */
  async executeCleanupAlert(options = {}) {
    const correlationId = options.correlationId || 'N/A';
    const faultContext = {
      correlationId,
      headers: options.headers || options.context?.req?.headers || {},
    };

    try {
      // Hook: Broken cleanup handler fault injection (Scenario 3: cleanup-fail)
      maybeInjectFault(faultContext, 'cleanup-fail');

      logger.info(
        `${APP_NAME} :: ${FILE_NAME} :: executeCleanupAlert :: cleanup rollback completed cleanly`,
        correlationId
      );
      return { success: true };
    } catch (cleanupErr) {
      // ERROR #2 in Scenario 3: Distinct secondary bug in error cleanup handler
      logger.error(
        `${APP_NAME} :: ${FILE_NAME} :: executeCleanupAlert :: cleanup and alert dispatch routine failed: ${cleanupErr.message}`,
        correlationId,
        cleanupErr
      );
      throw cleanupErr;
    }
  },
};

export default userHelper;
