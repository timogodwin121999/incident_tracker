import express from 'express';
import cors from 'cors';
import { requestLogger } from './middleware/requestLogger.js';
import { contextMiddleware } from './middleware/contextMiddleware.js';
import { errorHandler } from './middleware/errorHandler.js';
import userRoutes from './routes/user.routes.js';
import simulateRoutes from './routes/simulate.routes.js';

const app = express();

app.use(cors());
app.use(express.json());

// Request logger middleware with correlationId support
app.use(requestLogger);

// Context & auth simulation middleware (Layer 1)
app.use(contextMiddleware);

// The 5 User CRUD routes
app.use('/api/users', userRoutes);

// Route for simulating error vs correct logs
app.use('/api/simulate', simulateRoutes);

// 404 Not Found handler
app.use((req, res, next) => {
  const err = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  err.statusCode = 404;
  next(err);
});

// Global error handler
app.use(errorHandler);

export default app;
