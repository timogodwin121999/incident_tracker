import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT, 10),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

export async function initDb() {
  try {
    const connection = await pool.getConnection();

    // 1. Ensure incidents table exists (core incident metadata only; AI reviews live in incident_ai_reviews)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS incidents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        log_id VARCHAR(128) UNIQUE,
        correlation_id VARCHAR(128) DEFAULT 'N/A',
        service_name VARCHAR(100) DEFAULT 'network-operations',
        app_name VARCHAR(100) DEFAULT NULL,
        message TEXT,
        error_message TEXT,
        stack_trace LONGTEXT,
        http_method VARCHAR(10) DEFAULT 'UNKNOWN',
        url_path VARCHAR(255) DEFAULT NULL,
        status_code INT DEFAULT NULL,
        date_time DATETIME DEFAULT NULL,
        status VARCHAR(20) DEFAULT 'OPEN',
        raw_log LONGTEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_correlation_id (correlation_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // Ensure core incident columns exist
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN log_id VARCHAR(128) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents MODIFY COLUMN log_id VARCHAR(128) DEFAULT NULL;`);
    } catch (e) { /* ignore */ }
    try {
      await connection.query(`ALTER TABLE incidents MODIFY COLUMN service_name VARCHAR(100) DEFAULT 'network-operations';`);
    } catch (e) { /* ignore */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN url_path VARCHAR(255) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN app_name VARCHAR(100) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }

    // 1b. Ensure applications table exists (Onboarded Applications & Per-App Cron Config)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS applications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        app_name VARCHAR(100) NOT NULL UNIQUE,
        display_name VARCHAR(255) NOT NULL,
        github_repo VARCHAR(255) NOT NULL,
        github_branch VARCHAR(100) DEFAULT 'main',
        cron_interval VARCHAR(50) NOT NULL DEFAULT '*/2 * * * *',
        alert_email VARCHAR(255) DEFAULT NULL,
        status VARCHAR(20) DEFAULT 'ACTIVE',
        last_scanned_at DATETIME DEFAULT NULL,
        last_scan_status VARCHAR(100) DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // Ensure cron_interval & tracking columns exist if applications table already existed
    try {
      await connection.query(`ALTER TABLE applications ADD COLUMN cron_interval VARCHAR(50) NOT NULL DEFAULT '*/2 * * * *';`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE applications ADD COLUMN last_scanned_at DATETIME DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE applications ADD COLUMN last_scan_status VARCHAR(100) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }

    // Seed default onboarded applications: network-operations (renamed from kibana-logging-demo) and payment-network
    const defaultRepo = `${process.env.GITHUB_OWNER || 'timogodwin121999'}/${process.env.GITHUB_REPO || 'incident_tracker'}`;
    const defaultBranch = process.env.GITHUB_BRANCH || 'main';
    await connection.query(
      `INSERT IGNORE INTO applications (app_name, display_name, github_repo, github_branch, cron_interval, alert_email, status)
       VALUES
       ('network-operations', 'Network Operations', ?, ?, '* * * * *', NULL, 'ACTIVE'),
       ('payment-network', 'Payment Network', ?, ?, '*/2 * * * *', NULL, 'ACTIVE')`,
      [defaultRepo, defaultBranch, defaultRepo, defaultBranch]
    );

    // 2. Ensure incident_pull_requests table exists
    await connection.query(`
      CREATE TABLE IF NOT EXISTS incident_pull_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        incident_id INT NOT NULL,
        pr_number INT NOT NULL,
        pr_url VARCHAR(500) NOT NULL,
        pr_title VARCHAR(255) NOT NULL,
        branch_name VARCHAR(255) NOT NULL,
        target_branch VARCHAR(100) DEFAULT 'main',
        file_path VARCHAR(500) DEFAULT NULL,
        status VARCHAR(50) DEFAULT 'OPEN',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_incident_id (incident_id),
        CONSTRAINT fk_incident_pr FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // 3. Ensure incident_emails table exists
    await connection.query(`
      CREATE TABLE IF NOT EXISTS incident_emails (
        id INT AUTO_INCREMENT PRIMARY KEY,
        incident_id INT NOT NULL,
        recipient VARCHAR(255) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        status VARCHAR(50) DEFAULT 'SENT',
        message_id VARCHAR(255) DEFAULT NULL,
        error_message TEXT DEFAULT NULL,
        sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_incident_id (incident_id),
        CONSTRAINT fk_incident_email FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // 4. Ensure incident_ai_reviews table exists (Detailed AI Code Analysis, Fixes & PR Descriptions mapped via FK to incidents.id)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS incident_ai_reviews (
        id INT AUTO_INCREMENT PRIMARY KEY,
        incident_id INT NOT NULL,
        app_name VARCHAR(100) DEFAULT NULL,
        model_used VARCHAR(100) DEFAULT NULL,
        email_summary TEXT DEFAULT NULL,
        root_cause LONGTEXT DEFAULT NULL,
        execution_flow LONGTEXT DEFAULT NULL,
        affected_files LONGTEXT DEFAULT NULL,
        code_analysis LONGTEXT DEFAULT NULL,
        suggested_fix LONGTEXT DEFAULT NULL,
        snippet_fix TEXT DEFAULT NULL,
        full_diff LONGTEXT DEFAULT NULL,
        fix_file_path VARCHAR(500) DEFAULT NULL,
        fix_target_code LONGTEXT DEFAULT NULL,
        fix_replacement_code LONGTEXT DEFAULT NULL,
        fix_new_code LONGTEXT DEFAULT NULL,
        pr_title VARCHAR(255) DEFAULT NULL,
        pr_description LONGTEXT DEFAULT NULL,
        review_markdown LONGTEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_incident_ai_review (incident_id),
        INDEX idx_ai_review_incident (incident_id),
        CONSTRAINT fk_incident_ai_review FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // Migrate any legacy AI columns out of `incidents` into `incident_ai_reviews`, then drop those columns from `incidents`
    const legacyAiCols = [
      'ai_review',
      'ai_review_model',
      'root_cause',
      'execution_flow',
      'affected_files',
      'suggested_fix',
      'snippet_fix',
      'fix_patch',
      'fix_file_path',
      'fix_target_code',
      'fix_replacement_code',
      'fix_new_code'
    ];
    const [existingAiCols] = await connection.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'incidents' AND COLUMN_NAME IN (?)`,
      [legacyAiCols]
    );
    if (existingAiCols.length > 0) {
      const colNames = new Set(existingAiCols.map(c => c.COLUMN_NAME));
      if (colNames.has('ai_review')) {
        try {
          await connection.query(`
            INSERT IGNORE INTO incident_ai_reviews (
              incident_id, app_name, model_used, root_cause, execution_flow, affected_files,
              suggested_fix, snippet_fix, fix_file_path, fix_target_code, fix_replacement_code,
              fix_new_code, review_markdown
            )
            SELECT
              id, COALESCE(app_name, service_name), ai_review_model, root_cause, execution_flow, affected_files,
              suggested_fix, COALESCE(snippet_fix, fix_patch), fix_file_path, fix_target_code, fix_replacement_code,
              fix_new_code, ai_review
            FROM incidents
            WHERE ai_review IS NOT NULL OR root_cause IS NOT NULL OR fix_file_path IS NOT NULL
          `);
        } catch (migErr) {
          console.warn('[Database] Legacy AI review backfill skipped:', migErr.message);
        }
      }
      for (const col of existingAiCols) {
        try {
          await connection.query(`ALTER TABLE incidents DROP COLUMN \`${col.COLUMN_NAME}\``);
        } catch (dropErr) {
          console.warn(`[Database] Could not drop legacy column incidents.${col.COLUMN_NAME}:`, dropErr.message);
        }
      }
      console.log(`[Database] Removed ${existingAiCols.length} legacy AI column(s) from incidents table.`);
    }

    connection.release();
    console.log('[Database] incident_tracker tables (incidents, applications, incident_ai_reviews, incident_pull_requests, incident_emails) verified.');
  } catch (err) {
    console.error('[Database] Initialization error:', err.message);
  }
}

export default pool;
