import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import app from './app.js';
import { logger, getAppName } from './config/logger.js';
import prisma from './config/database.js';

const PORT = parseInt(process.env.PORT, 10);

const server = app.listen(PORT, () => {
  logger.info(
    `${getAppName()} :: server.js :: startServer :: Server running on http://localhost:${PORT}`,
    'SYSTEM-INIT'
  );
});

process.on('SIGINT', async () => {
  logger.info(
    `${getAppName()} :: server.js :: shutdown :: closing database and server`,
    'SYSTEM-SHUTDOWN'
  );
  await prisma.$disconnect();
  server.close(() => process.exit(0));
});
