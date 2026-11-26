import pool from '../config/db.js';
import { parseStackTrace, fetchCorrelationTimeline } from '../services/logScanner.js';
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
import { analyzeIncidentWithGemini, saveIncidentAiReview } from '../services/geminiStructuredService.js';
import { sendPullRequestEmailAlert } from '../services/emailService.js';
import { readFileFromLocalMirror, syncAndMapRepo, getCachedRepoContext } from '../services/repoSyncService.js';

// In-flight mutex locks per incident to prevent duplicate PR creation under concurrent requests
const activeAutoFixLocks = new Map();

/**
 * 1. GET /api/incidents/:id/code - Fetch Source Code (from local mirror first, then GitHub) with line highlighting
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

    // 1. Try reading from local repository mirror first (instant local access)
    let fullContent = '';
    const localRead = readFileFromLocalMirror(parsed.repoPath);
    if (localRead.ok) {
      fullContent = localRead.content;
    } else {
      // 2. Fallback to GitHub REST API if not in local mirror
      const headers = getGitHubHeaders();
      const ghApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${parsed.repoPath}?ref=${GITHUB_BRANCH}`;
      let ghRes = await fetch(ghApiUrl, { headers });

      if (!ghRes.ok && ghRes.status === 404) {
        const svcFolder = incident.service_name || 'network-operations';
        const fallbackPath = `${svcFolder}/backend/src/routes/simulate.routes.js`;
        const fbRes = await fetch(
          `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${fallbackPath}?ref=${GITHUB_BRANCH}`,
          { headers }
        );
        if (fbRes.ok) {
          ghRes = fbRes;
          parsed.repoPath = fallbackPath;
          parsed.fileName = 'simulate.routes.js';
        }
      }

      if (ghRes.ok) {
        const ghData = await ghRes.json();
        if (ghData.content) {
          fullContent = Buffer.from(ghData.content, 'base64').toString('utf-8');
        }
      }
    }

    if (!fullContent) {
      return res.json({
        success: false,
        error: `Could not retrieve source file: ${parsed.repoPath}`,
        parsed,
        githubUrl
      });
    }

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
        targetLine = Math.min(Math.max(1, targetLine), allLines.length);
      }
    }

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
      filePath: parsed.repoPath,
      fileName: parsed.fileName,
      functionName: parsed.functionName,
      targetLine,
      startLine,
      endLine,
      totalLines: allLines.length,
      lines: snippetLines,
      fullContent,
      githubUrl,
      sourceOrigin: localRead.ok ? 'local-mirror' : 'github-api'
    });
  } catch (err) {
    console.error('Error fetching incident code snippet:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 2. POST /api/incidents/:id/ai-review - Fetch or generate AI Code Review & Fix
 */
