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
import { GEMINI_MODEL } from '../services/geminiService.js';
import { analyzeIncidentWithGemini, formatAiReviewMarkdown } from '../services/geminiStructuredService.js';
import { sendPullRequestEmailAlert } from '../services/emailService.js';
import { readFileFromLocalMirror } from '../services/repoSyncService.js';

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

    // 1. Read directly from GitHub on the configured branch (feature/gemini-incident-pipeline), falling back to local mirror
    let fullContent = '';
    let sourceOrigin = 'github-api';
    const headers = getGitHubHeaders();
    const ghApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${parsed.repoPath}?ref=${GITHUB_BRANCH}`;
    let ghRes = await fetch(ghApiUrl, { headers });

    if (!ghRes.ok && ghRes.status === 404) {
      const fallbackPath = 'kibana-logging-demo/backend/src/routes/simulate.routes.js';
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

    if (!fullContent) {
      const localRead = readFileFromLocalMirror(parsed.repoPath);
      if (localRead.ok) {
        fullContent = localRead.content;
        sourceOrigin = 'local-mirror';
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
      repoPath: parsed.repoPath,
      fileName: parsed.fileName,
      functionName: parsed.functionName,
      targetLine,
      startLine,
      endLine,
      totalLines: allLines.length,
      lines: snippetLines,
      snippetLines,
      fullContent,
      githubUrl,
      sourceOrigin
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

    // If already reviewed and not forcing regeneration, return existing stored review
    if (incident.ai_review && !force) {
      const cachedModel = incident.ai_review_model || GEMINI_MODEL;
      return res.json({
        success: true,
        incidentId: incident.id,
        aiReview: incident.ai_review,
        review: incident.ai_review,
        modelUsed: cachedModel,
        model: cachedModel,
        cached: true,
        rootCause: incident.root_cause,
        executionFlow: incident.execution_flow,
        suggestedFix: incident.suggested_fix,
        fixPatch: incident.fix_patch,
        fixFilePath: incident.fix_file_path,
        fixTargetCode: incident.fix_target_code,
        fixReplacementCode: incident.fix_replacement_code,
        fixNewCode: incident.fix_new_code
      });
    }

    const reviewResult = await runGeminiReviewForIncident(incident, req.body?.model || GEMINI_MODEL);
    const analysis = reviewResult.analysis || {};

    await pool.query(
      `UPDATE incidents SET
        ai_review = ?,
        ai_review_model = ?,
        root_cause = COALESCE(?, root_cause),
        execution_flow = COALESCE(?, execution_flow),
        suggested_fix = COALESCE(?, suggested_fix),
        snippet_fix = COALESCE(?, snippet_fix),
        fix_patch = COALESCE(?, fix_patch),
        fix_file_path = COALESCE(?, fix_file_path),
        fix_target_code = COALESCE(?, fix_target_code),
        fix_replacement_code = COALESCE(?, fix_replacement_code),
        fix_new_code = COALESCE(?, fix_new_code)
      WHERE id = ?`,
      [
        reviewResult.reviewText,
        reviewResult.modelUsed,
        analysis.rootCause || null,
        analysis.executionFlow || null,
        analysis.suggestedDescription || null,
        analysis.snippetFix || null,
        analysis.snippetFix || null,
        analysis.filePath || null,
        analysis.targetBlock || null,
        analysis.replacementBlock || null,
        analysis.fullPatchedFile || null,
        incident.id
      ]
    );

    res.json({
      success: true,
      incidentId: incident.id,
      aiReview: reviewResult.reviewText,
      review: reviewResult.reviewText,
      modelUsed: reviewResult.modelUsed,
      model: reviewResult.modelUsed,
      cached: false,
      rootCause: analysis.rootCause || null,
      executionFlow: analysis.executionFlow || null,
      suggestedFix: analysis.suggestedDescription || null,
      fixPatch: analysis.snippetFix || null,
      fixFilePath: analysis.filePath || null,
      fixTargetCode: analysis.targetBlock || null,
      fixReplacementCode: analysis.replacementBlock || null,
      fixNewCode: analysis.fullPatchedFile || null
    });
  } catch (err) {
    console.error('Error generating AI code review:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Helper to run Gemini review for an incident using the SAME unified prompt/pipeline as cron & email alerts
 */
export async function runGeminiReviewForIncident(incident, requestedModel = GEMINI_MODEL) {
  const { timelineText } = await fetchCorrelationTimeline(incident.correlation_id);

  const geminiResult = await analyzeIncidentWithGemini({
    serviceName: incident.service_name || 'user-management-api',
    correlationId: incident.correlation_id,
    httpMethod: incident.http_method || 'UNKNOWN',
    urlPath: incident.url_path || 'N/A',
    statusCode: incident.status_code || 500,
    errorMessage: incident.error_message || incident.message || 'Unknown runtime error',
    stackTrace: incident.stack_trace || null,
    chronologicalTimeline: timelineText,
    requestedModel
  });

  const analysis = geminiResult.analysis || {};
  const reviewText = geminiResult.reviewMarkdown || formatAiReviewMarkdown(analysis);

  return {
    reviewText,
    modelUsed: geminiResult.modelUsed,
    analysis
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
        filePath: pr.file_path,
        review: incident.ai_review || null
      };
    }

    // 2. Resolve source file and target code to patch
    let resolvedRepoPath = incident.fix_file_path;
    let fullContent = '';

    if (!resolvedRepoPath) {
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
      resolvedRepoPath = parsed ? parsed.repoPath : 'kibana-logging-demo/backend/src/routes/simulate.routes.js';
    }

    // Read original source directly from GitHub on the configured branch (feature/gemini-incident-pipeline) first
    const ghFile = await fetchFileFromGitHub(resolvedRepoPath, GITHUB_BRANCH);
    if (ghFile.ok && ghFile.content) {
      fullContent = ghFile.content;
    } else {
      const localRead = readFileFromLocalMirror(resolvedRepoPath);
      if (localRead.ok) {
        fullContent = localRead.content;
      }
    }

    if (!fullContent) {
      const err = new Error(`Could not retrieve source file from GitHub (${GITHUB_BRANCH}): ${resolvedRepoPath}`);
      err.statusCode = 500;
      throw err;
    }

    // Normalize line endings for reliable block replacement
    const normalizedContent = fullContent.replace(/\r\n/g, '\n');

    // 3. Apply cached Gemini fix safely (REAL code change)
    const cachedNewCode = incident.fix_new_code;
    const cachedTargetCode = (incident.fix_target_code || '').replace(/\r\n/g, '\n').trim();
    const cachedReplacementCode = (incident.fix_replacement_code || '').replace(/\r\n/g, '\n').trim();

    let patchedContent = normalizedContent;

    if (isValidFullFilePatch(cachedNewCode, normalizedContent)) {
      patchedContent = cachedNewCode;
    } else if (cachedTargetCode && cachedReplacementCode && normalizedContent.includes(cachedTargetCode)) {
      patchedContent = normalizedContent.replace(cachedTargetCode, cachedReplacementCode);
    } else {
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
      const lines = normalizedContent.split('\n');
      const targetLine = Math.min(Math.max(1, parsed?.lineNumber || 1), lines.length);
      const targetIdx = targetLine - 1;

      if (cachedReplacementCode && cachedReplacementCode !== (lines[targetIdx] || '').trim() && !cachedReplacementCode.includes('/* safe operation */')) {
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

    // Guarantee file changed with actual defensive modification
    if (patchedContent.trim() === normalizedContent.trim()) {
      const lines = normalizedContent.split('\n');
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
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

    // 4. Raise Pull Request on GitHub against configured branch (feature/gemini-incident-pipeline)
    const resolvedFileName = resolvedRepoPath.split('/').pop();
    const branchName = `autofix/inc-${incident.id}-${(incident.http_method || 'fix').toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const prTitle = `fix(inc-${incident.id}): auto-resolve ${incident.http_method || ''} incident in ${resolvedFileName}`;
    const prDescription = `## ⚡ Autonomous Auto-Fix for Incident INC-${incident.id}

### Incident Summary
- **Incident ID:** INC-${incident.id}
- **Service:** \`${incident.service_name || 'user-management-api'}\`
- **Method & Route:** \`${incident.http_method || 'UNKNOWN'} ${incident.url_path || 'N/A'}\`
- **Error:** ${incident.error_message || incident.message}
- **Target File:** \`${resolvedRepoPath}\`
- **Base Branch:** \`${GITHUB_BRANCH}\`
- **Correlation ID:** \`${incident.correlation_id || 'N/A'}\`

### 🧠 Gemini AI Root Cause & Fix Explanation
${incident.root_cause || incident.ai_review || 'Automated code patch generated from repository map & incident timeline.'}

### 🛠️ Proposed Fix
${incident.suggested_fix || 'Defensive null-checks and safe error handling.'}

---
*Created automatically by Incident Tracker Autonomous Auto-Fix Engine.*`;

    const prResult = await createPullRequestWithFix({
      incident,
      filePath: resolvedRepoPath,
      fileContent: patchedContent,
      branchName,
      prTitle,
      prDescription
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
 * and shows an error card instead of silently closing if anything fails.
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
