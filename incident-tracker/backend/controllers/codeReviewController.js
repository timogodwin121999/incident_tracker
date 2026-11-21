import pool from '../config/db.js';
import { parseStackTrace, fetchCorrelationLogTrail } from '../services/logScanner.js';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  GITHUB_BRANCH,
  GITHUB_TOKEN,
  getGitHubHeaders,
  fetchFileFromGitHub,
  getPullRequestLiveStatus,
  createPullRequestWithFix
} from '../services/githubService.js';
import { callGeminiCodeReview, GEMINI_MODEL } from '../services/geminiService.js';

/**
 * 1. GET /api/incidents/:id/code - Fetch GitHub Source Code with line highlighting
 */
export async function getIncidentCode(req, res) {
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
    const headers = getGitHubHeaders();

    // Call GitHub REST API
    const ghApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${parsed.repoPath}?ref=${GITHUB_BRANCH}`;
    let ghRes = await fetch(ghApiUrl, { headers });
    let resolvedRepoPath = parsed.repoPath;
    let resolvedFileName = parsed.fileName;
    let resolvedFuncName = parsed.functionName;

    // Fallback: If path does not exist on GitHub, fallback to simulate.routes.js or user.controller.js
    if (!ghRes.ok && ghRes.status === 404) {
      const fallbackPath = 'kibana-logging-demo/backend/src/routes/simulate.routes.js';
      const fbRes = await fetch(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${fallbackPath}?ref=${GITHUB_BRANCH}`,
        { headers }
      );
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
      functionName: resolvedFuncName,
      targetLine,
      startLine,
      endLine,
      totalLines: allLines.length,
      snippetLines,
      fullContent,
      githubUrl,
      columnNumber: parsed.columnNumber
    });
  } catch (err) {
    console.error('Error fetching GitHub code:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 2. POST /api/incidents/:id/ai-review - Google Gemini AI Code Review
 */
export async function generateAiReview(req, res) {
  try {
    const { id } = req.params;
    const force = req.query.force === 'true' || req.body?.force === true;
    const requestedModel = req.body?.model || req.query?.model || GEMINI_MODEL;

    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }

    const incident = rows[0];

    // Return cached review if available and force not requested
    if (!force && incident.ai_review) {
      return res.json({
        success: true,
        review: incident.ai_review,
        cached: true,
        model: incident.ai_review_model || GEMINI_MODEL
      });
    }

    // Attempt to fetch database schema (schema.prisma) for strict model/field adherence
    let schemaContent = '';
    try {
      const schemaFile = await fetchFileFromGitHub('kibana-logging-demo/backend/prisma/schema.prisma', GITHUB_BRANCH);
      if (schemaFile.ok && schemaFile.content) {
        schemaContent = schemaFile.content.trim();
      }
    } catch (e) {
      console.warn('[Gemini Schema Fetch Warning]:', e.message);
    }

    if (!schemaContent) {
      schemaContent = `model User {
  id        Int      @id @default(autoincrement())
  name      String   @db.VarChar(255)
  email     String   @unique @db.VarChar(255)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@map("users")
}`;
    }

    // Attempt to fetch source code with file header and incident marker
    const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
    let codeSnippet = '';
    let targetFileName = 'Application Source';
    let targetLineNumber = parsed ? parsed.lineNumber : 'Unknown';

    if (parsed) {
      targetFileName = parsed.fileName || parsed.repoPath;
      try {
        let ghFile = await fetchFileFromGitHub(parsed.repoPath, GITHUB_BRANCH);
        if (!ghFile.ok && ghFile.status === 404) {
          const fallbackPath = 'kibana-logging-demo/backend/src/routes/simulate.routes.js';
          const fbFile = await fetchFileFromGitHub(fallbackPath, GITHUB_BRANCH);
          if (fbFile.ok) ghFile = fbFile;
        }

        if (ghFile.ok && ghFile.content) {
          const lines = ghFile.content.split('\n');
          const tLine = parsed.lineNumber;

          // If the file is <= 400 lines (e.g. user.controller.js is ~330 lines), send the entire file with line numbers & error marker!
          if (lines.length <= 400) {
            codeSnippet = lines.map((l, idx) => {
              const lineNum = idx + 1;
              const marker = lineNum === tLine ? '👉 [INCIDENT ERROR LINE] ' : '   ';
              return `${marker}${lineNum.toString().padStart(4, ' ')}: ${l}`;
            }).join('\n');
          } else {
            // For large files: provide File Header (imports, constants) + context around error line
            const headerLines = lines.slice(0, 25).map((l, idx) => `   ${(idx + 1).toString().padStart(4, ' ')}: ${l}`).join('\n');
            const s = Math.max(25, tLine - 35);
            const e = Math.min(lines.length, tLine + 35);
            const contextLines = lines.slice(s, e).map((l, idx) => {
              const lineNum = s + idx + 1;
              const marker = lineNum === tLine ? '👉 [INCIDENT ERROR LINE] ' : '   ';
              return `${marker}${lineNum.toString().padStart(4, ' ')}: ${l}`;
            }).join('\n');

            codeSnippet = `// --- [FILE HEADER & IMPORTS (Lines 1-25)] ---\n${headerLines}\n\n// ... [lines omitted for brevity] ...\n\n// --- [CONTEXT AROUND ERROR (Lines ${s + 1}-${e})] ---\n${contextLines}`;
          }
        }
      } catch (e) {
        console.warn('[Gemini Code Fetch Warning]:', e.message);
      }
    }

    // Fetch end-to-end request/response lifecycle & correlation log trail from Elasticsearch
    let correlationData = { trailText: 'No correlated logs found.', requestDetails: null, responseDetails: null };
    try {
      correlationData = await fetchCorrelationLogTrail(incident.correlation_id);
    } catch (corrErr) {
      console.warn('[Gemini Review] Error loading correlation trail:', corrErr.message);
    }

    const logTrail = correlationData.trailText || 'No correlated lifecycle logs available.';
    const resolvedMethod = incident.http_method || correlationData.requestDetails?.method || 'UNKNOWN';
    const resolvedUrl = incident.url_path || correlationData.requestDetails?.url || 'N/A';
    const resolvedPayload = correlationData.requestDetails?.payload || 'No request payload captured';
    const resolvedStatus = incident.status_code || correlationData.responseDetails?.statusCode || 500;
    const resolvedDuration = correlationData.responseDetails?.duration || 'N/A';

    // Build structured, holistic prompt for Gemini with deep codebase contracts and schema
    const prompt = `You are a Principal Software Reliability Engineer and Senior Full-Stack Architect.
A production error incident occurred. Analyze the COMPLETE INCIDENT LIFECYCLE: the incoming client request (method, endpoint, payload), the service execution timeline, the database schema, the repository architecture/contracts, the failing application source code, and the final response returned to the client.

=======================================================
1. 📋 INCIDENT METADATA
=======================================================
- Incident ID: INC-${incident.id}
- Service: ${incident.service_name || 'user-management-api'}
- Correlation ID: ${incident.correlation_id || 'N/A'}
- Incident Timestamp: ${incident.date_time || 'Recent'}
- Target Source File: ${targetFileName} (Target Error Line: ${targetLineNumber})

=======================================================
2. 🌐 INCOMING HTTP REQUEST & CLIENT CONTEXT
=======================================================
- HTTP Method & Path: ${resolvedMethod} ${resolvedUrl}
- Client Request Payload / Parameters:
${resolvedPayload}

=======================================================
3. 📜 SERVICE EXECUTION TIMELINE (CORRELATION LOG TRAIL)
=======================================================
(Chronological log events emitted from request receipt to failure response)
${logTrail}

=======================================================
4. 💥 ERROR FAILURE & OUTGOING RESPONSE
=======================================================
- Error Summary: ${incident.error_message || incident.message}
- Resulting HTTP Status Code: ${resolvedStatus}
- Response Latency: ${resolvedDuration}
- Stack Trace:
${incident.stack_trace || 'No explicit stack trace available'}

=======================================================
5. 🗄️ DATABASE SCHEMA DEFINITION (Prisma ORM)
=======================================================
(The database models and exact field names defined in prisma/schema.prisma)
${schemaContent}

=======================================================
6. 📐 REPOSITORY CODING CONVENTIONS & CONTRACTS
=======================================================
- Architecture & Stack: Node.js (ES Modules, 'import/export'), Express 4, Prisma ORM, MySQL, Pino Logger.
- Distributed Tracing Contract:
  * 'req.correlationId' is automatically populated on all Express request objects by middleware.
  * Always use 'req.correlationId' (or '${incident.correlation_id}'). Do not invent random ID generators.
- Logging Contract (from src/config/logger.js):
  * logger.info(message, correlationId)
  * logger.warn(message, correlationId)
  * logger.error(message, correlationId, error)  // 3rd param is the Error object containing stack trace.
  * logger.trace(message, correlationId)
- Controller Pattern:
  * Controllers are exported as object literals:
    export const userController = {
      async methodName(req, res, next) { ... }
    };
- Standard API Response Payloads:
  * Success: res.status(200).json({ success: true, data: ..., correlationId })
  * Validation / Bad Request: res.status(400).json({ success: false, error: '...', correlationId, statusCode: 400 })
  * Database / Service Outage: res.status(503).json({ success: false, error: '...', correlationId, statusCode: 503 })
  * Unhandled Internal Error: res.status(500).json({ success: false, error: '...', correlationId, statusCode: 500 })

=======================================================
7. 💻 APPLICATION SOURCE CODE FROM GITHUB
=======================================================
(Target File: ${targetFileName} | Line with '👉 [INCIDENT ERROR LINE]' indicates the failure point)
${codeSnippet || 'Code snippet not directly available'}

=======================================================
CRITICAL MANDATORY INSTRUCTIONS & SELF-VERIFICATION:
=======================================================
You MUST provide a comprehensive incident analysis and concrete, production-ready replacement code adhering to the following strict rules:
1. STRICT SCHEMA COMPLIANCE:
   - You MUST ONLY query or write fields that exist in the provided 'schema.prisma' (e.g. for User: 'id', 'name', 'email', 'createdAt', 'updatedAt').
   - DO NOT hallucinate nonexistent columns (e.g. do NOT use department, plan, role, status unless explicitly present in schema.prisma).
2. STRICT CODING CONVENTION COMPLIANCE:
   - Use 'req.correlationId'.
   - Use the exact logger methods: 'logger.error(message, correlationId, error)'.
   - Match the controller syntax (object method inside 'export const userController = { ... }').
3. COMPREHENSIVE ERROR HANDLING:
   - Wrap all Prisma / asynchronous operations in a robust try/catch block.
   - Intercept database connectivity/initialization failures (e.g. 'P1001' or 'PrismaClientInitializationError') and return a clean HTTP 503 Service Unavailable.
   - Prevent raw database connection strings or internal file paths from leaking to the client.

Please format your response into the following 4 structured sections:

1. 🔍 **End-to-End Incident Analysis & Root Cause**:
   - Trace the entire request lifecycle: Explain how the incoming request (${resolvedMethod} ${resolvedUrl}) with its payload arrived at the server.
   - Detail what happened as execution moved through the controller/routes into line ${targetLineNumber}.
   - Explain why the code failed (e.g. unhandled database exceptions, missing connection retry, lack of parameter validation, or unhandled promise rejection).
   - Explain the impact on the client: why it received an HTTP ${resolvedStatus} error and leaked internal details or broke the user journey.

2. 🛠️ **Recommended Fix Strategy**:
   - Detail the exact defensive coding patterns required to handle this request safely (try/catch, input validation against schema, graceful fallbacks, safe error status codes).

3. 💻 **Proposed Fix (Code Block) [MANDATORY]**:
   - Provide the complete, production-ready replacement code snippet in a markdown \`\`\`javascript code block.
   - The code block MUST be copy-pasteable and replace the vulnerable function or handler around line ${targetLineNumber}.
   - Must be 100% compliant with the schema, logger, and controller conventions outlined above.

4. 🛡️ **Long-term Resilience Recommendations**:
   - 3-4 architectural best practices (e.g., circuit breaker, connection pooling, readiness health checks, request schema validation).`;

    const { text: reviewText, modelUsed } = await callGeminiCodeReview(prompt, requestedModel);

    // Save review to DB cache
    await pool.query('UPDATE incidents SET ai_review = ?, ai_review_model = ? WHERE id = ?', [
      reviewText,
      modelUsed,
      incident.id
    ]);

    res.json({
      success: true,
      review: reviewText,
      cached: false,
      model: modelUsed
    });
  } catch (err) {
    console.error('[Gemini AI Review Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 3. POST /api/incidents/:id/create-pr - Create branch, commit fix, raise PR on GitHub
 */
export async function createPullRequest(req, res) {
  try {
    const { id } = req.params;
    const { filePath, fileContent, branchName, prTitle, prDescription } = req.body;

    if (!filePath || !fileContent) {
      return res.status(400).json({ success: false, error: 'filePath and fileContent are required.' });
    }

    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }

    const incident = rows[0];

    const prResult = await createPullRequestWithFix({
      incident,
      filePath,
      fileContent,
      branchName,
      prTitle,
      prDescription
    });

    // Store created PR in incident_pull_requests table
    try {
      await pool.query(
        `INSERT INTO incident_pull_requests 
         (incident_id, pr_number, pr_url, pr_title, branch_name, target_branch, file_path, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          incident.id,
          prResult.prNumber,
          prResult.prUrl,
          prResult.title,
          prResult.targetBranch,
          prResult.baseBranch,
          filePath,
          'OPEN'
        ]
      );
      console.log(`[Pull Request] PR #${prResult.prNumber} stored in incident_pull_requests for incident #${incident.id}`);
    } catch (dbPrErr) {
      console.warn('[Pull Request DB Insert Warning]:', dbPrErr.message);
    }

    res.json({
      success: true,
      ...prResult,
      incidentId: incident.id
    });
  } catch (err) {
    console.error('[Create PR Error]:', err.message);
    const status = err.statusCode || 500;
    res.status(status).json({ success: false, error: err.message });
  }
}

/**
 * 4. GET /api/incidents/:id/prs - Fetch Pull Requests and optionally sync with GitHub
 */
export async function getIncidentPrs(req, res) {
  try {
    const { id } = req.params;
    const shouldSync = req.query.sync === 'true';

    const [rows] = await pool.query(
      'SELECT * FROM incident_pull_requests WHERE incident_id = ? ORDER BY created_at DESC',
      [id]
    );

    let updatedCount = 0;
    if (shouldSync && rows.length > 0) {
      for (const pr of rows) {
        try {
          const liveData = await getPullRequestLiveStatus(pr.pr_number);
          if (liveData && liveData.status !== pr.status) {
            await pool.query(
              'UPDATE incident_pull_requests SET status = ? WHERE id = ?',
              [liveData.status, pr.id]
            );
            pr.status = liveData.status;
            updatedCount++;
          }
        } catch (syncErr) {
          console.warn(`[PR Sync Warning] Could not sync PR #${pr.pr_number}:`, syncErr.message);
        }
      }
    }

    res.json({
      success: true,
      prs: rows,
      synced: shouldSync,
      updatedCount
    });
  } catch (err) {
    console.error('Error fetching incident PRs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}
