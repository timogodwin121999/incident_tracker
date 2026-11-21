# Incident Tracker System

An automated incident detection and tracking system with a 1-minute recurring cron job scanner, Node.js REST API, React UI, and MySQL database `incident_tracker`.

---

## Architecture Overview

```
                      +---------------------------------------+
                      |       Monitored Log File(s)           |
                      |  - sample-application.log             |
                      |  - kibana app.log                     |
                      +---------------------------------------+
                                          |
                                          | Every 1 Minute Cron
                                          v
+------------------+         +--------------------------+         +----------------------------+
|  React Web UI    | <=====> |  Node.js / Express API   | <=====> |  MySQL (incident_tracker)  |
|  (Port 5173)     |         |  (Port 5000)             |         |  (Port 3306)               |
+------------------+         +--------------------------+         +----------------------------+
- Incident List Table         - Log Scanner Service               - incidents table
- Correlation ID / Log ID     - node-cron (*/1 * * * *)           - scanner_state table
- Stack Trace & Raw Logs      - Idempotent deduplication
- Severity & Status filters   - Incremental byte-offset tracking
```

---

## Key Features

1. **Incremental 1-Minute Cron Scanner (`*/1 * * * *`)**:
   - Runs every 60 seconds automatically.
   - Tracks file byte offset in `scanner_state` table so only newly written log entries are analyzed without re-reading old logs.
   - Supports file rotation and truncation handling.
   - Parses both structured JSON logs and multi-line unhandled exception text logs.
   - Automatically dedupes incidents by `(log_id, correlation_id)`.

2. **Incident Details Recorded**:
   - `incident_number`: e.g. `INC-LOYM-FC37`
   - `log_id`: Unique identifier of the originating log
   - `correlation_id` / `request_id`: End-to-end request tracing UUID
   - `service_name`: e.g. `user-management-api`, `payment-gateway`, `auth-service`
   - `severity`: `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`
   - `level`: `ERROR`, `FATAL`, `WARN`
   - `title`: Summary of the incident
   - `error_type`: e.g. `PrismaClientInitializationError`, `GatewayTimeoutException`, `TypeError`
   - `error_message`: Extracted error message
   - `stack_trace`: Complete multi-line stack trace
   - `http_method`, `url_path`, `status_code`: Associated HTTP context
   - `raw_log`: Complete original log line JSON
   - `log_timestamp`: Date and time when the error happened
   - `detected_at`: Date and time when the 1-minute cron scanner created the incident
   - `status`: `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`

3. **React Incident List UI**:
   - Pure, focused Incident List view (as requested: no superfluous dashboards, strictly clean list table and detail inspector).
   - Instant copy buttons for Correlation ID and Log ID.
   - Real-time search across Correlation IDs, Log IDs, error messages, and services.
   - Filters by Severity and Status.
   - Live 15-second polling / auto-refresh toggle.
   - "Scan Now" button for instant on-demand scanning.
   - "Simulate Error" button to append fresh error logs and verify the 1-minute cron.
   - Detail drawer modal showing the full stack trace and raw log JSON.

---

## Database Configuration

- **Database Name**: `incident_tracker`
- **Tables**:
  - `incidents`: Holds all detected error and unhandled exception incidents.
  - `scanner_state`: Stores scanner offset and line counters per monitored log file.

---

## Quick Start

### 1. Backend API & Cron Scanner
```powershell
cd d:\logs\incident-tracker\backend
npm start
```
Runs at `http://localhost:5000`.

### 2. React UI
```powershell
cd d:\logs\incident-tracker\frontend
npm run dev
```
Runs at `http://127.0.0.1:5173`.

### 3. Generate New Error Logs for Testing
To append a new error log at any time:
```powershell
cd d:\logs\incident-tracker\backend
npm run append-error
```
Or click the **"Simulate Error"** button directly in the React UI!
Within 1 minute, the background cron will detect it and add it to the list.
