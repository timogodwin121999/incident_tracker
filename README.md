# Observability & Incident Tracker Platform

A complete microservices platform featuring structured logging, Elasticsearch log aggregation via Filebeat, automatic incident scanning with cron, and real-life API error simulation.

---

## 🚀 Setup & Installation (New Machine / Laptop)

Everything in this project is automated with Docker. Follow these quick steps to get up and running on a new machine:

### 1. Prerequisites
- **Git**: [Download Git](https://git-scm.com/)
- **Docker**:
  - Windows/Mac: Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (ensure WSL2 backend is enabled on Windows).
  - Linux: Install [Docker Engine](https://docs.docker.com/engine/install/) & Docker Compose plugin (`sudo apt install docker-ce docker-compose-plugin`).

### 2. Clone the Repository
```bash
git clone https://github.com/timogodwin121999/incident_tracker.git
cd incident_tracker
```

### 3. Configure Secrets (.env in Project Root)
> [!IMPORTANT]
> The `.env` file **must be created directly in the root folder** of the project (`incident_tracker/`), right next to `docker-compose.yml`. Do **not** create it inside subfolders.

```text
incident_tracker/                  <-- Root directory of project
├── .env                           <-- Create your file here!
├── .env.example                   <-- Template file
├── docker-compose.yml
├── incident-tracker/
└── kibana-logging-demo/
```

Copy the root `.env.example` template to create your `.env`:
```bash
# On Linux / macOS / PowerShell (inside incident_tracker directory):
cp .env.example .env

# On Windows Command Prompt:
copy .env.example .env
```

Open the newly created `.env` file in your root folder and set your credentials:
```env
# 1. GitHub Personal Access Token (PAT)
# Generate here: https://github.com/settings/tokens
# Scopes required: "repo" (allows AI to read source files and raise automated PRs)
GITHUB_TOKEN=ghp_yourActualGitHubTokenHere

# 2. Google Gemini API Key
# Generate free API key here: https://aistudio.google.com/app/apikey
GEMINI_API_KEY=yourActualGeminiApiKeyHere

# 3. Gmail SMTP Configuration (for automated incident email alerts)
# Generate Gmail App Password here: https://myaccount.google.com/apppasswords
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_gmail_app_password
EMAIL_FROM=your_email@gmail.com

# 4. Incident Alert Recipients (Supports comma-separated emails to notify multiple team members)
EMAIL_TO=alerts@example.com,devops-team@example.com
```

> [!NOTE]
> `.env` is deliberately ignored by Git via `.gitignore` to safeguard your private credentials from ever being leaked or committed to GitHub.

### 4. Build and Launch All Services
```bash
docker compose up -d --build
```

### 5. What Happens Automatically on First Launch
- **Official Images Auto-Pulled**: `mysql:8.0`, `elasticsearch:8.15.3`, `kibana:8.15.3`, and `filebeat:8.15.3`.
- **Database Self-Initialization**: `mysql-init/init.sql` automatically runs to create `user_db` and `incident_tracker` databases and their tables.
- **Elasticsearch & Kibana Auto-Config**: The `elastic-kibana-setup` container configures log index patterns, templates, and the default Kibana Data View without any manual setup.
- **Microservices Compile & Link**: Both backend APIs and React Vite frontends build, boot up, and join the private Docker network (`logging-net`).
- **Incident Scanner Active**: The background 1-minute cron scanner begins monitoring for production errors immediately.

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

## Environment Configuration (.env)

The root `.env` file powers secrets and dynamic values across `docker-compose.yml`:

- `GITHUB_TOKEN` — Authenticates with GitHub API to fetch source code, create branches, and raise Pull Requests with AI fixes.
- `GEMINI_API_KEY` — Connects to Google Gemini API to perform root cause analysis and generate code fixes.
- `GEMINI_MODEL` — Configured in `docker-compose.yml` (default: `gemini-2.5-flash`).
- `SMTP_USER` / `SMTP_PASS` — Gmail SMTP credentials for automated incident notification emails.
- `EMAIL_FROM` — Outgoing sender address displayed on notification emails.
- `EMAIL_TO` — Array / comma-separated list of recipient emails notified when an incident is created.
- All internal network endpoints (`mysql`, `elasticsearch:9200`, `kibana:5601`) are automatically wired through Docker Compose service discovery.

---

## Docker Commands

Run all commands from the root directory of the project:

### 1. Start Services
```bash
# Start all existing containers in background (fast restart after 'docker compose down')
docker compose up -d

# Start all containers AND rebuild custom application images (use this on first run or after code changes)
docker compose up -d --build
```

### 2. Stop & Restart Services
```bash
# Stop and remove all running containers and networks
docker compose down

# Stop containers without removing them
docker compose stop

# Resume stopped containers
docker compose start

# Restart all services (or a specific service like incident-tracker-api)
docker compose restart
docker compose restart incident-tracker-api
```

### 3. Check Service Status
```bash
docker compose ps
```

### 4. View Real-Time Logs
```bash
# View aggregated stream of all logs
docker compose logs -f

# View only Incident Tracker API logs
docker compose logs -f incident-tracker-api

# View only Kibana Demo API logs
docker compose logs -f kibana-demo-api
```

### 5. Full Reset (Wipe Databases & Caches)
Wipes all persistent volumes, removes containers, built images, and clears builder cache for a completely clean start:
```bash
# Stop and delete all containers, volumes, networks, and images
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

---

## Sequential Image Pull (If `docker compose up` Hits TLS Timeout)

If pulling all images simultaneously causes a `TLS handshake timeout`, pull the base images one by one and then start the stack:

```powershell
docker pull node:20-alpine
docker pull mysql:8.0
docker pull docker.elastic.co/beats/filebeat:8.15.3
docker pull docker.elastic.co/kibana/kibana:8.15.3
docker pull docker.elastic.co/elasticsearch/elasticsearch:8.15.3
docker compose up -d --build
```
