# User Management API — Centralized Logging with Pino, Filebeat, Elasticsearch & Kibana

This project is a production-grade demonstration of structured logging and centralized observability for a Node.js Express application running on Windows. It integrates **Express.js**, **MySQL** (via **Prisma ORM**), **Pino** structured logging, **Filebeat** log shipper, **Elasticsearch**, and **Kibana**.

---

## 1. Architecture Overview

```text
+-----------------------------------------------------------------------------------+
|                               Windows Host Machine                                |
|                                                                                   |
|   +-----------------------+           +--------------------------+                |
|   |   React.js Frontend   | --------> |   Node.js Express App    |                |
|   |   (PORT: 5173)        | HTTP +    |   (PORT: 3000)           |                |
|   |                       | Header    |                          |                |
|   |  - Client CRUD Screen | Corr-ID   |  - 5 Clean CRUD Routes   |                |
|   |  - Auto CorrID Gen    |           |  - Human-friendly Logger |                |
|   |  - Real-time Trace    |           |  - Prisma ORM / MySQL    |                |
|   +-----------------------+           +-------------+------------+                |
|                                                     | Writes sync JSON logs       |
|                                                     v                             |
|                                            ./backend/logs/app.log                 |
|                                                     | (Volume mounted)            |
| +---------------------------------------------------|---------------------------+ |
| | Docker Engine (docker-compose)                    v                           | |
| |                                            +--------------+                   | |
| |                                            |   Filebeat   |                   | |
| |                                            +-------+------+                   | |
| |                                                    | Ships parsed NDJSON      | |
| |                                                    v                          | |
| |        +--------------+        +------------+        +----------------------+ | |
| |        | Elasticsearch| <----+ |   Kibana   |        |        MySQL         | | |
| |        | (Port 9200)  |        | (Port 5601)|        |     (Port 3306)      | | |
| |        +--------------+        +------------+        +----------------------+ | |
| +-------------------------------------------------------------------------------+ |
+-----------------------------------------------------------------------------------+
```

### Key Architectural Decisions:
1. **Host-Based Express App**: The Express application runs directly on Windows for rapid development and straightforward debugging, writing synchronous NDJSON lines to `backend/logs/app.log`.
2. **Containerized Infrastructure**: Elasticsearch, Kibana, Filebeat, and MySQL run in Docker Compose with health checks, local-only host bindings (`127.0.0.1`), and isolated bridge networking.
3. **Structured Request Correlation**: Every HTTP request receives a unique `request.id` (UUIDv4) attached across `AsyncLocalStorage` and Pino child loggers. The request ID is stamped on every log statement and returned via the `X-Request-Id` HTTP header.
4. **Resilience & Decoupling**: Application performance is decoupled from Elasticsearch availability. If Elasticsearch is unreachable, the Express application continues operating seamlessly with MySQL. Logs persist safely in `app.log` on disk, and Filebeat automatically resumes streaming once Elasticsearch recovers.

---

## 2. Directory Structure

```text
kibana-logging-demo/
│
├── docker-compose.yml          # Container configuration for ES, Kibana, MySQL, Filebeat
├── .env.example                # Compose environment variables template
├── README.md                   # Complete architectural and operational guide
│
├── filebeat/
│   └── filebeat.yml            # Filebeat log harvester configuration
│
├── scripts/
│   ├── setup-elastic.js        # Automated script to configure index template & data view
│   └── test-scenarios.js       # Complete 9-scenario test & verification suite
│
└── backend/
    ├── package.json            # Node.js dependencies (Express, Pino, Prisma, etc.)
    ├── .env.example            # Backend environment template
    ├── .env                    # Active local environment variables
    ├── prisma/
    │   └── schema.prisma       # MySQL User model schema
    ├── logs/
    │   └── app.log             # Synchronous JSON application log output
    └── src/
        ├── server.js           # Server entry point & graceful shutdown
        ├── app.js              # Express app, middleware & health check
        ├── routes/
        │   └── user.routes.js  # REST API user route definitions
        ├── controllers/
        │   └── user.controller.js # Request validation & controller responses
        ├── services/
        │   └── user.service.js # Business logic & database operations
        ├── config/
        │   ├── database.js     # Prisma database client & health checks
        │   └── logger.js       # Pino logger with ECS formatting
        └── middleware/
            ├── requestLogger.js# Request ID, correlation context & lifecycle logs
            └── errorHandler.js # Global error handling & safe JSON responses
```

---

## 3. Quick Start Guide

### Prerequisites
- Windows 10/11 with Docker Desktop installed and running.
- Node.js (v18+ or v20+) and npm.

### Step 1: Start Docker Services
Open PowerShell and navigate to the project directory:
```powershell
cd d:\logs\kibana-logging-demo
docker compose up -d
```
Verify all containers are healthy:
```powershell
docker compose ps
```

### Step 2: Set Up Elasticsearch Template and Kibana Data View
Run the automated setup script:
```powershell
node scripts/setup-elastic.js
```
This script creates:
- The Elasticsearch index template `user-management-logs-template` for pattern `user-management-logs-*`.
- The Kibana Data View `user-management-logs-*` with time field `@timestamp`.

### Step 3: Run Prisma Database Migrations
In the backend directory:
```powershell
cd d:\logs\kibana-logging-demo\backend
npx prisma migrate dev --name init
```

### Step 4: Start the Express Application
```powershell
npm run dev
# or: npm start
```
The server will start on `http://localhost:3000`.

---

## 4. API Reference & Curl Examples

