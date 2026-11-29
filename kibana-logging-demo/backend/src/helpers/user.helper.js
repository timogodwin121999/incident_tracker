import prisma from '../config/database.js';
import { logger } from '../config/logger.js';

const APP_NAME = 'user-management-api';
const FILE_NAME = 'user.helper.js';

export const userHelper = {
  /**
   * Database Helper: Insert a new user record into MySQL
   */
  async insertUserRecord(userData, options = {}) {
    const correlationId = options.correlationId || 'N/A';

    try {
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
  async findUserByEmail(email) {
    return await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
  },

  /**
   * Database Helper: Find a user by ID
   */
  async findUserById(id) {
    return await prisma.user.findUnique({
      where: { id },
    });
  },
};

export default userHelper;
