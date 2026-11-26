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

    // 1. Ensure incidents table exists
    await connection.query(`
      CREATE TABLE IF NOT EXISTS incidents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        correlation_id VARCHAR(100),
        service_name VARCHAR(100) DEFAULT 'user-management-api',
        message TEXT,
        error_message TEXT,
        stack_trace LONGTEXT,
        http_method VARCHAR(10) DEFAULT 'UNKNOWN',
        status_code INT DEFAULT NULL,
        date_time DATETIME DEFAULT NULL,
        status VARCHAR(20) DEFAULT 'OPEN',
        ai_review LONGTEXT DEFAULT NULL,
        ai_review_model VARCHAR(50) DEFAULT NULL,
        raw_log LONGTEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_correlation_id (correlation_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    // Ensure log_id, url_path, ai_review & ai_review_model columns exist
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN log_id VARCHAR(128) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents MODIFY COLUMN log_id VARCHAR(128) DEFAULT NULL;`);
    } catch (e) { /* ignore */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN url_path VARCHAR(255) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN ai_review LONGTEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN ai_review_model VARCHAR(50) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }

    // Phase 3 Structured Gemini Review & Cached Code Fix columns
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN root_cause TEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN execution_flow TEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN affected_files TEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN suggested_fix LONGTEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN snippet_fix TEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN fix_patch LONGTEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN fix_file_path VARCHAR(500) DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN fix_target_code LONGTEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN fix_replacement_code LONGTEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }
    try {
      await connection.query(`ALTER TABLE incidents ADD COLUMN fix_new_code LONGTEXT DEFAULT NULL;`);
    } catch (e) { /* column exists */ }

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

    connection.release();
    console.log('[Database] incident_tracker tables (incidents, incident_pull_requests, incident_emails) verified.');
  } catch (err) {
    console.error('[Database] Initialization error:', err.message);
  }
}

export default pool;
