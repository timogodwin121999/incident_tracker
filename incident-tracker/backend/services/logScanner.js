import cron from 'node-cron';
import pool from '../config/db.js';
import { syncAndMapRepo, getCachedRepoContext } from './repoSyncService.js';
import { sanitizeObject, formatChronologicalTimeline } from './logSanitizer.js';
import { analyzeIncidentWithGemini, saveIncidentAiReview } from './geminiStructuredService.js';
import { sendIncidentEmailAlert, extractRoute } from './emailService.js';
import { emitApplicationGenesisLog, syncKibanaDashboard } from './kibanaService.js';

export const ES_URL = process.env.ELASTICSEARCH_URL || 'http://elasticsearch:9200';

// Per-application execution lock & active cron tasks map
const activeAppLocks = new Set();
const scheduledCronTasks = new Map();

export function getCronScheduleStatus() {
  return scheduledCronTasks;
}

export function getTimeRangeFromCron(cronExpr = '* * * * *') {
  const parts = String(cronExpr).trim().split(/\s+/);
  const minutePart = parts[0] || '*';
  // Add a +2 minute overlap buffer to account for Filebeat harvest/flush delay;
  // MySQL correlation_id deduplication prevents any duplicate incidents.
  if (minutePart === '*') return 'now-3m';
  const stepMatch = minutePart.match(/^\*\/(\d+)$/);
  if (stepMatch) {
    const mins = parseInt(stepMatch[1], 10);
    return `now-${Math.max(3, mins + 2)}m`;
  }
  if (minutePart === '0' && parts[1] === '*') return 'now-65m';
  return 'now-5m';
}

