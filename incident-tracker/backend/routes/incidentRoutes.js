import { Router } from 'express';
import {
  getIncidents,
  getIncidentById,
  updateIncidentStatus,
  deleteIncidents,
  triggerScan,
  getCorrelationLogs,
  getIncidentEmails,
  sendIncidentEmail,
  testEmailAlert
} from '../controllers/incidentController.js';
import {
  getIncidentCode,
  generateAiReview,
  createPullRequest,
  getIncidentPrs,
  autoFixIncident,
  directAutoFixIncident
} from '../controllers/codeReviewController.js';
import {
  getApplications,
  createApplication,
  updateApplication,
  triggerApplicationScan,
  deleteApplication
} from '../controllers/applicationController.js';

const router = Router();

// Health check
router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'incident-tracker-api', time: new Date().toISOString() });
});

// Incidents CRUD & Scan
router.get('/incidents', getIncidents);
router.get('/incidents/:id', getIncidentById);
router.patch('/incidents/:id/status', updateIncidentStatus);
router.delete('/incidents', deleteIncidents);
router.post('/scan', triggerScan);

// Correlation Logs
router.get('/logs/correlation/:correlationId', getCorrelationLogs);

// Test Email Alert
router.post('/email/test', testEmailAlert);

// Dispatched Emails for an Incident
router.get('/incidents/:id/emails', getIncidentEmails);
router.post('/incidents/:id/send-email', sendIncidentEmail);

// GitHub Code Preview & Highlight
router.get('/incidents/:id/code', getIncidentCode);

// AI Code Review & Suggestions (Google Gemini)
router.post('/incidents/:id/ai-review', generateAiReview);

// Pull Requests (Raise PR & Fetch/Sync Status)
router.post('/incidents/:id/create-pr', createPullRequest);
router.get('/incidents/:id/prs', getIncidentPrs);

// Autonomous Auto-Fix & Automatic PR Creation
router.get('/incidents/:id/autofix-direct', directAutoFixIncident);
router.post('/incidents/:id/autofix', autoFixIncident);

// Application Onboarding & Cron Management
router.get('/applications', getApplications);
router.post('/applications', createApplication);
router.patch('/applications/:id', updateApplication);
router.post('/applications/:id/scan', triggerApplicationScan);
router.delete('/applications/:id', deleteApplication);

export default router;
