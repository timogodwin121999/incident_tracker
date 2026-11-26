import cron from 'node-cron';
import pool from '../config/db.js';
import { executeCronScan, syncApplicationCrons, getCronScheduleStatus } from '../services/logScanner.js';
import { syncKibanaDashboard } from '../services/kibanaService.js';

/**
 * GET /api/applications - List all onboarded applications & live cron status
 */
export async function getApplications(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM applications ORDER BY created_at DESC, id DESC');
    const cronStatus = getCronScheduleStatus();

    const applications = rows.map(app => ({
      ...app,
      is_scheduled: cronStatus.has(app.id)
    }));

    res.json({ success: true, applications });
  } catch (err) {
    console.error('[AppController] getApplications error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * POST /api/applications - Onboard a new application
 */
export async function createApplication(req, res) {
  try {
    let {
      app_name,
      display_name,
      github_repo,
      github_branch = 'main',
      cron_interval = '*/2 * * * *',
      alert_email = null,
      status = 'ACTIVE'
    } = req.body || {};

    if (!app_name || !github_repo) {
      return res.status(400).json({
        success: false,
        error: 'app_name and github_repo are required fields.'
      });
    }

    // Normalize app_name to lowercase slug
    app_name = app_name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '');
    if (!app_name) {
      return res.status(400).json({
        success: false,
        error: 'app_name must contain valid alphanumeric, hyphen, or underscore characters.'
      });
    }

    display_name = (display_name || app_name).trim();
    github_repo = github_repo.trim();
    github_branch = (github_branch || 'main').trim();
    cron_interval = (cron_interval || '*/2 * * * *').trim();
    status = ['ACTIVE', 'PAUSED'].includes(status) ? status : 'ACTIVE';

    if (!cron.validate(cron_interval)) {
      return res.status(400).json({
        success: false,
        error: `Invalid cron_interval expression: "${cron_interval}". Example: "*/2 * * * *" or "* * * * *".`
      });
    }

    const [result] = await pool.query(
      `INSERT INTO applications (app_name, display_name, github_repo, github_branch, cron_interval, alert_email, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [app_name, display_name, github_repo, github_branch, cron_interval, alert_email || null, status]
    );

    const [rows] = await pool.query('SELECT * FROM applications WHERE id = ?', [result.insertId]);
    const newApp = rows[0];

    // 1. Automatically update Kibana (emit genesis log + sync saved dashboard)
    const kibanaSync = await syncKibanaDashboard(newApp);

    // 2. Dynamically reschedule cron jobs
    await syncApplicationCrons();

    res.status(201).json({
      success: true,
      message: `Application "${display_name}" (${app_name}) onboarded and Kibana updated automatically.`,
      application: newApp,
      kibanaSync
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        error: `An application with app_name "${req.body?.app_name}" already exists. app_name must be unique.`
      });
    }
    console.error('[AppController] createApplication error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * PATCH /api/applications/:id - Update application status, cron_interval, or config
 */
export async function updateApplication(req, res) {
  try {
    const { id } = req.params;
    const [existingRows] = await pool.query('SELECT * FROM applications WHERE id = ?', [id]);
    if (existingRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Application not found' });
    }

    const current = existingRows[0];
    const {
      display_name = current.display_name,
      github_repo = current.github_repo,
      github_branch = current.github_branch,
      cron_interval = current.cron_interval,
      alert_email = current.alert_email,
      status = current.status
    } = req.body || {};

    if (!cron.validate(cron_interval)) {
      return res.status(400).json({
        success: false,
        error: `Invalid cron_interval expression: "${cron_interval}"`
      });
    }

    if (!['ACTIVE', 'PAUSED'].includes(status)) {
      return res.status(400).json({
        success: false,
        error: 'Status must be ACTIVE or PAUSED'
      });
    }

    await pool.query(
      `UPDATE applications
       SET display_name = ?, github_repo = ?, github_branch = ?, cron_interval = ?, alert_email = ?, status = ?
       WHERE id = ?`,
      [display_name, github_repo, github_branch, cron_interval, alert_email, status, id]
    );

    await syncApplicationCrons();

    const [updatedRows] = await pool.query('SELECT * FROM applications WHERE id = ?', [id]);
    res.json({
      success: true,
      message: `Application "${updatedRows[0].app_name}" updated.`,
      application: updatedRows[0]
    });
  } catch (err) {
    console.error('[AppController] updateApplication error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * POST /api/applications/:id/scan - Manually trigger log scan strictly for this application
 */
export async function triggerApplicationScan(req, res) {
  try {
    const { id } = req.params;
    const [rows] = await pool.query('SELECT * FROM applications WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Application not found' });
    }

    const app = rows[0];
    const timeRange = req.query.range || 'now-5m';
    const result = await executeCronScan(timeRange, app);
    res.json({ success: true, app_name: app.app_name, ...result });
  } catch (err) {
    console.error('[AppController] triggerApplicationScan error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * DELETE /api/applications/:id - Remove an onboarded application
 */
export async function deleteApplication(req, res) {
  try {
    const { id } = req.params;
    const [result] = await pool.query('DELETE FROM applications WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'Application not found' });
    }

    await syncApplicationCrons();
    res.json({ success: true, message: 'Application removed and cron scheduler updated.' });
  } catch (err) {
    console.error('[AppController] deleteApplication error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}