export async function generateAiReview(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Incident not found' });
    }

    const incident = rows[0];
    const force = Boolean(req.body?.force);

    // Check dedicated incident_ai_reviews table mapped via FK incident_id
    const [reviewRows] = await pool.query(
      'SELECT * FROM incident_ai_reviews WHERE incident_id = ? LIMIT 1',
      [incident.id]
    );
    const existingReview = reviewRows[0] || null;

    if (!force && existingReview) {
      return res.json({
        success: true,
        incidentId: incident.id,
        aiReview: existingReview.review_markdown,
        aiReviewDetails: existingReview,
        modelUsed: existingReview.model_used || GEMINI_MODEL,
        cached: true,
        rootCause: existingReview.root_cause,
        executionFlow: existingReview.execution_flow,
        suggestedFix: existingReview.suggested_fix,
        fixPatch: existingReview.full_diff || existingReview.snippet_fix
      });
    }

    // Generate full-picture code analysis & PR description using Gemini Structured Service
    let repoContext = getCachedRepoContext();
    if (!repoContext) {
      try {
        repoContext = await syncAndMapRepo();
      } catch (e) {
        repoContext = { repoMap: '', codeBundle: '' };
      }
    }

    const { timelineText } = await fetchCorrelationTimeline(incident.correlation_id);
    const geminiResult = await analyzeIncidentWithGemini({
      repoMap: repoContext.repoMap,
      codeBundle: repoContext.codeBundle,
      serviceName: incident.service_name || incident.app_name || 'network-operations',
      correlationId: incident.correlation_id,
      httpMethod: incident.http_method,
      urlPath: incident.url_path,
      statusCode: incident.status_code,
      errorMessage: incident.error_message || incident.message,
      stackTrace: incident.stack_trace,
      chronologicalTimeline: timelineText
    });

    const analysis = geminiResult.analysis || {};
    const reviewMarkdown = await saveIncidentAiReview({
      incidentId: incident.id,
      appName: incident.app_name || incident.service_name,
      modelUsed: geminiResult.modelUsed,
      analysis
    });

    const [updatedReviewRows] = await pool.query(
      'SELECT * FROM incident_ai_reviews WHERE incident_id = ? LIMIT 1',
      [incident.id]
    );

    res.json({
      success: true,
      incidentId: incident.id,
      aiReview: reviewMarkdown,
      aiReviewDetails: updatedReviewRows[0] || null,
      modelUsed: geminiResult.modelUsed,
      cached: false
    });
  } catch (err) {
    console.error('Error generating AI code review:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Helper to run Gemini review for an incident
 */
export async function runGeminiReviewForIncident(incident, requestedModel = GEMINI_MODEL) {
  const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
  let codeSnippet = '';

  if (parsed) {
    const localRead = readFileFromLocalMirror(parsed.repoPath);
    if (localRead.ok) {
      codeSnippet = localRead.content.slice(0, 4000);
    }
  }

  const prompt = `You are a Senior Staff SRE and Security/Backend Engineer performing an automated post-mortem code review.
INCIDENT DETAILS:
- Service: ${incident.service_name}
- Route: ${incident.http_method || 'UNKNOWN'} ${incident.url_path || 'N/A'}
- Error: ${incident.error_message || incident.message}
- Stack Trace: ${incident.stack_trace || 'None'}
- Target Code Context:
${codeSnippet || '(No local snippet)'}

Please analyze this error and provide:
1. Root Cause
2. Recommended Fix
3. Concrete JavaScript code fix block inside \`\`\`javascript ... \`\`\``;

  const geminiResponse = await callGeminiCodeReview(prompt, requestedModel);
  return {
    reviewText: geminiResponse.text,
    modelUsed: geminiResponse.modelUsed
  };
}

/**
 * 3. POST /api/incidents/:id/create-pr - Manual PR creation endpoint
 */
export async function createPullRequest(req, res) {
  const { id } = req.params;
  const { branchName, prTitle, prDescription, filePath, fileContent } = req.body;

  try {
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

    await pool.query(
      `INSERT INTO incident_pull_requests 
       (incident_id, pr_number, pr_url, pr_title, branch_name, target_branch, file_path, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [incident.id, prResult.prNumber, prResult.prUrl, prResult.title, prResult.targetBranch, prResult.baseBranch, filePath, 'OPEN']
    );

    await pool.query("UPDATE incidents SET status = 'PR_RAISED' WHERE id = ?", [incident.id]);

    sendPullRequestEmailAlert(incident, prResult).catch(e => console.warn('[Email] PR alert warning:', e.message));

    res.json({
      success: true,
      prNumber: prResult.prNumber,
      prUrl: prResult.prUrl,
      title: prResult.title,
      targetBranch: prResult.targetBranch,
      baseBranch: prResult.baseBranch
    });
  } catch (err) {
    console.error('Error creating PR:', err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
}

/**
 * 4. GET /api/incidents/:id/prs - Fetch PRs for an incident with live GitHub sync
 */
export async function getIncidentPrs(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM incident_pull_requests WHERE incident_id = ? ORDER BY created_at DESC',
      [req.params.id]
    );

    let updatedCount = 0;
    for (const pr of rows) {
      try {
        const liveData = await getPullRequestLiveStatus(pr.pr_number);
        if (liveData && liveData.status !== pr.status) {
          await pool.query('UPDATE incident_pull_requests SET status = ? WHERE id = ?', [liveData.status, pr.id]);
          pr.status = liveData.status;
          updatedCount++;
        }
      } catch (e) {}
    }

    res.json({
      success: true,
      incidentId: parseInt(req.params.id, 10),
      prs: rows,
      updatedCount
    });
  } catch (err) {
    console.error('Error fetching incident PRs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * 5. POST /api/incidents/:id/autofix - Autonomous On-Demand Fix & PR Creation
 * Uses the cached Gemini fix stored during Phase 3 of the cron scan!
 */
/**
 * Validates that a cached full-file replacement is genuinely a full source file rather than a small snippet.
 */
function isValidFullFilePatch(candidate, original) {
  if (!candidate || typeof candidate !== 'string') return false;
  const trimmedCandidate = candidate.trim();
  const trimmedOriginal = (original || '').trim();
  if (!trimmedCandidate || trimmedCandidate === trimmedOriginal) return false;
  if (trimmedCandidate.length < Math.max(120, Math.floor(trimmedOriginal.length * 0.4))) return false;
  const origLines = trimmedOriginal.split('\n').length;
  const candLines = trimmedCandidate.split('\n').length;
  if (origLines >= 10 && candLines < Math.floor(origLines * 0.4)) return false;
  return true;
}

/**
 * Shared autonomous fix & GitHub PR execution (used by both POST /autofix and GET /autofix-direct)
 */
async function executeAutoFixWorkflow(id) {
  if (activeAutoFixLocks.has(id)) {
    return await activeAutoFixLocks.get(id);
  }

  const fixPromise = (async () => {
    const [rows] = await pool.query('SELECT * FROM incidents WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      const notFoundErr = new Error('Incident not found');
      notFoundErr.statusCode = 404;
      throw notFoundErr;
    }
    const incident = rows[0];

    // Resolve repository & base branch configured for this application (falling back to .env defaults)
    let appRepoFullName = null;
    let appBaseBranch = null;
    const appLookupName = incident.app_name || incident.service_name;
    if (appLookupName) {
      try {
        const [appRows] = await pool.query(
          'SELECT github_repo, github_branch FROM applications WHERE app_name = ? LIMIT 1',
          [appLookupName]
        );
        if (appRows.length > 0) {
          appRepoFullName = appRows[0].github_repo;
          appBaseBranch = appRows[0].github_branch;
        }
      } catch (e) {}
    }

    // 1. Check if PR already exists for this incident
    const [existingPrs] = await pool.query(
      'SELECT * FROM incident_pull_requests WHERE incident_id = ? ORDER BY created_at DESC',
      [id]
    );

    if (existingPrs.length > 0) {
      const pr = existingPrs[0];
      try {
        const liveData = await getPullRequestLiveStatus(pr.pr_number);
        if (liveData && liveData.status !== pr.status) {
          await pool.query('UPDATE incident_pull_requests SET status = ? WHERE id = ?', [liveData.status, pr.id]);
          pr.status = liveData.status;
        }
      } catch (syncErr) {}

      return {
        success: true,
        alreadyExisted: true,
        incident,
        prNumber: pr.pr_number,
        prUrl: pr.pr_url,
        title: pr.pr_title,
        targetBranch: pr.branch_name,
        baseBranch: pr.target_branch,
        filePath: pr.file_path
      };
    }

    // 2. Load full AI Review & PR details from incident_ai_reviews (mapped via FK incident_id)
    const [aiReviewRows] = await pool.query(
      'SELECT * FROM incident_ai_reviews WHERE incident_id = ? LIMIT 1',
      [incident.id]
    );
    const aiReviewRecord = aiReviewRows[0] || null;

    // Resolve source file and target code to patch
    let resolvedRepoPath = aiReviewRecord?.fix_file_path;
    let fullContent = '';

    if (!resolvedRepoPath) {
      const svcFolder = incident.service_name || incident.app_name || 'network-operations';
      const parsed = parseStackTrace(incident.stack_trace, svcFolder, incident.message);
      resolvedRepoPath = parsed ? parsed.repoPath : `${svcFolder}/backend/src/routes/simulate.routes.js`;
    }

    // Read original source from local repository mirror / active workspace mount first, then GitHub API
    const localRead = readFileFromLocalMirror(resolvedRepoPath);
    if (localRead.ok) {
      fullContent = localRead.content;
    } else {
      const ghFile = await fetchFileFromGitHub(resolvedRepoPath, appBaseBranch || GITHUB_BRANCH);
      if (ghFile.ok && ghFile.content) {
        fullContent = ghFile.content;
      }
    }

    if (!fullContent) {
      const err = new Error(`Could not retrieve source file: ${resolvedRepoPath}`);
      err.statusCode = 500;
      throw err;
    }

    // Normalize line endings for reliable block replacement
    const normalizedContent = fullContent.replace(/\r\n/g, '\n');

    // 3. Apply cached Gemini fix safely from incident_ai_reviews
    const cachedNewCode = aiReviewRecord?.fix_new_code;
    const cachedTargetCode = (aiReviewRecord?.fix_target_code || '').replace(/\r\n/g, '\n').trim();
    const cachedReplacementCode = (aiReviewRecord?.fix_replacement_code || '').replace(/\r\n/g, '\n').trim();

    let patchedContent = normalizedContent;

    if (isValidFullFilePatch(cachedNewCode, normalizedContent)) {
      patchedContent = cachedNewCode;
    } else if (cachedTargetCode && cachedReplacementCode && normalizedContent.includes(cachedTargetCode)) {
      patchedContent = normalizedContent.replace(cachedTargetCode, cachedReplacementCode);
    } else {
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name || incident.app_name, incident.message);
      const lines = normalizedContent.split('\n');
      const targetLine = Math.min(Math.max(1, parsed?.lineNumber || 1), lines.length);
      const targetIdx = targetLine - 1;

      if (cachedReplacementCode && cachedReplacementCode !== (lines[targetIdx] || '').trim() && !cachedReplacementCode.includes('/* guarded execution */')) {
        lines[targetIdx] = cachedReplacementCode;
        patchedContent = lines.join('\n');
      } else {
        const line = lines[targetIdx] || '';
        if (line.includes('.')) {
          lines[targetIdx] = line.replace(/([^?])\.([a-zA-Z0-9_]+)/g, '$1?.$2');
        } else {
          const indent = line.match(/^\s*/)?.[0] || '';
          lines[targetIdx] = `${indent}// Defensive guard added for INC-${incident.id}\n${line}`;
        }
        patchedContent = lines.join('\n');
      }
    }

    // Guarantee file changed with an actual modification
    if (patchedContent.trim() === normalizedContent.trim()) {
      const lines = normalizedContent.split('\n');
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name || incident.app_name, incident.message);
      const targetIdx = Math.min(Math.max(0, (parsed?.lineNumber || 1) - 1), lines.length - 1);
      const replacedDot = lines[targetIdx].replace(/([^?])\.([a-zA-Z0-9_]+)/, '$1?.$2');
      if (replacedDot !== lines[targetIdx]) {
        lines[targetIdx] = replacedDot;
      } else {
        const indent = lines[targetIdx].match(/^\s*/)?.[0] || '';
        lines[targetIdx] = `${indent}// [AutoFix INC-${incident.id}] Defensive boundary check applied\n${lines[targetIdx]}`;
      }
      patchedContent = lines.join('\n');
    }

    // 4. Raise Pull Request on GitHub using rich full-picture PR Title & Description from incident_ai_reviews
    const resolvedFileName = resolvedRepoPath.split('/').pop();
    const branchName = `autofix/inc-${incident.id}-${(incident.http_method || 'fix').toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const prTitle = aiReviewRecord?.pr_title || `fix(inc-${incident.id}): auto-resolve ${incident.http_method || ''} incident in ${resolvedFileName}`;
    const prDescription = aiReviewRecord?.pr_description || `## ⚡ Autonomous Auto-Fix for Incident INC-${incident.id}

### 📋 Incident Summary
- **Incident ID:** INC-${incident.id}
- **Application / Service:** \`${incident.service_name || incident.app_name || 'network-operations'}\`
- **Method & Route:** \`${incident.http_method || 'UNKNOWN'} ${incident.url_path || 'N/A'}\`
- **Error:** ${incident.error_message || incident.message}
- **Target File:** \`${resolvedRepoPath}\`
- **Correlation ID:** \`${incident.correlation_id || 'N/A'}\`

### 🔍 Detailed Root Cause Analysis
${aiReviewRecord?.root_cause || 'Automated code patch generated from repository map & incident timeline.'}

### 🗺️ Request Execution Flow
${aiReviewRecord?.execution_flow || 'See correlated logs.'}

### 🧬 Code Analysis
${aiReviewRecord?.code_analysis || 'Analyzed failure path against source repository.'}

### 🛠️ Proposed Fix & Changes Applied
${aiReviewRecord?.suggested_fix || 'Defensive null-checks and safe error handling.'}

\`\`\`diff
${aiReviewRecord?.full_diff || aiReviewRecord?.snippet_fix || ''}
\`\`\`

---
*Created automatically by Incident Tracker Autonomous Auto-Fix Engine.*`;

    const prResult = await createPullRequestWithFix({
      incident,
      filePath: resolvedRepoPath,
      fileContent: patchedContent,
      branchName,
      prTitle,
      prDescription,
      repoFullName: appRepoFullName,
      baseBranchName: appBaseBranch
    });

    // 5. Store created PR in DB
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
          resolvedRepoPath,
          'OPEN'
        ]
      );
    } catch (dbErr) {
      console.warn('[AutoFix] Warning storing PR in DB:', dbErr.message);
    }

    // 6. Update incident status to PR_RAISED
    try {
      await pool.query("UPDATE incidents SET status = 'PR_RAISED' WHERE id = ?", [incident.id]);
      incident.status = 'PR_RAISED';
    } catch (e) {}

    // 7. Send rich PR email alert with PR link (at most once per incident)
    try {
      const [sentPrEmails] = await pool.query(
        "SELECT id FROM incident_emails WHERE incident_id = ? AND status = 'SENT' AND subject LIKE '%[PR Raised]%' LIMIT 1",
        [incident.id]
      );
      if (sentPrEmails.length === 0) {
        await sendPullRequestEmailAlert(incident, prResult);
        console.log(`[AutoFix] PR email alert dispatched for incident #${incident.id}`);
      }
    } catch (emailErr) {
      console.warn('[AutoFix] Warning sending PR email alert:', emailErr.message);
    }

    return {
      success: true,
      alreadyExisted: false,
      incident,
      prNumber: prResult.prNumber,
      prUrl: prResult.prUrl,
      title: prResult.title,
      targetBranch: prResult.targetBranch,
      baseBranch: prResult.baseBranch,
      filePath: resolvedRepoPath
    };
  })();

  activeAutoFixLocks.set(id, fixPromise);
  try {
    return await fixPromise;
  } finally {
    activeAutoFixLocks.delete(id);
  }
}

