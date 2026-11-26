import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { initDb } from './config/db.js';
import { startLogScannerCron } from './services/logScanner.js';
import incidentRoutes from './routes/incidentRoutes.js';

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT, 10);

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Mount Modular API Routes
app.use('/api', incidentRoutes);

// Root Welcome / Health Route
app.get('/', (req, res) => {
  res.json({
    service: 'Incident Tracker API',
    status: 'running',
    version: '1.0.0',
    endpoints: {
      incidents: '/api/incidents',
      scan: '/api/scan',
      health: '/api/health'
    }
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('[Unhandled Server Error]:', err);
  res.status(err.status || 500).json({
    success: false,
    error: err.message || 'Internal Server Error'
  });
});

// Start Server
async function startServer() {
  await initDb();
  await startLogScannerCron();

  app.listen(PORT, () => {
    console.log(`[Server] Incident Tracker API listening strictly on http://localhost:${PORT}`);
  });
}

startServer();
