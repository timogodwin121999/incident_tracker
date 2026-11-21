import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import cron from 'node-cron';

// Strict Port 3011 for Incident Tracker API
const PORT = parseInt(process.env.PORT, 10) || 3011;
const ES_URL = process.env.ELASTICSEARCH_URL || 'http://localhost:9200';

// GitHub Integration
const GITHUB_OWNER = process.env.GITHUB_OWNER || 'timogodwin121999';
const GITHUB_REPO = process.env.GITHUB_REPO || 'incident_tracker';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';

// Google Gemini LLM Integration
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';

// MySQL Connection to incident_tracker database
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'rootpassword',
  database: process.env.DB_NAME || 'incident_tracker',
  waitForConnections: true,
  connectionLimit: 10,
});

const app = express();
app.use(cors());
app.use(express.json());

function toMySQLDateTime(isoStr) {
  if (!isoStr) return new Date().toISOString().slice(0, 19).replace('T', ' ');
  const d = new Date(isoStr);
  return isNaN(d.getTime()) 
    ? new Date().toISOString().slice(0, 19).replace('T', ' ')
    : d.toISOString().slice(0, 19).replace('T', ' ');
}

function extractMethod(str) {
  if (!str) return null;
  const match = str.match(/\b(GET|POST|PUT|DELETE|PATCH)\b/i);
  return match ? match[1].toUpperCase() : null;
}