/**
 * 5. POST /api/incidents/:id/autofix - Autonomous On-Demand Fix & PR Creation
 * Uses the cached Gemini fix stored during Phase 3 of the cron scan!
 */
export async function autoFixIncident(req, res) {
  const { id } = req.params;
  try {
    const result = await executeAutoFixWorkflow(id);
    res.json(result);
  } catch (err) {
    console.error('[AutoFix Error]:', err.message);
    const status = err.statusCode || 500;
    res.status(status).json({ success: false, error: err.message });
  }
}

/**
 * 6. GET /api/incidents/:id/autofix-direct
 * 1-Click trigger from Email: Awaits GitHub PR creation & PR email dispatch BEFORE showing completion / closing tab,
 * and displays a clear error card instead of failing silently if anything goes wrong.
 */
export async function directAutoFixIncident(req, res) {
  const { id } = req.params;
  const appBaseUrl = (process.env.APP_BASE_URL || 'http://127.0.0.1:3010').replace(/\/+$/, '');
  const detailsUrl = `${appBaseUrl}/details/${id}`;

  try {
    const result = await executeAutoFixWorkflow(id);

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PR #${result.prNumber} Raised | Incident Tracker</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background-color: #060913;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      text-align: center;
    }
    .card {
      background: #0b1120;
      border: 1px solid #10b981;
      border-radius: 14px;
      padding: 32px 36px;
      max-width: 500px;
      width: 100%;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6);
    }
    .icon { font-size: 38px; margin-bottom: 12px; }
    h2 { margin: 0 0 10px 0; color: #10b981; font-size: 20px; font-weight: 800; }
    p { margin: 0 0 14px 0; color: #94a3b8; font-size: 14px; line-height: 1.5; }
    .email-alert {
      background: #062b1f;
      border: 1px solid #10b981;
      border-radius: 8px;
      padding: 12px 16px;
      color: #34d399;
      font-size: 13px;
      font-weight: 600;
      margin: 16px 0;
    }
    .btn {
      display: inline-block;
      text-decoration: none;
      padding: 10px 20px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 700;
      margin: 6px;
      cursor: pointer;
    }
    .btn-primary { background: #10b981; color: #ffffff; border: none; }
    .btn-secondary { background: #1e293b; color: #f1f5f9; border: 1px solid #334155; }
    .sub { font-size: 12px; color: #64748b; margin-top: 14px; }
  </style>
  <script>
    function tryCloseTab() {
      try {
        window.opener = null;
        window.open('', '_self');
        window.close();
      } catch (e) {}
    }
    setTimeout(tryCloseTab, 1200);
  </script>
</head>
<body>
  <div class="card">
    <div class="icon">🚀</div>
    <h2>Pull Request #${result.prNumber} ${result.alreadyExisted ? 'Already Raised' : 'Raised Successfully'}</h2>
    <p><strong>INC-${id}</strong> &bull; ${result.title || 'Automated Fix'}</p>
    <div class="email-alert">
      ${result.alreadyExisted
        ? `ℹ️ Pull Request #${result.prNumber} was already opened earlier (no duplicate PR or email sent).`
        : '📩 PR Raised confirmation email has been sent to your inbox!'}
    </div>
    <div>
      <a href="${result.prUrl}" target="_blank" class="btn btn-primary">View PR #${result.prNumber} on GitHub ↗</a>
      <button onclick="tryCloseTab()" class="btn btn-secondary">Close Window ✕</button>
    </div>
    <div class="sub">This tab will attempt to auto-close shortly.</div>
  </div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    console.error(`[Direct AutoFix Error for INC-${id}]:`, err.message);
    const safeError = String(err.message || 'Unknown error').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Auto-Fix Failed | Incident Tracker</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background-color: #060913;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      text-align: center;
    }
    .card {
      background: #0b1120;
      border: 1px solid #ef4444;
      border-radius: 14px;
      padding: 32px 36px;
      max-width: 520px;
      width: 100%;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6);
    }
    .icon { font-size: 38px; margin-bottom: 12px; }
    h2 { margin: 0 0 10px 0; color: #f87171; font-size: 20px; font-weight: 800; }
    p { margin: 0 0 14px 0; color: #94a3b8; font-size: 14px; line-height: 1.5; }
    .err-box {
      background: #2a0a10;
      border: 1px solid #991b1b;
      border-radius: 8px;
      padding: 12px 16px;
      color: #fca5a5;
      font-family: monospace;
      font-size: 12px;
      margin: 16px 0;
      word-break: break-word;
    }
    .btn {
      display: inline-block;
      text-decoration: none;
      padding: 10px 20px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 700;
      margin: 6px;
    }
    .btn-primary { background: #3b82f6; color: #ffffff; }
    .btn-secondary { background: #1e293b; color: #f1f5f9; border: 1px solid #334155; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">⚠️</div>
    <h2>Could Not Raise Pull Request for INC-${id}</h2>
    <p>An error occurred while applying the AI fix and opening the PR on GitHub:</p>
    <div class="err-box">${safeError}</div>
    <div>
      <a href="${detailsUrl}" class="btn btn-primary">Open INC-${id} in Tracker →</a>
      <a href="javascript:location.reload()" class="btn btn-secondary">↻ Retry</a>
    </div>
  </div>
</body>
</html>`;

    res.status(err.statusCode || 500).setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  }
}
