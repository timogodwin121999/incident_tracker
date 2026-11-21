import cron from 'node-cron';
import pool from '../config/db.js';
import dotenv from 'dotenv';
dotenv.config();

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
            { match: { 'log.level': 'fatal' } }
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

    let insertedCount = 0;

    for (const hit of hits) {
      const src = hit._source || {};
      const correlationId = src['request.id'] || src.correlation_id || hit._id;
      const serviceName = src['service.name'] || 'user-management-api';
      const message = src.message || '';
      const rawLogStr = JSON.stringify(src);
      const isoDateTime = src['@timestamp'] || new Date().toISOString();
      const mysqlDateTime = toMySQLDateTime(isoDateTime);

      let errorMessage = null;
      let stackTrace = null;

      if (src.error) {
        if (typeof src.error === 'string') {
          errorMessage = src.error;
        } else {
          errorMessage = src.error.message || null;
          stackTrace = src.error.stack || null;
        }
      }

      if (!errorMessage && message) {
        errorMessage = message;
      }

      let httpMethod = src['http.request.method'] || src.method || null;
      if (!httpMethod) {
        httpMethod = extractMethod(message);
      }
      httpMethod = (httpMethod || 'UNKNOWN').toUpperCase();

      const statusCode = src['http.response.status_code'] || null;

      // Duplicate prevention: avoid inserting duplicate logs for the same correlation_id and message
      const [existing] = await pool.query(
        'SELECT id FROM incidents WHERE correlation_id = ? AND (message = ? OR date_time = ?) LIMIT 1',
        [correlationId, message, mysqlDateTime]
      );

      if (existing.length === 0) {
        await pool.query(
          `INSERT INTO incidents 
           (correlation_id, service_name, message, error_message, stack_trace, http_method, status_code, date_time, status, raw_log) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
          [
            correlationId,
            serviceName,
            message,
            errorMessage,
            stackTrace,
            httpMethod,
            statusCode,
            mysqlDateTime,
            rawLogStr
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
