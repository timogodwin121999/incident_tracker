import { logger } from '../config/logger.js';
import { userHelper } from '../helpers/user.helper.js';

const APP_NAME = 'user-management-api';
const FILE_NAME = 'user.service.js';

export const userService = {
  /**
   * Service Layer: Orchestrate user creation business workflow
   */
  async createUser(userData, options = {}) {
    const correlationId = options.correlationId || 'N/A';

    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: createUser :: service execution started for ${userData.email}`,
      correlationId
    );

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

    const createdUser = await userHelper.insertUserRecord(userData, options);
    logger.info(
      `${APP_NAME} :: ${FILE_NAME} :: createUser :: service completed user creation with ID ${createdUser.id}`,
      correlationId
    );
    return createdUser;
  },
};

export default userService;
