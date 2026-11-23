import nodemailer from 'nodemailer';

/**
 * Parses and returns list of recipient email addresses.
 * Supports comma-separated string or array from process.env.EMAIL_TO
 * @returns {string[]}
 */
export function getRecipientEmails() {
  const raw = process.env.EMAIL_TO || 'timothygodwin555@gmail.com';
  if (Array.isArray(raw)) return raw;
  return raw
    .split(',')
    .map(email => email.trim())
    .filter(Boolean);
}

/**
 * Creates and configures Nodemailer transporter for Gmail SMTP
 */
export function createEmailTransporter() {
  const user = process.env.SMTP_USER || 'timogodwin1999@gmail.com';
  const pass = (process.env.SMTP_PASS || 'xreajzgdttvhecgu').replace(/\s+/g, '');

  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user,
      pass
    }
  });
}

/**
 * Reusable email sending function
 * @param {Object} options
 * @param {string|string[]} options.to - Single recipient or array of recipients
 * @param {string} options.subject - Email subject line
 * @param {string} options.html - HTML body
 * @param {string} [options.text] - Optional plain text alternative
 */
export async function sendEmail({ to, subject, html, text }) {
  const transporter = createEmailTransporter();
  const from = process.env.EMAIL_FROM || process.env.SMTP_USER || 'timogodwin1999@gmail.com';
  
  const recipients = Array.isArray(to) ? to : (to || '').split(',').map(e => e.trim()).filter(Boolean);
  if (recipients.length === 0) {
    console.warn('[EmailService] No recipients configured in EMAIL_TO.');
    return { success: false, error: 'No recipients provided' };
  }

  const mailOptions = {
    from,
    to: recipients,
    subject,
    text: text || html.replace(/<[^>]+>/g, ''),
    html
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`[EmailService] Email sent to [${recipients.join(', ')}]. Message ID: ${info.messageId}`);
    return { success: true, messageId: info.messageId, recipients };
  } catch (error) {
    console.error('[EmailService] Failed to send email:', error.message);
    throw error;
  }
}

/**
 * Sends a rich, formatted HTML email alert for newly detected incidents
 * @param {Object} incident
 */
export async function sendIncidentEmailAlert(incident) {
  const recipients = getRecipientEmails();
  if (recipients.length === 0) {
    console.warn('[EmailService] Skipping incident email alert: no recipients configured.');
    return;
  }

  const incidentId = incident.id || 'N/A';
  const service = incident.serviceName || incident.service_name || 'user-management-api';
  const correlationId = incident.correlationId || incident.correlation_id || 'N/A';
  const method = incident.httpMethod || incident.http_method || 'UNKNOWN';
  const urlPath = incident.urlPath || incident.url_path || 'N/A';
  const statusCode = incident.statusCode || incident.status_code || 500;
  const errorMsg = incident.errorMessage || incident.error_message || incident.message || 'Unknown Error';
  const stackTrace = incident.stackTrace || incident.stack_trace || '';
  const timestamp = incident.dateTime || incident.date_time || new Date().toISOString();

  const is5xx = statusCode >= 500;
  const statusColor = is5xx ? '#ef4444' : '#f59e0b';
  const statusBg = is5xx ? '#450a0a' : '#451a03';

  const subject = `🚨 [Incident Alert] INC-${incidentId} in ${service} (${method} ${statusCode})`;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Incident Alert INC-${incidentId}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f19; color: #f1f5f9; margin: 0; padding: 24px; }
    .container { max-width: 650px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
    .header { background: linear-gradient(135deg, #450a0a, #1e1b4b); padding: 20px 24px; border-bottom: 1px solid #334155; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusColor}; }
    .title { font-size: 20px; font-weight: 700; margin: 12px 0 4px 0; color: #ffffff; }
    .subtitle { font-size: 13px; color: #94a3b8; }
    .content { padding: 24px; }
    .table-details { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
    .table-details td { padding: 8px 12px; border-bottom: 1px solid #1e293b; }
    .table-details td.label { width: 35%; color: #94a3b8; font-weight: 600; }
    .table-details td.value { color: #f8fafc; font-family: monospace; }
    .box { background: #020617; border: 1px solid #1e293b; border-radius: 8px; padding: 14px; margin-bottom: 20px; font-family: monospace; font-size: 12px; color: #f43f5e; overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
    .stack { max-height: 180px; overflow-y: auto; background: #020617; border: 1px solid #1e293b; border-radius: 8px; padding: 12px; font-family: monospace; font-size: 11px; color: #cbd5e1; white-space: pre-wrap; line-height: 1.4; }
    .btn-wrap { text-align: center; margin: 24px 0 12px 0; }
    .btn { display: inline-block; background: linear-gradient(135deg, #059669, #0d9488); color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(13, 148, 136, 0.4); }
    .footer { padding: 16px 24px; background: #020617; border-top: 1px solid #1e293b; text-align: center; font-size: 11px; color: #64748b; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <span class="badge">HTTP ${statusCode} &bull; ${service}</span>
      <div class="title">🚨 New Production Incident INC-${incidentId}</div>
      <div class="subtitle">Detected and recorded by Incident Tracker Auto-Scanner</div>
    </div>
    <div class="content">
      <table class="table-details">
        <tr>
          <td class="label">Incident ID</td>
          <td class="value">INC-${incidentId}</td>
        </tr>
        <tr>
          <td class="label">Service Name</td>
          <td class="value">${service}</td>
        </tr>
        <tr>
          <td class="label">Request Endpoint</td>
          <td class="value">${method} ${urlPath}</td>
        </tr>
        <tr>
          <td class="label">HTTP Status Code</td>
          <td class="value" style="color: ${statusColor}; font-weight: bold;">${statusCode}</td>
        </tr>
        <tr>
          <td class="label">Correlation ID</td>
          <td class="value">${correlationId}</td>
        </tr>
        <tr>
          <td class="label">Timestamp</td>
          <td class="value">${timestamp}</td>
        </tr>
      </table>

      <div style="font-size: 13px; font-weight: 600; color: #94a3b8; margin-bottom: 6px;">Error Message:</div>
      <div class="box">${errorMsg}</div>

      ${stackTrace ? `
        <div style="font-size: 13px; font-weight: 600; color: #94a3b8; margin-bottom: 6px;">Stack Trace:</div>
        <div class="stack">${stackTrace}</div>
      ` : ''}

      <div class="btn-wrap">
        <a href="http://localhost:3010" class="btn" target="_blank">View Incident & Generate AI Fix &rarr;</a>
      </div>
    </div>
    <div class="footer">
      Sent automatically by Incident Tracker Observability Platform.<br>
      To manage alert recipients, update <code>EMAIL_TO</code> in the project <code>.env</code> file.
    </div>
  </div>
</body>
</html>
  `;

  return sendEmail({
    to: recipients,
    subject,
    html
  });
}

export default {
  createEmailTransporter,
  getRecipientEmails,
  sendEmail,
  sendIncidentEmailAlert
};