export function toMySQLDateTime(isoStr) {
  if (!isoStr) return null;
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function extractMethod(str) {
  if (!str) return 'UNKNOWN';
  const m = str.match(/\b(GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD)\b/i);
  return m ? m[1].toUpperCase() : 'UNKNOWN';
}

/**
 * Accurately parses stack trace and log messages to identify genuine repository source files.
 * Maps application / container paths directly to repository relative paths.
 */
export function parseStackTrace(stackTrace, serviceName = 'network-operations', message = '') {
  const resolveAppBackendFolder = (svc) => {
    if (svc === 'incident-tracker-api') return 'incident-tracker/backend/';
    if (svc && !['user-management-api', 'unknown', 'sampleTestApplication'].includes(svc)) {
      return `${svc}/backend/`;
    }
    return 'network-operations/backend/';
  };
  const appBackendFolder = resolveAppBackendFolder(serviceName);

  if (stackTrace) {
    const lines = stackTrace.split('\n');
    for (const line of lines) {
      if (!line.includes('at ')) continue;
      if (line.includes('node:') || line.includes('node_modules/')) continue;

      const match = line.match(/at (?:async )?(?:[a-zA-Z0-9_\$<>.]+\s+\()?([^()]+?):(\d+):(\d+)\)?/);
      if (match) {
        let rawPath = match[1].trim().replace(/\\/g, '/');
        const funcMatch = line.match(/at (?:async )?([a-zA-Z0-9_\$<>.]+)\s+\(/);
        const funcName = funcMatch ? funcMatch[1] : null;
        const lineNum = parseInt(match[2], 10);
        const colNum = match[3] ? parseInt(match[3], 10) : null;

        let repoPath = rawPath;
        if (repoPath.startsWith('file:///app/')) {
          repoPath = appBackendFolder + repoPath.replace(/^file:\/\/\/app\//, '');
        } else if (repoPath.startsWith('/app/')) {
          repoPath = appBackendFolder + repoPath.replace(/^\/app\//, '');
        } else if (repoPath.startsWith('network-operations/')) {
          repoPath = 'network-operations/backend/' + repoPath.replace(/^network-operations\//, '');
        } else if (repoPath.startsWith('payment-network/')) {
          repoPath = 'payment-network/backend/' + repoPath.replace(/^payment-network\//, '');
        } else if (repoPath.startsWith('user-management-api/')) {
          repoPath = appBackendFolder + repoPath.replace(/^user-management-api\//, '');
        } else if (repoPath.includes('network-operations/')) {
          repoPath = repoPath.slice(repoPath.indexOf('network-operations/'));
        } else if (repoPath.includes('payment-network/')) {
          repoPath = repoPath.slice(repoPath.indexOf('payment-network/'));
        } else if (repoPath.includes('incident-tracker/')) {
          repoPath = repoPath.slice(repoPath.indexOf('incident-tracker/'));
        } else if (repoPath.startsWith('src/')) {
          repoPath = appBackendFolder + repoPath;
        }

        return {
          functionName: funcName,
          rawPath,
          repoPath,
          lineNumber: lineNum,
          columnNumber: colNum,
          fileName: repoPath.split('/').pop()
        };
      }
    }
  }

  if (message) {
    const logMatch = message.match(/::\s*([a-zA-Z0-9_\-\.]+)\.js\s*::\s*([a-zA-Z0-9_\-]+)/);
    if (logMatch) {
      const fileName = `${logMatch[1]}.js`;
      const funcName = logMatch[2];

      let repoPath = `${appBackendFolder}src/controllers/${fileName}`;
      if (fileName.includes('routes') || fileName.includes('simulate')) {
        repoPath = `${appBackendFolder}src/routes/${fileName}`;
      } else if (fileName.includes('helper')) {
        repoPath = `${appBackendFolder}src/helpers/${fileName}`;
      } else if (fileName.includes('service')) {
        repoPath = `${appBackendFolder}src/services/${fileName}`;
      } else if (fileName.includes('Handler') || fileName.includes('Logger') || fileName.includes('middleware')) {
        repoPath = `${appBackendFolder}src/middleware/${fileName}`;
      } else if (fileName.includes('logger') || fileName.includes('database') || fileName.includes('config')) {
        repoPath = `${appBackendFolder}src/config/${fileName}`;
      } else if (fileName === 'server.js' || fileName === 'app.js') {
        repoPath = `${appBackendFolder}src/${fileName}`;
      }

      return {
        functionName: funcName,
        rawPath: fileName,
        repoPath,
        lineNumber: 1,
        columnNumber: 1,
        fileName,
        searchFunction: funcName
      };
    }
  }

  return null;
}

/**
 * Fetch full chronological timeline of logs matching a correlationId
 */
export async function fetchCorrelationTimeline(correlationId) {
  if (!correlationId || correlationId === 'N/A') {
    return { timelineText: 'No correlation ID associated with this incident.', hits: [] };
  }

  try {
    const query = {
      size: 100,
      sort: [{ '@timestamp': 'asc' }],
      query: {
        bool: {
          should: [
            { term: { 'request.id.keyword': correlationId } },
            { term: { 'request.id': correlationId } },
            { term: { 'correlation_id.keyword': correlationId } },
            { term: { 'correlation_id': correlationId } },
            { match_phrase: { 'request.id': correlationId } },
            { match_phrase: { 'correlation_id': correlationId } },
            { match_phrase: { 'message': correlationId } }
          ],
          minimum_should_match: 1
        }
      }
    };

    const res = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query)
    });

    if (!res.ok) {
      return { timelineText: 'Could not fetch correlated logs from Elasticsearch.', hits: [] };
    }

    const data = await res.json();
    const hits = data.hits?.hits || [];
    const timelineText = formatChronologicalTimeline(hits);

    return { timelineText, hits };
  } catch (err) {
    console.warn('[LogScanner] fetchCorrelationTimeline error:', err.message);
    return { timelineText: `Error retrieving correlated logs: ${err.message}`, hits: [] };
  }
}

/**
 * Main Cron Execution Pipeline
 * Phase 1: Repo Sync & Map (checks commit hash, cached in 1ms if SHA unchanged)
 * Phase 2: Kibana Log Collection & Deduplication (0 errors -> exits immediately; groups by correlationId)
 * Phase 3: Single-Shot Gemini Analysis & Output (static prompt top + dynamic bottom, stores structured fix)
 */
export async function executeCronScan(timeRange = 'now-1m', appConfig = null) {
  const lockKey = appConfig?.app_name || '__global__';
  if (activeAppLocks.has(lockKey)) {
    console.log(`[Cron] [${new Date().toISOString()}] Previous scan for "${lockKey}" still in progress. Skipping tick.`);
    return { locked: true, app_name: lockKey };
  }

  activeAppLocks.add(lockKey);
  const tickStartTime = Date.now();

  try {
    // =========================================================================
    // PHASE 1: Startup & Every-Minute Repo Prep
    // =========================================================================
    let repoContext;
    try {
      repoContext = await syncAndMapRepo();
    } catch (repoErr) {
      console.warn(`[Cron] Repo sync warning (${repoErr.message}). Using memory or disk cache.`);
      repoContext = getCachedRepoContext() || { repoMap: '', codeBundle: '', sha: 'unknown' };
    }

    // =========================================================================
    // PHASE 2: Kibana Log Collection & Deduplication (Per Application if configured)
    // =========================================================================
    const targetAppName = appConfig?.app_name || null;
    console.log(`[Cron] [${new Date().toISOString()}] Querying Elasticsearch for errors (App: ${targetAppName || 'ALL'}, Filter: ${timeRange})...`);

    const filters = [
      {
        range: {
          '@timestamp': { gte: timeRange }
        }
      }
    ];

    if (targetAppName) {
      filters.push({
        bool: {
          should: [
            { term: { 'service.name': targetAppName } },
            { term: { 'service.name.keyword': targetAppName } }
          ],
          minimum_should_match: 1
        }
      });
    }

    const errorQuery = {
      size: 100,
      sort: [{ '@timestamp': 'desc' }],
      query: {
        bool: {
          should: [
            { term: { 'log.level': 'error' } },
            { term: { 'log.level.keyword': 'error' } },
            { match: { 'log.level': 'error' } },
            { term: { 'log.level': 'fatal' } },
            { term: { 'log.level.keyword': 'fatal' } },
            { match: { 'log.level': 'fatal' } },
            { range: { 'http.response.status_code': { gte: 500 } } }
          ],
          minimum_should_match: 1,
          filter: filters
        }
      }
    };

    const esResponse = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(errorQuery)
    });

    if (!esResponse.ok) {
      console.error(`[Elasticsearch] Failed to fetch logs: ${esResponse.status} ${esResponse.statusText}`);
      if (appConfig?.id) {
        await pool.query(
          `UPDATE applications SET last_scanned_at = NOW(), last_scan_status = 'ES_ERROR' WHERE id = ?`,
          [appConfig.id]
        ).catch(() => {});
      }
      return { inserted: 0, error: 'Elasticsearch query failed' };
    }

    const esData = await esResponse.json();
    const hits = esData.hits?.hits || [];

    // 0 errors found: Cron exits immediately (0 Gemini tokens spent!)
    if (hits.length === 0) {
      console.log(`[Cron] 0 error logs found for "${targetAppName || 'ALL'}" in ${timeRange}. Exiting immediately (0 Gemini tokens spent).`);
      if (appConfig?.id) {
        await pool.query(
          `UPDATE applications SET last_scanned_at = NOW(), last_scan_status = 'OK (0 errors)' WHERE id = ?`,
          [appConfig.id]
        ).catch(() => {});
      }
      return { inserted: 0, totalHits: 0, app_name: targetAppName };
    }

    // Group hits strictly by correlationId.
    // Even if multiple functions in the execution chain log errors for the same request,
    // they belong to the SAME request lifecycle and form EXACTLY 1 incident!
    const groupedByCorrelation = new Map();
    for (const hit of hits) {
      const src = hit._source || {};
      const correlationId = src['request.id'] || src.correlation_id || src.correlationId || hit._id;
      if (!groupedByCorrelation.has(correlationId)) {
        groupedByCorrelation.set(correlationId, []);
      }
      groupedByCorrelation.get(correlationId).push(hit);
    }

    let insertedCount = 0;

    for (const [correlationId, corrHits] of groupedByCorrelation.entries()) {
      // Deduplication against database: check if correlationId already recorded
      const [existing] = await pool.query(
        'SELECT id, status FROM incidents WHERE correlation_id = ? LIMIT 1',
        [correlationId]
      );

      if (existing.length > 0) {
        // Already analyzed? Skip so a recurring bug doesn't burn Gemini tokens every minute!
        continue;
      }

      // Pick richest log for primary incident representation
      const primaryHit = corrHits.find(h => {
        const s = h._source || {};
        return (s.error?.stack || s['error.stack'] || s.error?.message || s['error.message']);
      }) || corrHits[0];

      const primarySrc = primaryHit._source || {};
      const logId = primaryHit._id || `${correlationId}-${Date.now()}`;
      const serviceName = primarySrc['service.name'] || appConfig?.app_name || 'network-operations';
      const appName = appConfig?.display_name || appConfig?.app_name || serviceName;

      let httpMethod = null;
      let urlPath = null;
      let statusCode = null;

      for (const h of corrHits) {
        const s = h._source || {};
        if (!httpMethod) httpMethod = s['http.request.method'] || s.method || extractMethod(s.message);
        if (!urlPath) {
          urlPath = s['url.path'] || s.url || s.path || s.originalUrl || s['http.request.url'] || s['http.url'] || extractRoute(s.message);
        }
        if (!statusCode && (s['http.response.status_code'] || s.statusCode)) {
          statusCode = s['http.response.status_code'] || s.statusCode;
        }
      }

      const message = primarySrc.message || 'Error occurred';
      if (!httpMethod) httpMethod = extractMethod(message);
      if (!urlPath) urlPath = extractRoute(message) || extractRoute(primarySrc.error?.message);

      // Fetch Full Request Timeline for this new correlationId
      const { timelineText, hits: timelineHits } = await fetchCorrelationTimeline(correlationId);

      // Extract HTTP method, path, status from timeline if still missing
      if (!httpMethod || httpMethod === 'UNKNOWN' || !urlPath || !statusCode) {
        for (const th of timelineHits) {
          const s = th._source || {};
          if ((!httpMethod || httpMethod === 'UNKNOWN') && (s['http.request.method'] || s.method)) {
            httpMethod = s['http.request.method'] || s.method;
          }
          if (!urlPath && (s['url.path'] || s.url || s.path)) {
            urlPath = s['url.path'] || s.url || s.path;
          }
          if (!statusCode && (s['http.response.status_code'] || s.statusCode)) {
            statusCode = s['http.response.status_code'] || s.statusCode;
          }
        }
      }

      if (!httpMethod) httpMethod = 'UNKNOWN';
      const errorMessage = primarySrc.error?.message || primarySrc['error.message'] || primarySrc.message || null;
      const stackTrace = primarySrc.error?.stack || primarySrc['error.stack'] || null;

      if (!statusCode && errorMessage) {
        const scMatch = errorMessage.match(/\b(5\d\d|4\d\d)\b/);
        if (scMatch) statusCode = parseInt(scMatch[1], 10);
      }
      if (!statusCode) statusCode = 500;

      const dateTime = toMySQLDateTime(primarySrc['@timestamp']);
      const sanitizedRawLog = JSON.stringify(sanitizeObject(primarySrc));

      // =========================================================================
      // PHASE 3: Single-Shot Gemini Analysis & Output
      // =========================================================================
      console.log(`[Cron] Calling Single-Shot Gemini Analyzer for new Incident (correlationId: ${correlationId})...`);

      const geminiResult = await analyzeIncidentWithGemini({
        repoMap: repoContext.repoMap,
        codeBundle: repoContext.codeBundle,
        serviceName,
        correlationId,
        httpMethod,
        urlPath,
        statusCode,
        errorMessage,
        stackTrace,
        chronologicalTimeline: timelineText
      });

      const analysis = geminiResult.analysis || {};
      const emailSummary = analysis.emailSummary || analysis.rootCause || 'Root cause not determined';
      const rootCause = analysis.rootCause || 'Root cause not determined';
      const executionFlow = analysis.executionFlow || 'Execution flow not determined';
      const affectedFilesJson = JSON.stringify(analysis.affectedFiles || []);
      const suggestedDescription = analysis.suggestedDescription || analysis.suggestedFix || 'Fix strategy determined by Gemini';
      const snippetFix = analysis.snippetFix || null;
      const fixTargetCode = analysis.targetBlock || null;
      const fixReplacementCode = analysis.replacementBlock || null;
      const fixFilePath = analysis.filePath || null;
      const fixNewCode = analysis.fullPatchedFile || null;
      const fixPatch = snippetFix;
      const aiReviewModel = geminiResult.modelUsed || 'gemini-autonomous';

      // Save core incident metadata into incidents table (AI review & fixes are stored strictly in incident_ai_reviews)
      const [insertResult] = await pool.query(
        `INSERT INTO incidents (
          log_id, correlation_id, service_name, app_name, message, error_message,
          stack_trace, http_method, url_path, status_code, date_time, status, raw_log
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
        [
          logId,
          correlationId,
          serviceName,
          appConfig?.app_name || serviceName,
          message,
          errorMessage,
          stackTrace,
          httpMethod,
          urlPath,
          statusCode,
          dateTime,
          sanitizedRawLog
        ]
      );

      insertedCount++;
      const newIncidentId = insertResult.insertId;

      // Save FULL Picture, Code Analysis, Unified Diff, Complete Fix & PR Description into incident_ai_reviews (FK -> incidents.id)
      await saveIncidentAiReview({
        incidentId: newIncidentId,
        appName: appConfig?.app_name || serviceName,
        modelUsed: aiReviewModel,
        analysis
      });

      console.log(`[Cron] Incident #${newIncidentId} recorded for app "${appName}" with full PR review saved in incident_ai_reviews.`);

      // Send Concise Email Alert (keeps email lightweight while full PR details live in incident_ai_reviews):
      sendIncidentEmailAlert({
        id: newIncidentId,
        correlationId,
        serviceName,
        appName,
        alertEmail: appConfig?.alert_email || null,
        message,
        errorMessage,
        stackTrace,
        httpMethod,
        urlPath,
        statusCode,
        dateTime,
        rootCause: emailSummary,
        executionFlow,
        suggestedFix: suggestedDescription,
        snippetFix,
        fixPatch,
        fixFilePath
      }).catch(mailErr => {
        console.error(`[Email Alert Warning] Could not send email for INC-${newIncidentId}:`, mailErr.message);
      });
    }

    if (appConfig?.id) {
      const scanStatus = insertedCount > 0 ? `INCIDENT (${insertedCount} new)` : `OK (${hits.length} checked)`;
      await pool.query(
        `UPDATE applications SET last_scanned_at = NOW(), last_scan_status = ? WHERE id = ?`,
        [scanStatus, appConfig.id]
      ).catch(() => {});
    }

    const elapsedTotal = Date.now() - tickStartTime;
    console.log(`[Cron] [${new Date().toISOString()}] Scan for "${targetAppName || 'ALL'}" completed in ${elapsedTotal}ms. Inserted ${insertedCount} new incident(s).`);
    return { inserted: insertedCount, totalHits: hits.length, app_name: targetAppName };
  } catch (err) {
    console.error('[Cron] Error executing cron scan:', err.message);
    if (appConfig?.id) {
      await pool.query(
        `UPDATE applications SET last_scanned_at = NOW(), last_scan_status = 'SCAN_ERROR' WHERE id = ?`,
        [appConfig.id]
      ).catch(() => {});
    }
    return { inserted: 0, error: err.message };
  } finally {
    activeAppLocks.delete(lockKey);
  }
}

/**
 * Backwards-compatible export for existing routes (scans all active apps or global)
 */
export async function scanKibanaLogs(timeRange = 'now-1m') {
  return executeCronScan(timeRange, null);
}

/**
 * Dynamically syncs node-cron tasks with all ACTIVE applications in the database.
 */
export async function syncApplicationCrons() {
  // Stop all existing scheduled tasks
  for (const [appId, task] of scheduledCronTasks.entries()) {
    try {
      task.stop();
    } catch (e) {}
    scheduledCronTasks.delete(appId);
  }

  try {
    const [apps] = await pool.query("SELECT * FROM applications WHERE status = 'ACTIVE'");
    for (const app of apps) {
      if (!cron.validate(app.cron_interval)) {
        console.warn(`[CronManager] Invalid cron_interval "${app.cron_interval}" for app "${app.app_name}". Skipping.`);
        continue;
      }

      const timeRange = getTimeRangeFromCron(app.cron_interval);
      const task = cron.schedule(
        app.cron_interval,
        async () => {
          await executeCronScan(timeRange, app);
        }
      );
      scheduledCronTasks.set(app.id, task);
      console.log(`[CronManager] Scheduled "${app.app_name}" (${app.display_name}) at "${app.cron_interval}" (window: ${timeRange})`);
    }
  } catch (err) {
    console.error('[CronManager] Failed to sync application crons:', err.message);
  }
}

/**
 * Initialize dynamic per-application cron jobs & emit genesis logs for seeded apps
 */
export async function startLogScannerCron() {
  // Phase 1 startup sync so local-repo-mirror & REPO_MAP.md are fresh immediately
  try {
    await syncAndMapRepo();
  } catch (err) {
    console.warn('[CronManager] Initial RepoSync warning:', err.message);
  }

  await syncApplicationCrons();

  // Ensure seeded applications appear in Kibana immediately on startup
  try {
    const [apps] = await pool.query("SELECT * FROM applications WHERE status = 'ACTIVE'");
    for (const app of apps) {
      await emitApplicationGenesisLog(app);
    }
    await syncKibanaDashboard(null);
  } catch (err) {
    console.warn('[CronManager] Initial Kibana sync warning:', err.message);
  }
}