| Method | Endpoint | Purpose | Success Status |
|---|---|---|---|
| `POST` | `/api/users` | Create a new user | 201 Created |
| `GET` | `/api/users` | List all users | 200 OK |
| `GET` | `/api/users/:id` | Get user by ID | 200 OK |
| `PUT` | `/api/users/:id` | Update user by ID | 200 OK |
| `DELETE` | `/api/users/:id` | Delete user by ID | 200 OK |
| `GET` | `/health` | Check application & DB health | 200 OK |

### 1. Create a User (POST `/api/users`)
```powershell
curl.exe -X POST http://localhost:3000/api/users `
  -H "Content-Type: application/json" `
  -d '{\"name\":\"Jane Doe\",\"email\":\"jane@example.com\"}'
```
Response:
```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "Jane Doe",
    "email": "jane@example.com",
    "createdAt": "2026-10-31T11:50:00.000Z",
    "updatedAt": "2026-10-31T11:50:00.000Z"
  },
  "requestId": "2e061806-03f4-411a-8bb4-0ce41a7e1742"
}
```

### 2. Fetch All Users (GET `/api/users`)
```powershell
curl.exe http://localhost:3000/api/users
```

### 3. Fetch User by ID (GET `/api/users/:id`)
```powershell
curl.exe http://localhost:3000/api/users/1
```

### 4. Update User (PUT `/api/users/:id`)
```powershell
curl.exe -X PUT http://localhost:3000/api/users/1 `
  -H "Content-Type: application/json" `
  -d '{\"name\":\"Jane Smith\"}'
```

### 5. Delete User (DELETE `/api/users/:id`)
```powershell
curl.exe -X DELETE http://localhost:3000/api/users/1
```

### 6. Health Check (GET `/health`)
```powershell
curl.exe http://localhost:3000/health
```

---

## 5. Structured Logging & User Creation Trace

For every `POST /api/users` request, the application records 8 distinct events sharing the same `request.id`:

| Step | `event.action` | Level | Description |
|---|---|---|---|
| 1 | `http.request.received` | `info` | Incoming HTTP request received |
| 2 | `user.validation.started` | `info` | Input validation started |
| 3 | `user.validation.succeeded` | `info` | Input fields validated (or `user.validation.failed` on error) |
| 4 | `user.service.started` | `info` | Service execution started |
| 5 | `user.database.insert.started` | `info` | Prisma MySQL insertion query started |
| 6 | `user.database.insert.succeeded` | `info` | Confirmation received from MySQL with new ID |
| 7 | `user.creation.completed` | `info` | Business process completed |
| 8 | `http.response.sent` | `info` | HTTP response sent with status code and duration in ms |

### Example Correlated Log Entry (Elasticsearch Document):
```json
{
  "@timestamp": "2026-10-31T11:50:00.123Z",
  "log.level": "info",
  "service.name": "user-management-api",
  "event.action": "user.creation.completed",
  "request.id": "2e061806-03f4-411a-8bb4-0ce41a7e1742",
  "http.request.method": "POST",
  "url.path": "/api/users",
  "userId": 1,
  "message": "User creation process completed successfully"
}
```

---

## 6. Kibana Access & Search Queries

- **Kibana Web UI**: [http://localhost:5601](http://localhost:5601)
- **Elasticsearch REST API**: [http://localhost:9200](http://localhost:9200)

### Opening Kibana Discover:
1. Open [http://localhost:5601](http://localhost:5601) in your browser.
2. In the left navigation menu, navigate to **Analytics** > **Discover**.
3. Select the Data View: `user-management-logs-*`.

### Useful Kibana Query Language (KQL) Queries:

- **Filter by a single Request Trace:**
  ```text
  request.id : "2e061806-03f4-411a-8bb4-0ce41a7e1742"
  ```
- **Find all Errors:**
  ```text
  log.level : "error"
  ```
- **Find all User Creation Completions:**
  ```text
  event.action : "user.creation.completed"
  ```
- **Find all Validation Failures:**
  ```text
  event.action : "user.validation.failed"
  ```
- **Find Requests taking longer than 50ms:**
  ```text
  duration_ms > 50
  ```

---

## 7. Troubleshooting & Operational Commands

### Checking Service Logs
```powershell
# Check Filebeat log shipper
docker logs -f filebeat

# Check Elasticsearch logs
docker logs -f elasticsearch

# Check MySQL logs
docker logs -f mysql
```

### Checking Local Application Log
```powershell
Get-Content -Path d:\logs\kibana-logging-demo\backend\logs\app.log -Tail 20
```

### Stopping and Restarting Services
```powershell
# Stop services while preserving database and index data
docker compose stop

# Restart stopped services
docker compose start

# Shutdown containers (preserves named volumes es_data and mysql_data)
docker compose down
```

### Common Windows Docker & WSL Troubleshooting
- **Pipe connection error (`open //./pipe/dockerDesktopLinuxEngine`)**: Ensure Docker Desktop is running. Start Docker Desktop from the Start Menu or run `Start-Process "C:\Users\<user>\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe"`.
- **Port 3306 Conflict**: If a local MySQL server is already running on Windows, adjust `MYSQL_PORT=3307` in `docker-compose.yml` and `DATABASE_URL` in `backend/.env`.
- **Filebeat Permission Warnings**: Filebeat runs as root with `--strict.perms=false` to ensure Windows NTFS host mounts can be read without permission errors.

### Safe Cleanup (Preserving Persistent Data)
- **To reset containers without deleting database/logs**:
  ```powershell
  docker compose down
  ```
- **To completely destroy all volumes (DANGER: deletes MySQL database and Elasticsearch indices)**:
  ```powershell
  docker compose down -v
  ```
