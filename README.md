# Observability & Incident Tracker Platform

A complete microservices platform featuring structured logging, Elasticsearch log aggregation via Filebeat, automatic incident scanning with cron, and real-life API error simulation.

---

## Architecture & Services

All services run inside Docker under a unified network (`logging-net`):

| Service | Container Name | Host Port | Technology | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Incident Tracker UI** | `incident-tracker-ui` | `3010` | React / Vite (Dev Server) | Minimal full-screen incident list & correlation log dialog modal |
| **Incident Tracker API** | `incident-tracker-api` | `3011` | Node.js / Express | 1-minute cron scanner for past 1m errors; incidents REST API |
| **Kibana Logging Demo UI** | `kibana-demo-ui` | `3012` | React / Vite (Dev Server) | User management UI & comprehensive GET/POST/PUT/DELETE error simulator |
| **Kibana Logging Demo API**| `kibana-demo-api` | `3013` | Node.js / Express / Prisma | CRUD API + simulation routes emitting structured NDJSON logs |
| **Filebeat** | `filebeat` | Internal | Beats 8.15.3 | Tails `app.log` and ships logs to Elasticsearch |
| **Elasticsearch** | `elasticsearch` | `9200` | Elasticsearch 8.15.3 | Stores logs under index pattern `user-management-logs-*` |
| **Kibana** | `kibana` | `5601` | Kibana 8.15.3 | Visual log dashboard & discover console |
| **Elastic/Kibana Auto Setup** | `elastic-kibana-setup` | Internal (Run Once) | Node.js Script | Auto-creates index template & default Kibana Data View |
| **MySQL Database** | `mysql` | `3306` | MySQL 8.0 | Houses application and incident tracker databases |

---

## Databases

Both databases reside in the single `mysql` container (credentials: `root` / `rootpassword`):

1. **`user_db`**:
   - Used by: `kibana-demo-api`
   - Managed via: Prisma (`prisma/schema.prisma`)
   - Tables: `User`

2. **`incident_tracker`**:
   - Used by: `incident-tracker-api`
   - Tables: `incidents` (tracks deduplicated incidents per correlation ID, status `OPEN` / `RESOLVED`, stack traces, and raw logs)

---

## Environment Files (.env)

Each module maintains its own `.env` file to read ports, database URLs, and API targets:

- `incident-tracker/backend/.env` — `PORT=3011`, `DB_HOST=mysql`, `DB_NAME=incident_tracker`, `ELASTICSEARCH_URL=http://elasticsearch:9200`
- `incident-tracker/frontend/.env` — `VITE_PORT=3010`, `VITE_HOST=0.0.0.0`, `VITE_API_TARGET=http://incident-tracker-api:3011`
- `kibana-logging-demo/backend/.env` — `PORT=3013`, `DATABASE_URL=mysql://root:rootpassword@mysql:3306/user_db`, `LOG_FILE_PATH=/app/logs/app.log`
- `kibana-logging-demo/frontend/.env` — `VITE_PORT=3012`, `VITE_HOST=0.0.0.0`, `VITE_API_TARGET=http://kibana-demo-api:3013`

---

## Docker Commands

Run all commands from the root directory (`d:\logs`):

### 1. Start All Applications & Infrastructure
```bash
docker compose up -d --build
```

### 2. View Status of All Services
```bash
docker compose ps
```

### 3. View Real-Time Logs
```bash
# View all logs
docker compose logs -f

# View only Incident Tracker cron scanner logs
docker compose logs -f incident-tracker-api

# View only Kibana Demo API logs
docker compose logs -f kibana-demo-api
```

### 4. Stop All Services
```bash
docker compose down
```

### 5. Full Reset (Delete Containers, Volumes, Images & Build Cache)
Wipes all databases, removes containers, built images, orphan containers, and clears builder cache:
```bash
# Stop and delete all containers, volumes, networks, and built images
docker compose down -v --rmi all --remove-orphans

# Clear Docker build cache
docker builder prune -f
```

---

## Quick Access URLs

- **Incident Tracker UI**: [http://127.0.0.1:3010](http://127.0.0.1:3010)
- **Incident Tracker API**: [http://127.0.0.1:3011/api/incidents](http://127.0.0.1:3011/api/incidents)
- **Kibana Logging Demo UI**: [http://127.0.0.1:3012](http://127.0.0.1:3012)
- **Kibana Logging Demo API**: [http://127.0.0.1:3013/api/users](http://127.0.0.1:3013/api/users)
- **Kibana Console**: [http://127.0.0.1:5601](http://127.0.0.1:5601)
- **Elasticsearch API**: [http://127.0.0.1:9200](http://127.0.0.1:9200)