// Parser for stack traces to pinpoint the exact file and line in the GitHub repository
export function parseStackTrace(stackTrace, serviceName = 'user-management-api', message = '') {
  if (stackTrace) {
    const cleaned = stackTrace.replace(/\\n/g, '\n');
    const lines = cleaned.split('\n');

    for (const line of lines) {
      if (!line.includes('at ')) continue;
      if (line.includes('node:internal') || line.includes('node_modules') || line.includes('express/lib') || line.includes('mysql2/lib')) continue;

      // Matches: at [func] (path:line:col) or at path:line:col
      const match = line.match(/(?:at\s+(?:async\s+)?([^\s(]+)?\s*\(?|^\s*)(?:file:\/\/)?([^:()]+):(\d+):?(\d+)?\)?/);
      if (match) {
        const funcName = match[1] || 'anonymous';
        let rawPath = match[2].trim().replace(/\\/g, '/');
        const lineNum = parseInt(match[3], 10);
        const colNum = match[4] ? parseInt(match[4], 10) : null;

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

// Core scan function: Fetches error logs strictly from the past 1 minute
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
                  gte: timeRange // ONLY fetch error logs from the past 1 minute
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
      return { success: false, error: `ES response status ${response.status}` };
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

    let newIncidentsCount = 0;

    for (const [correlationId, corrHits] of grouped.entries()) {
      // Pick the richest log for incident description (prefer log with stack_trace / explicit error)
      let primaryHit = corrHits.find(h => {
        const s = h._source || {};
        return (s.error?.stack || s['error.stack'] || s.error?.message || s['error.message']);
      }) || corrHits[0];

      const primarySrc = primaryHit._source || {};
      const logId = primaryHit._id;
      const serviceName = primarySrc['service.name'] || 'user-management-api';

      // Find any hit in this correlation that has http method, path, status_code
      let httpMethod = null;
      let urlPath = null;
      let statusCode = null;
      for (const h of corrHits) {
        const s = h._source || {};
        if (!httpMethod) httpMethod = s['http.request.method'] || s.method || extractMethod(s.message);
        if (!urlPath && (s['url.path'] || s.url || s.path)) urlPath = s['url.path'] || s.url || s.path;
        if (!statusCode && (s['http.response.status_code'] || s.statusCode)) statusCode = s['http.response.status_code'] || s.statusCode;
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

      // Check if incident already exists for this correlation ID
      const [existing] = await pool.query(
        'SELECT id, stack_trace, status_code FROM incidents WHERE correlation_id = ? LIMIT 1',
        [correlationId]
      );

      if (existing.length > 0) {
        // Incident already exists - do not create a duplicate row!
        // Enrich if stack_trace or status_code was missing
        if ((stackTrace && !existing[0].stack_trace) || (statusCode && !existing[0].status_code)) {
          await pool.query(
            `UPDATE incidents 
             SET stack_trace = COALESCE(?, stack_trace), 
                 status_code = COALESCE(?, status_code),
                 error_message = COALESCE(?, error_message)
             WHERE id = ?`,
            [stackTrace, statusCode, errorMessage, existing[0].id]
          );
        }
      } else {
        // Create exactly 1 incident for this correlation ID
        const [result] = await pool.query(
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

        if (result.affectedRows > 0) {
          newIncidentsCount++;
          console.log(`[Incident Created] Correlation ID: ${correlationId} | Log ID: ${logId}`);
        }
      }
    }

    console.log(`[Cron] Scan finished: ${hits.length} error logs found in past 1m, ${newIncidentsCount} new incident(s) created in incident_tracker DB.`);
    return { success: true, totalErrorLogs: hits.length, newIncidents: newIncidentsCount };
  } catch (err) {
    console.error('[Cron] Error scanning Kibana logs:', err.message);
    return { success: false, error: err.message };
  }
}

// REST API Endpoints

// 1. Get incidents list (enriched with pr_count)
app.get('/api/incidents', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT i.*, 
        (SELECT COUNT(*) FROM incident_pull_requests pr WHERE pr.incident_id = i.id) AS pr_count
      FROM incidents i 
      ORDER BY i.date_time DESC
    `);
    const enriched = rows.map(r => ({
      ...r,
      pr_count: Number(r.pr_count) || 0,
      http_method: r.http_method || extractMethod(r.message) || extractMethod(r.raw_log) || 'UNKNOWN'
    }));
    res.json({ success: true, count: enriched.length, incidents: enriched });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. Manual scan
app.post('/api/scan', async (req, res) => {
  const range = req.body?.range || 'now-1m';
  const result = await scanKibanaLogs(range);
  res.json(result);
});

// 3. Update status (OPEN / RESOLVED)
app.patch('/api/incidents/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    await pool.query('UPDATE incidents SET status = ? WHERE id = ?', [status, req.params.id]);
    res.json({ success: true, message: `Status updated to ${status}` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Truncate DB
app.delete('/api/incidents', async (req, res) => {
  try {
    await pool.query('TRUNCATE TABLE incidents');
    console.log('[Incident Tracker] Database cleared by user.');
    res.json({ success: true, message: 'All incidents deleted' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. NEW: Fetch all logs related to a specific Correlation ID from Kibana / Elasticsearch
app.get('/api/logs/correlation/:correlationId', async (req, res) => {
  try {
    const { correlationId } = req.params;
    if (!correlationId || correlationId === 'N/A') {
      return res.json({ success: true, count: 0, logs: [] });
    }

    const query = {
      size: 100,
      sort: [{ '@timestamp': 'asc' }],
      query: {
        bool: {
          should: [
            { term: { 'request.id.keyword': correlationId } },
            { match_phrase: { 'request.id': correlationId } },
            { term: { 'request.id': correlationId } },
            { term: { 'correlation_id.keyword': correlationId } },
            { match_phrase: { 'correlation_id': correlationId } },
            { term: { 'correlation_id': correlationId } }
          ],
          minimum_should_match: 1
        }
      }
    };

    const response = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query)
    });

    if (!response.ok) {
      return res.status(response.status).json({ success: false, error: 'Failed to fetch logs from ES' });
    }

    const data = await response.json();
    const hits = data.hits?.hits || [];

    const logs = hits.map(hit => {
      const src = hit._source || {};
      const method = src['http.request.method'] || src.method || extractMethod(src.message) || null;
      return {
        id: hit._id,
        timestamp: src['@timestamp'],
        level: (src['log.level'] || src.level || 'info').toLowerCase(),
        method: method,
        service: src['service.name'] || 'user-management-api',
        message: src.message || '',
        statusCode: src['http.response.status_code'] || null,
        durationMs: src.duration_ms || null,
        error: src.error || null,
        raw: src
      };
    });

    res.json({ success: true, count: logs.length, logs });
  } catch (err) {
    console.error('Error fetching correlation logs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Fetch GitHub Source Code for an Incident with target line highlight
app.get('/api/incidents/:id/code', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }

    const incident = rows[0];
    const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);

    if (!parsed) {
      return res.json({
        success: false,
        error: 'No application source file could be parsed from this stack trace or log message.',
        stackTrace: incident.stack_trace
      });
    }

    const githubUrl = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/blob/${GITHUB_BRANCH}/${parsed.repoPath}#L${parsed.lineNumber}`;

    // Call GitHub REST API
    const ghApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${parsed.repoPath}?ref=${GITHUB_BRANCH}`;
    const headers = {
      'User-Agent': 'incident-tracker-app',
      'Accept': 'application/vnd.github.v3+json'
    };
    if (GITHUB_TOKEN) {
      headers['Authorization'] = `Bearer ${GITHUB_TOKEN}`;
    }

    let ghRes = await fetch(ghApiUrl, { headers });
    let resolvedRepoPath = parsed.repoPath;
    let resolvedFileName = parsed.fileName;
    let resolvedFuncName = parsed.functionName;

    // Fallback: If the path does not exist on GitHub (e.g. legacy/mock path), fallback to simulate.routes.js or user.controller.js
    if (!ghRes.ok && ghRes.status === 404) {
      const fallbackPath = 'kibana-logging-demo/backend/src/routes/simulate.routes.js';
      const fbRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${fallbackPath}?ref=${GITHUB_BRANCH}`, { headers });
      if (fbRes.ok) {
        ghRes = fbRes;
        resolvedRepoPath = fallbackPath;
        resolvedFileName = 'simulate.routes.js';
        resolvedFuncName = `simulate${(incident.http_method || 'Route').toUpperCase()}`;
        parsed.searchFunction = (incident.http_method || '').toLowerCase();
      }
    }

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      return res.json({
        success: false,
        error: `GitHub API returned ${ghRes.status} for file: ${parsed.repoPath}`,
        parsed,
        githubUrl,
        details: errText
      });
    }

    const ghData = await ghRes.json();
    if (!ghData.content) {
      return res.json({
        success: false,
        error: 'File content not returned by GitHub API',
        parsed,
        githubUrl
      });
    }

    const fullContent = Buffer.from(ghData.content, 'base64').toString('utf-8');
    const allLines = fullContent.split('\n');

    let targetLine = parsed.lineNumber;
    if (parsed.searchFunction || targetLine <= 1 || targetLine > allLines.length) {
      const search = (parsed.searchFunction || incident.http_method || '').toLowerCase();
      const foundIdx = allLines.findIndex(l => 
        l.toLowerCase().includes(`router.${search}`) ||
        l.toLowerCase().includes(`simulate${search}`) ||
        (parsed.functionName && l.includes(parsed.functionName))
      );
      if (foundIdx !== -1) {
        targetLine = foundIdx + 1;
      } else {
        targetLine = Math.min(targetLine, allLines.length);
      }
    }

    // Context lines around error (15 lines before and after)
    const startLine = Math.max(1, targetLine - 15);
    const endLine = Math.min(allLines.length, targetLine + 15);

    const snippetLines = [];
    for (let i = startLine - 1; i < endLine; i++) {
      snippetLines.push({
        lineNumber: i + 1,
        code: allLines[i],
        isErrorLine: (i + 1) === targetLine
      });
    }

    return res.json({
      success: true,
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      branch: GITHUB_BRANCH,
      fileName: resolvedFileName,
      repoPath: resolvedRepoPath,
      targetLine: targetLine,
      columnNumber: parsed.columnNumber,
      functionName: resolvedFuncName,
      githubUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/blob/${GITHUB_BRANCH}/${resolvedRepoPath}#L${targetLine}`,
      startLine,
      endLine,
      totalLines: allLines.length,
      lines: snippetLines,
      fullContent
    });
  } catch (err) {
    console.error('[GitHub API] Error fetching code:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: Call Google Gemini REST API (supports dynamic model selection)
async function callGeminiCodeReview(promptText, requestedModel) {
  if (!GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in backend environment.');
  }

  // Model fallback chain: try requested model first, then fallbacks
  const candidateModels = Array.from(new Set([
    requestedModel,
    GEMINI_MODEL,
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash'
  ])).filter(Boolean);
  let lastError = null;

  for (const model of candidateModels) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
      
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: promptText
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048
          }
        })
      });

      if (response.ok) {
        const data = await response.json();
        const reviewText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reviewText) {
          return { review: reviewText, modelUsed: model };
        }
      } else {
        const errBody = await response.text();
        lastError = new Error(`Gemini API (${model}) returned ${response.status}: ${errBody}`);
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Failed to call Gemini API candidates.');
}

