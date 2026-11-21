import cron from 'node-cron';
import pool from '../config/db.js';

export const ES_URL = process.env.ELASTICSEARCH_URL || 'http://localhost:9200';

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
 * Maps application / container paths directly to GitHub repository relative paths for accurate source code viewing.
 */
export function parseStackTrace(stackTrace, serviceName = 'user-management-api', message = '') {
  // 1. Primary: Parse from standard V8 stack trace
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

        // Map container / service path to GitHub repository relative path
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

  // 2. Fallback: Parse from log message pattern "appName :: fileName.js :: functionName :: ..."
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
 * Core scan function: Fetches error logs strictly from the past 1 minute from Elasticsearch
 */
export async function scanKibanaLogs(timeRange = 'now-1m') {
  console.log(`[Cron] [${new Date().toISOString()}] Scanning Kibana / Elasticsearch logs table (Filter: past 1 minute: ${timeRange})...`);
  
  try {
    const query = {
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
                '@timestamp': {
                  gte: timeRange
                }
              }
            }
          ]
        }
      }
    };

    const response = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query)
    });

    if (!response.ok) {
      console.error(`[Elasticsearch] Failed to fetch logs: ${response.status} ${response.statusText}`);
      return { inserted: 0, error: 'Elasticsearch query failed' };
    }

    const data = await response.json();
    const hits = data.hits?.hits || [];

    // Group hits by correlationId so we only create 1 incident per correlation ID (failed request)
    const grouped = new Map();
    for (const hit of hits) {
      const src = hit._source || {};
      const correlationId = src['request.id'] || src.correlation_id || hit._id;
      if (!grouped.has(correlationId)) {
        grouped.set(correlationId, []);
      }
      grouped.get(correlationId).push(hit);
    }

    let insertedCount = 0;

    for (const [correlationId, corrHits] of grouped.entries()) {
      // Pick the richest log for incident description (prefer log with stack_trace / explicit error)
      const primaryHit = corrHits.find(h => {
        const s = h._source || {};
        return (s.error?.stack || s['error.stack'] || s.error?.message || s['error.message']);
      }) || corrHits[0];

      const primarySrc = primaryHit._source || {};
      const logId = primaryHit._id || `${correlationId}-${Date.now()}`;
      const serviceName = primarySrc['service.name'] || 'user-management-api';

      // Find any hit in this correlation that has http method, path, status_code
      let httpMethod = null;
      let urlPath = null;
      let statusCode = null;
      for (const h of corrHits) {
        const s = h._source || {};
        if (!httpMethod) httpMethod = s['http.request.method'] || s.method || extractMethod(s.message);
        if (!urlPath && (s['url.path'] || s.url || s.path)) urlPath = s['url.path'] || s.url || s.path;
        if (!statusCode && (s['http.response.status_code'] || s.statusCode)) {
          statusCode = s['http.response.status_code'] || s.statusCode;
        }
      }

      const message = primarySrc.message || 'Error occurred';
      if (!httpMethod) httpMethod = extractMethod(message);

      // If method is still not found, query ES for any request logs matching this correlation ID
      if (!httpMethod && correlationId && correlationId !== 'N/A') {
        try {
          const corrRes = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              size: 5,
              query: {
                bool: {
                  should: [
                    { term: { 'request.id.keyword': correlationId } },
                    { match_phrase: { 'request.id': correlationId } },
                    { term: { 'correlation_id.keyword': correlationId } },
                    { match_phrase: { 'correlation_id': correlationId } }
                  ],
                  minimum_should_match: 1
                }
              }
            })
          });
          if (corrRes.ok) {
            const corrData = await corrRes.json();
            for (const h of corrData.hits?.hits || []) {
              const s = h._source || {};
              const foundMethod = s['http.request.method'] || s.method || extractMethod(s.message);
              if (foundMethod) {
                httpMethod = foundMethod;
                if (!urlPath) urlPath = s['url.path'] || s.url || s.path;
                break;
              }
            }
          }
        } catch (e) {
          // ignore lookup error
        }
      }

      if (!httpMethod) httpMethod = 'UNKNOWN';
      const errorMessage = primarySrc.error?.message || primarySrc['error.message'] || primarySrc.message || null;
      const stackTrace = primarySrc.error?.stack || primarySrc['error.stack'] || null;
      const dateTime = toMySQLDateTime(primarySrc['@timestamp']);
      const rawLog = JSON.stringify(primarySrc);

      // Check if incident already exists for this correlation ID or log_id
      const [existing] = await pool.query(
        'SELECT id, stack_trace, status_code FROM incidents WHERE correlation_id = ? OR log_id = ? LIMIT 1',
        [correlationId, logId]
      );

      if (existing.length > 0) {
        // Incident already exists - enrich if stack_trace or status_code was missing
        if ((stackTrace && !existing[0].stack_trace) || (statusCode && !existing[0].status_code)) {
          await pool.query(
            `UPDATE incidents 
             SET stack_trace = COALESCE(?, stack_trace), 
                 status_code = COALESCE(?, status_code),
                 http_method = CASE WHEN http_method = 'UNKNOWN' THEN ? ELSE http_method END
             WHERE id = ?`,
            [stackTrace, statusCode, httpMethod, existing[0].id]
          );
        }
      } else {
        // Create exactly 1 incident for this correlation ID
        await pool.query(
          `INSERT INTO incidents (
            log_id, correlation_id, service_name, message, error_message,
            stack_trace, http_method, url_path, status_code, date_time, status, raw_log
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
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
            rawLog
          ]
        );
        insertedCount++;
      }
    }

    console.log(`[Cron] [${new Date().toISOString()}] Scan completed. Inserted ${insertedCount} new incident(s).`);
    return { inserted: insertedCount, totalHits: hits.length };
  } catch (err) {
    console.error('[Elasticsearch] Error querying Kibana logs:', err.message);
    return { inserted: 0, error: err.message };
  }
}

/**
 * Initialize 1-minute background cron job
 */
export function startLogScannerCron() {
  cron.schedule('* * * * *', async () => {
    await scanKibanaLogs('now-1m');
  });
  console.log('[Cron] Scheduled to run every 1 minute (* * * * *), filtering strictly past 1 minute logs (now-1m)');
}
