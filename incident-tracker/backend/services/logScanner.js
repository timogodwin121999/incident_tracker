import cron from 'node-cron';
import pool from '../config/db.js';
import { syncAndMapRepo, getCachedRepoContext } from './repoSyncService.js';
import { sanitizeObject, formatChronologicalTimeline } from './logSanitizer.js';
import { analyzeIncidentWithGemini } from './geminiStructuredService.js';
import { sendIncidentEmailAlert, extractRoute } from './emailService.js';

export const ES_URL = process.env.ELASTICSEARCH_URL || 'http://elasticsearch:9200';

// Global execution lock: ensures two cron ticks never overlap if an incident takes longer than 60s
let isCronLocked = false;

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
export function parseStackTrace(stackTrace, serviceName = 'user-management-api', message = '') {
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
        if (repoPath.startsWith('user-management-api/')) {
          repoPath = 'kibana-logging-demo/backend/' + repoPath.replace(/^user-management-api\//, '');
        } else if (repoPath.startsWith('/app/')) {
          repoPath = (serviceName === 'incident-tracker-api' ? 'incident-tracker/backend/' : 'kibana-logging-demo/backend/') + repoPath.replace(/^\/app\//, '');
        } else if (repoPath.includes('kibana-logging-demo/')) {
          repoPath = repoPath.slice(repoPath.indexOf('kibana-logging-demo/'));
        } else if (repoPath.includes('incident-tracker/')) {
          repoPath = repoPath.slice(repoPath.indexOf('incident-tracker/'));
        } else if (repoPath.startsWith('src/')) {
          repoPath = 'kibana-logging-demo/backend/' + repoPath;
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
      
      let repoPath = `kibana-logging-demo/backend/src/controllers/${fileName}`;
      if (fileName.includes('routes') || fileName.includes('simulate')) {
        repoPath = `kibana-logging-demo/backend/src/routes/${fileName}`;
      } else if (fileName.includes('Handler') || fileName.includes('Logger') || fileName.includes('middleware')) {
        repoPath = `kibana-logging-demo/backend/src/middleware/${fileName}`;
      } else if (fileName.includes('logger') || fileName.includes('database') || fileName.includes('config')) {
        repoPath = `kibana-logging-demo/backend/src/config/${fileName}`;
      } else if (fileName === 'server.js' || fileName === 'app.js') {
        repoPath = `kibana-logging-demo/backend/src/${fileName}`;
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
export async function executeCronScan(timeRange = 'now-1m') {
  if (isCronLocked) {
    console.log(`[Cron] [${new Date().toISOString()}] Previous scan still in progress. Skipping tick to prevent overlapping.`);
    return { locked: true };
  }

  isCronLocked = true;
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
    // PHASE 2: Kibana Log Collection & Deduplication
    // =========================================================================
    console.log(`[Cron] [${new Date().toISOString()}] Querying Elasticsearch for errors (Filter: ${timeRange})...`);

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
          filter: [
            {
              range: {
                '@timestamp': { gte: timeRange }
              }
            }
          ]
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
      return { inserted: 0, error: 'Elasticsearch query failed' };
    }

    const esData = await esResponse.json();
    const hits = esData.hits?.hits || [];

    // 0 errors found: Cron exits immediately (0 Gemini tokens spent!)
    if (hits.length === 0) {
      console.log(`[Cron] 0 error logs found in ${timeRange}. Exiting immediately (0 Gemini tokens spent).`);
      return { inserted: 0, totalHits: 0 };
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
        'SELECT id, status, ai_review FROM incidents WHERE correlation_id = ? LIMIT 1',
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
      const serviceName = primarySrc['service.name'] || 'user-management-api';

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
        correlationId,
        httpMethod,
        urlPath,
        statusCode,
        errorMessage,
        stackTrace,
        chronologicalTimeline: timelineText
      });

      const analysis = geminiResult.analysis || {};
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

      // Assemble human-readable AI review markdown for dashboard compatibility
      const aiReviewMarkdown = `### 🔍 1. Root Cause Analysis
${rootCause}

### 🗺️ 2. Request Execution Flow
${executionFlow}

### 🛠️ 3. Proposed Fix & Patch Strategy
${suggestedDescription}

### 💻 4. Code Diff Snippet
\`\`\`diff
${snippetFix || '(Snippet not generated)'}
\`\`\``;

      // Save Incident + Gemini Structured Fix into Database
      const [insertResult] = await pool.query(
        `INSERT INTO incidents (
          log_id, correlation_id, service_name, message, error_message,
          stack_trace, http_method, url_path, status_code, date_time, status, raw_log,
          ai_review, ai_review_model, root_cause, execution_flow, affected_files,
          suggested_fix, snippet_fix, fix_patch, fix_file_path, fix_target_code, fix_replacement_code, fix_new_code
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          logId,
          correlationId,
          serviceName,
          message,
          errorMessage,
          stackTrace,
          httpMethod,
          urlPath,
          statusCode,
          dateTime,
          sanitizedRawLog,
          aiReviewMarkdown,
          aiReviewModel,
          rootCause,
          executionFlow,
          affectedFilesJson,
          suggestedDescription,
          snippetFix,
          fixPatch,
          fixFilePath,
          fixTargetCode,
          fixReplacementCode,
          fixNewCode
        ]
      );

      insertedCount++;
      const newIncidentId = insertResult.insertId;
      console.log(`[Cron] Incident #${newIncidentId} recorded with cached Gemini structured fix.`);

      // Send Alert Email:
      // Includes error details, root cause, execution flow, AND suggested code fix snippet in the email!
      // Action button triggers PR creation on demand using the cached fix.
      sendIncidentEmailAlert({
        id: newIncidentId,
        correlationId,
        serviceName,
        message,
        errorMessage,
        stackTrace,
        httpMethod,
        urlPath,
        statusCode,
        dateTime,
        rootCause,
        executionFlow,
        suggestedFix: suggestedDescription,
        snippetFix,
        fixPatch,
        fixFilePath
      }).catch(mailErr => {
        console.error(`[Email Alert Warning] Could not send email for INC-${newIncidentId}:`, mailErr.message);
      });
    }

    const elapsedTotal = Date.now() - tickStartTime;
    console.log(`[Cron] [${new Date().toISOString()}] Scan completed in ${elapsedTotal}ms. Inserted ${insertedCount} new incident(s).`);
    return { inserted: insertedCount, totalHits: hits.length };
  } catch (err) {
    console.error('[Cron] Error executing cron scan:', err.message);
    return { inserted: 0, error: err.message };
  } finally {
    isCronLocked = false;
  }
}

/**
 * Backwards-compatible export for existing routes
 */
export async function scanKibanaLogs(timeRange = 'now-1m') {
  return executeCronScan(timeRange);
}

/**
 * Initialize 1-minute background cron job
 */
export function startLogScannerCron() {
  cron.schedule('* * * * *', async () => {
    await executeCronScan('now-1m');
  });
  console.log('[Cron] Scheduled to run every 1 minute (* * * * *), filtering strictly past 1 minute logs (now-1m)');
}
