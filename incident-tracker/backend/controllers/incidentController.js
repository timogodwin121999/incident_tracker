import pool from '../config/db.js';
import { scanKibanaLogs, extractMethod, ES_URL } from '../services/logScanner.js';
import { sendIncidentEmailAlert, getRecipientEmails } from '../services/emailService.js';

/**
 * 1. GET /api/incidents - List incidents with status, search and pagination
 */
export async function getIncidents(req, res) {
  try {
    const { status, app_name, limit = 50, offset = 0, search } = req.query;
    let query = 'SELECT * FROM incidents';
    const params = [];
    const conditions = [];

    if (status && status !== 'ALL') {
      conditions.push('status = ?');
      params.push(status);
    }

    if (app_name && app_name !== 'ALL') {
      conditions.push('(service_name = ? OR app_name = ?)');
      params.push(app_name, app_name);
    }

    if (search) {
      conditions.push('(message LIKE ? OR service_name LIKE ? OR app_name LIKE ? OR correlation_id LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY date_time DESC, id DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit, 10), parseInt(offset, 10));

    const [rows] = await pool.query(query, params);
    const countQuery = conditions.length > 0
      ? `SELECT COUNT(*) as total FROM incidents WHERE ${conditions.join(' AND ')}`
      : 'SELECT COUNT(*) as total FROM incidents';
    const countParams = params.slice(0, params.length - 2);
    const [countResult] = await pool.query(countQuery, countParams);

    res.json({
      success: true,
      total: countResult[0].total,
      incidents: rows
    });
  } catch (err) {
    console.error('Error fetching incidents:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 2. GET /api/incidents/:id - Single incident details (including dispatched email history)
 */
export async function getIncidentById(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }
    const incident = rows[0];
    const [emails] = await pool.query(
      'SELECT id, incident_id, recipient, subject, status, message_id, error_message, sent_at FROM incident_emails WHERE incident_id = ? ORDER BY sent_at DESC',
      [req.params.id]
    );
    const [aiReviews] = await pool.query(
      'SELECT * FROM incident_ai_reviews WHERE incident_id = ? LIMIT 1',
      [req.params.id]
    );
    incident.emails = emails;
    incident.ai_review_details = aiReviews[0] || null;
    res.json({ success: true, incident });
  } catch (err) {
    console.error('Error fetching incident:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 3. PATCH /api/incidents/:id/status - Toggle status OPEN / RESOLVED
 */
export async function updateIncidentStatus(req, res) {
  try {
    const { status } = req.body;
    if (!['OPEN', 'RESOLVED'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status. Must be OPEN or RESOLVED.' });
    }

    const [result] = await pool.query('UPDATE incidents SET status = ? WHERE id = ?', [status, req.params.id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }

    res.json({ success: true, message: `Incident ${req.params.id} updated to ${status}` });
  } catch (err) {
    console.error('Error updating status:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 4. DELETE /api/incidents - Clear DB
 */
export async function deleteIncidents(req, res) {
  try {
    await pool.query('DELETE FROM incident_pull_requests');
    await pool.query('DELETE FROM incidents');
    res.json({ success: true, message: 'All incidents and pull request records deleted successfully' });
  } catch (err) {
    console.error('Error clearing incidents:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 5. POST /api/scan - Manual trigger scan
 */
export async function triggerScan(req, res) {
  try {
    const timeRange = req.query.range || 'now-1m';
    const result = await scanKibanaLogs(timeRange);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 6. GET /api/logs/correlation/:correlationId - Fetch all logs for correlation ID
 */
export async function getCorrelationLogs(req, res) {
  try {
    const { correlationId } = req.params;
    if (!correlationId || correlationId === 'N/A') {
      return res.status(400).json({ success: false, error: 'Invalid or missing correlation ID' });
    }

    const query = {
      size: 50,
      sort: [{ '@timestamp': 'asc' }],
      query: {
        bool: {
          should: [
            { term: { 'request.id': correlationId } },
            { term: { 'request.id.keyword': correlationId } },
            { term: { 'correlation_id': correlationId } },
            { term: { 'correlation_id.keyword': correlationId } },
            { match: { 'request.id': correlationId } },
            { match: { 'message': correlationId } }
          ],
          minimum_should_match: 1
        }
      }
    };

    const response = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query)
    });

    if (!response.ok) {
      return res.status(response.status).json({ success: false, error: 'Failed to fetch logs from ES' });
    }

    const data = await response.json();
    const hits = data.hits?.hits || [];

    const logs = hits.map(hit => {
      const src = hit._source || {};
      const method = src['http.request.method'] || src.method || extractMethod(src.message) || null;
      return {
        id: hit._id,
        timestamp: src['@timestamp'],
        level: (src['log.level'] || src.level || 'info').toLowerCase(),
        method: method,
        service: src['service.name'] || 'network-operations',
        message: src.message || '',
        statusCode: src['http.response.status_code'] || null,
        durationMs: src.duration_ms || null,
        error: src.error || null,
        raw: src
      };
    });

    res.json({ success: true, count: logs.length, logs });
  } catch (err) {
    console.error('Error fetching correlation logs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 7. GET /api/incidents/:id/emails - Fetch dispatched email alert history for an incident
 */
export async function getIncidentEmails(req, res) {
  try {
    const [emails] = await pool.query(
      'SELECT id, incident_id, recipient, subject, status, message_id, error_message, sent_at FROM incident_emails WHERE incident_id = ? ORDER BY sent_at DESC',
      [req.params.id]
    );
    res.json({ success: true, count: emails.length, emails });
  } catch (err) {
    console.error('Error fetching incident emails:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 8. POST /api/incidents/:id/send-email - Dispatch / resend email alert for a specific incident
 */
export async function sendIncidentEmail(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }
    const incident = rows[0];
    const [aiReviews] = await pool.query(
      'SELECT * FROM incident_ai_reviews WHERE incident_id = ? LIMIT 1',
      [req.params.id]
    );
    const aiReview = aiReviews[0] || {};
    const enrichedIncident = {
      ...incident,
      rootCause: aiReview.email_summary || aiReview.root_cause || null,
      executionFlow: aiReview.execution_flow || null,
      suggestedFix: aiReview.suggested_fix || null,
      snippetFix: aiReview.snippet_fix || null,
      fixFilePath: aiReview.fix_file_path || null
    };
    const sendResult = await sendIncidentEmailAlert(enrichedIncident);
    const [emails] = await pool.query(
      'SELECT id, incident_id, recipient, subject, status, message_id, error_message, sent_at FROM incident_emails WHERE incident_id = ? ORDER BY sent_at DESC',
      [req.params.id]
    );
    res.json({
      success: true,
      message: `Email alert dispatched to ${sendResult.recipients?.join(', ')}`,
      result: sendResult,
      emails
    });
  } catch (err) {
    console.error('Error sending incident email:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 9. POST /api/email/test - Manually trigger a test incident email alert
 */
export async function testEmailAlert(req, res) {
  try {
    const recipients = getRecipientEmails();
    const [latest] = await pool.query('SELECT id, service_name, correlation_id, http_method, url_path, status_code, error_message, stack_trace, date_time FROM incidents ORDER BY id DESC LIMIT 1');
    const baseIncident = latest.length > 0 ? latest[0] : null;

    const payload = {
      id: req.body?.id || baseIncident?.id || 1,
      serviceName: req.body?.serviceName || baseIncident?.service_name || 'network-operations',
      correlationId: req.body?.correlationId || baseIncident?.correlation_id || ('manual-test-' + Date.now()),
      httpMethod: req.body?.httpMethod || baseIncident?.http_method || 'POST',
      urlPath: req.body?.urlPath || baseIncident?.url_path || '/api/simulate/post',
      statusCode: req.body?.statusCode || baseIncident?.status_code || 503,
      errorMessage: req.body?.errorMessage || baseIncident?.error_message || 'Manual Test: Database error: Can\'t reach database server at 127.0.0.1:3306. Connection refused.',
      stackTrace: req.body?.stackTrace || baseIncident?.stack_trace || 'PrismaClientInitializationError: Can\'t reach database server at 127.0.0.1:3306\n    at UserController.getAllUsers (user.controller.js:114:26)',
      dateTime: new Date().toISOString()
    };

    const result = await sendIncidentEmailAlert(payload);

    res.json({
      success: true,
      message: 'Test incident email alert sent successfully',
      recipients,
      ...result
    });
  } catch (err) {
    console.error('Error sending test email:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}