// 7. AI Code Review & Suggestions powered by Google Gemini (gemini-2.5-flash-lite & Gemini 3.8 Flash)
app.post('/api/incidents/:id/ai-review', async (req, res) => {
  try {
    const { id } = req.params;
    const force = req.query.force === 'true' || req.body?.force === true;
    const requestedModel = req.body?.model || req.query?.model || GEMINI_MODEL;

    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }

    const incident = rows[0];

    // Return cached review if available to conserve API quota (unless force regeneration requested)
    if (!force && incident.ai_review) {
      return res.json({
        success: true,
        cached: true,
        model: requestedModel || GEMINI_MODEL,
        review: incident.ai_review
      });
    }

    // Extract file context if available from GitHub
    let codeContext = 'Source code context could not be loaded from repository.';
    try {
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
      if (parsed) {
        const ghApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${parsed.repoPath}?ref=${GITHUB_BRANCH}`;
        const ghHeaders = { 'User-Agent': 'incident-tracker-app', 'Accept': 'application/vnd.github.v3+json' };
        if (GITHUB_TOKEN) ghHeaders['Authorization'] = `Bearer ${GITHUB_TOKEN}`;
        const ghRes = await fetch(ghApiUrl, { headers: ghHeaders });
        if (ghRes.ok) {
          const ghData = await ghRes.json();
          if (ghData.content) {
            const fullContent = Buffer.from(ghData.content, 'base64').toString('utf-8');
            const lines = fullContent.split('\n');
            const start = Math.max(0, parsed.lineNumber - 15);
            const end = Math.min(lines.length, parsed.lineNumber + 15);
            codeContext = `File: ${parsed.repoPath} (around line ${parsed.lineNumber}):\n` + lines.slice(start, end).map((l, i) => `${start + i + 1}: ${l}`).join('\n');
          }
        }
      }
    } catch (codeErr) {
      console.warn('[AI Review] Could not load GitHub code context:', codeErr.message);
    }

    const prompt = `You are a Principal Software Engineer and Site Reliability Engineer performing an automated Code Review & Fix Recommendation for an incident.

### Incident Details:
- Service: ${incident.service_name || 'user-management-api'}
- HTTP Method: ${incident.http_method || 'UNKNOWN'}
- URL / Path: ${incident.url_path || 'N/A'}
- Error Message: ${incident.error_message || incident.message}
- Date / Time: ${incident.date_time || 'N/A'}

### Stack Trace:
\`\`\`
${incident.stack_trace || incident.message}
\`\`\`

### Source Code Context:
\`\`\`javascript
${codeContext}
\`\`\`

Please provide a structured, professional, and practical Code Review with actionable code changes:
1. **🔍 Root Cause Explanation**: Explain concisely why this error happened at runtime.
2. **🛠️ Recommended Code Changes**: Provide the exact before-and-after code snippet or replacement code needed to fix the issue.
3. **🛡️ Best Practices & Resilience**: 2-3 specific improvements (such as input validation, database connection pooling/retries, timeout handling, or defensive null checks).

Keep the review clear, helpful, and formatted in clean GitHub-flavored markdown.`;

    const { review, modelUsed } = await callGeminiCodeReview(prompt, requestedModel);

    // Save to MySQL so subsequent views never re-query Gemini API
    await pool.query('UPDATE incidents SET ai_review = ? WHERE id = ?', [review, id]);

    res.json({
      success: true,
      cached: false,
      model: modelUsed,
      review
    });
  } catch (err) {
    console.error('[Gemini AI Review Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 8. Raise a GitHub Pull Request with the suggested/edited code fix
app.post('/api/incidents/:id/create-pr', async (req, res) => {
  try {
    const { id } = req.params;
    const { filePath, fileContent, branchName, prTitle, prDescription } = req.body;

    if (!filePath || !fileContent) {
      return res.status(400).json({ success: false, error: 'filePath and fileContent are required.' });
    }

    if (!GITHUB_TOKEN) {
      return res.status(400).json({ success: false, error: 'GITHUB_TOKEN is not configured.' });
    }

    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }
    const incident = rows[0];

    const ghHeaders = {
      'Authorization': `Bearer ${GITHUB_TOKEN}`,
      'User-Agent': 'incident-tracker-app',
      'Accept': 'application/vnd.github.v3+json'
    };

    // 1. Get SHA of base branch (e.g. main)
    const baseRefRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/ref/heads/${GITHUB_BRANCH}`, {
      headers: ghHeaders
    });
    if (!baseRefRes.ok) {
      const errText = await baseRefRes.text();
      return res.status(500).json({ success: false, error: `Failed to fetch base branch ref: ${errText}` });
    }
    const baseRefData = await baseRefRes.json();
    const baseSha = baseRefData.object.sha;

    // 2. Determine target branch name
    const timestamp = Date.now().toString().slice(-6);
    const targetBranch = (branchName || `fix/inc-${incident.id}-${timestamp}`).trim().replace(/[^a-zA-Z0-9_\-\/]/g, '-');

    // 3. Create the new branch from base branch
    const createBranchRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/refs`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        ref: `refs/heads/${targetBranch}`,
        sha: baseSha
      })
    });

    if (!createBranchRes.ok && createBranchRes.status !== 422) {
      const errText = await createBranchRes.text();
      return res.status(500).json({ success: false, error: `Failed to create branch ${targetBranch}: ${errText}` });
    }

    // 4. Get current file SHA in target branch (needed to update file in GitHub API)
    const fileRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${filePath}?ref=${targetBranch}`, {
      headers: ghHeaders
    });
    let fileSha = undefined;
    if (fileRes.ok) {
      const fileData = await fileRes.json();
      fileSha = fileData.sha;
      if (fileData.content) {
        const existingContent = Buffer.from(fileData.content, 'base64').toString('utf-8');
        if (existingContent.trim() === fileContent.trim()) {
          return res.status(400).json({
            success: false,
            error: 'No code changes detected. The submitted code is identical to the existing file in the repository (PR would show 0 files changed). Please apply the AI suggestion or make edits before raising the PR.'
          });
        }
      }
    }

    // 5. Commit updated file content to the new branch
    const commitMsg = prTitle ? `fix: ${prTitle}` : `fix(inc-${incident.id}): resolve ${incident.message?.slice(0, 50) || 'error'}`;
    const updateFileRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${filePath}`, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: commitMsg,
        content: Buffer.from(fileContent, 'utf-8').toString('base64'),
        branch: targetBranch,
        ...(fileSha ? { sha: fileSha } : {})
      })
    });

    if (!updateFileRes.ok) {
      const errText = await updateFileRes.text();
      return res.status(500).json({ success: false, error: `Failed to commit file ${filePath} to branch ${targetBranch}: ${errText}` });
    }

    // 6. Create the Pull Request
    const finalPrTitle = prTitle || `Fix: [INC-${incident.id}] Resolve ${incident.message?.slice(0, 50) || 'Runtime Error'}`;
    const finalPrBody = prDescription || `## Incident Fix: INC-${incident.id}

### 📋 Overview
- **Incident ID:** INC-${incident.id}
- **Service:** \`${incident.service_name || 'user-management-api'}\`
- **Method:** \`${incident.http_method || 'N/A'}\`
- **Error:** ${incident.message || 'N/A'}

### 🛠️ Changes Applied
Automated fix proposed via Incident Tracker AI Code Review and edited by the engineer.

*Created via Incident Tracker AI Agent.*`;

    const prRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/pulls`, {
      method: 'POST',
      headers: ghHeaders,
      body: JSON.stringify({
        title: finalPrTitle,
        head: targetBranch,
        base: GITHUB_BRANCH,
        body: finalPrBody
      })
    });

    if (!prRes.ok) {
      const errText = await prRes.text();
      return res.status(500).json({ success: false, error: `Failed to create Pull Request: ${errText}` });
    }

    const prData = await prRes.json();

    // 7. Store the created PR in incident_pull_requests table
    try {
      await pool.query(`
        INSERT INTO incident_pull_requests 
        (incident_id, pr_number, pr_url, pr_title, branch_name, target_branch, file_path, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        incident.id,
        prData.number,
        prData.html_url,
        finalPrTitle,
        targetBranch,
        GITHUB_BRANCH,
        filePath,
        'OPEN'
      ]);
      console.log(`[Pull Request] PR #${prData.number} stored in incident_pull_requests for incident #${incident.id}`);
    } catch (dbPrErr) {
      console.warn('[Pull Request DB Insert Warning]:', dbPrErr.message);
    }

    res.json({
      success: true,
      prNumber: prData.number,
      prUrl: prData.html_url,
      branch: targetBranch,
      title: prData.title,
      filePath,
      incidentId: incident.id
    });
  } catch (err) {
    console.error('[Create PR Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 9. Fetch all Pull Requests raised for an Incident (with GitHub live status sync & DB update)
app.get('/api/incidents/:id/prs', async (req, res) => {
  try {
    const { id } = req.params;
    const shouldSync = req.query.sync === 'true';

    const [rows] = await pool.query(
      'SELECT * FROM incident_pull_requests WHERE incident_id = ? ORDER BY created_at DESC',
      [id]
    );

    // If sync requested, query GitHub API for current state (OPEN, MERGED, CLOSED) and update DB
    let updatedCount = 0;
    if (shouldSync && rows.length > 0) {
      const ghHeaders = {
        'User-Agent': 'incident-tracker-app',
        'Accept': 'application/vnd.github.v3+json'
      };
      if (GITHUB_TOKEN) ghHeaders['Authorization'] = `Bearer ${GITHUB_TOKEN}`;

      for (const pr of rows) {
        try {
          const ghRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/pulls/${pr.pr_number}`, {
            headers: ghHeaders
          });
          if (ghRes.ok) {
            const ghPr = await ghRes.json();
            let liveStatus = 'OPEN';
            if (ghPr.merged_at || ghPr.merged) {
              liveStatus = 'MERGED';
            } else if (ghPr.state === 'closed') {
              liveStatus = 'CLOSED';
            } else if (ghPr.state === 'open') {
              liveStatus = 'OPEN';
            }

            if (pr.status !== liveStatus) {
              await pool.query(
                'UPDATE incident_pull_requests SET status = ? WHERE id = ?',
                [liveStatus, pr.id]
              );
              pr.status = liveStatus;
              updatedCount++;
            }
          }
        } catch (syncErr) {
          console.warn(`[PR Status Sync Warning] PR #${pr.pr_number}:`, syncErr.message);
        }
      }
    }

    res.json({
      success: true,
      count: rows.length,
      synced: shouldSync,
      updatedCount,
      pullRequests: rows
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'incident-tracker-api', port: PORT, database: 'incident_tracker' });
});

// Ensure tables exist in database
async function initDb() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS incidents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        log_id VARCHAR(128) NOT NULL UNIQUE,
        correlation_id VARCHAR(128) DEFAULT 'N/A',
        service_name VARCHAR(100) DEFAULT 'user-management-api',
        message TEXT,
        error_message TEXT,
        stack_trace LONGTEXT,
        http_method VARCHAR(10) DEFAULT NULL,
        url_path VARCHAR(255) DEFAULT NULL,
        status_code INT DEFAULT NULL,
        date_time DATETIME DEFAULT NULL,
        status VARCHAR(20) DEFAULT 'OPEN',
        ai_review LONGTEXT DEFAULT NULL,
        raw_log LONGTEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_correlation_id (correlation_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Ensure ai_review column exists in case table was created earlier
    try {
      await pool.query('ALTER TABLE incidents ADD COLUMN ai_review LONGTEXT DEFAULT NULL');
    } catch (e) {
      // Column already exists
    }

    // Ensure incident_pull_requests table exists with PK and FK
    await pool.query(`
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
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    console.log('[Database] incident_tracker.incidents & incident_pull_requests tables verified.');
  } catch (err) {
    console.error('[Database] Error verifying database tables:', err.message);
  }
}

// Start Server strictly on port 3011
app.listen(PORT, async () => {
  await initDb();
  console.log(`[Server] Incident Tracker API listening strictly on http://localhost:${PORT}`);
  
  // Cron job strictly runs every 1 minute and only fetches logs from past 1 minute ('now-1m')
  console.log('[Cron] Scheduled to run every 1 minute (* * * * *), filtering strictly past 1 minute logs (now-1m)');
  cron.schedule('* * * * *', async () => {
    await scanKibanaLogs('now-1m');
  });
});
