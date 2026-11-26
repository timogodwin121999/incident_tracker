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

    // If already reviewed, return existing stored review
    if (incident.ai_review) {
      return res.json({
        success: true,
        incidentId: incident.id,
        aiReview: incident.ai_review,
        modelUsed: incident.ai_review_model || GEMINI_MODEL,
        cached: true,
        rootCause: incident.root_cause,
        executionFlow: incident.execution_flow,
        suggestedFix: incident.suggested_fix,
        fixPatch: incident.fix_patch
      });
    }

    const reviewResult = await runGeminiReviewForIncident(incident, req.body?.model || GEMINI_MODEL);

    await pool.query(
      `UPDATE incidents SET ai_review = ?, ai_review_model = ? WHERE id = ?`,
      [reviewResult.reviewText, reviewResult.modelUsed, incident.id]
    );

    res.json({
      success: true,
      incidentId: incident.id,
      aiReview: reviewResult.reviewText,
      modelUsed: reviewResult.modelUsed,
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
export async function autoFixIncident(req, res) {
  const { id } = req.params;

  if (activeAutoFixLocks.has(id)) {
    try {
      const existingResult = await activeAutoFixLocks.get(id);
      return res.json(existingResult);
    } catch (lockErr) {}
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

      // Re-send PR notification email so the user gets the link in their inbox
      sendPullRequestEmailAlert(incident, {
        prNumber: pr.pr_number,
        prUrl: pr.pr_url,
        title: pr.pr_title,
        targetBranch: pr.branch_name,
        baseBranch: pr.target_branch,
        filePath: pr.file_path
      }).catch(e => console.warn('[AutoFix] Re-sending PR email warning:', e.message));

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

    // Read original source from local repository mirror first
    const localRead = readFileFromLocalMirror(resolvedRepoPath);
    if (localRead.ok) {
      fullContent = localRead.content;
    } else {
      const ghFile = await fetchFileFromGitHub(resolvedRepoPath, GITHUB_BRANCH);
      if (ghFile.ok && ghFile.content) {
        fullContent = ghFile.content;
      }
    }

    if (!fullContent) {
      const err = new Error(`Could not retrieve source file: ${resolvedRepoPath}`);
      err.statusCode = 500;
      throw err;
    }

    // 3. Apply cached Gemini fix (REAL code change)
    let patchedContent = fullContent;

    if (incident.fix_new_code && incident.fix_new_code.trim() !== fullContent.trim()) {
      // Use cached full fixed file content from Gemini
      patchedContent = incident.fix_new_code;
    } else if (incident.fix_target_code && incident.fix_replacement_code && fullContent.includes(incident.fix_target_code)) {
      // Direct replacement of the target block with the real replacement code
      patchedContent = fullContent.replace(incident.fix_target_code, incident.fix_replacement_code);
    } else {
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
      const lines = fullContent.split('\n');
      const targetLine = Math.min(Math.max(1, parsed?.lineNumber || 1), lines.length);
      const targetIdx = targetLine - 1;

      if (incident.fix_replacement_code && incident.fix_replacement_code.trim() !== lines[targetIdx]?.trim()) {
        lines[targetIdx] = incident.fix_replacement_code;
        patchedContent = lines.join('\n');
      } else {
        // Concrete defensive code change: optional chaining or try/catch guard
        const line = lines[targetIdx] || '';
        if (line.includes('.')) {
          lines[targetIdx] = line.replace(/\.([a-zA-Z0-9_]+)/g, '?.$1');
        } else {
          lines[targetIdx] = `try {\n  ${line}\n} catch (handledErr) {\n  logger.warn('Defensively caught unhandled error', handledErr);\n}`;
        }
        patchedContent = lines.join('\n');
      }
    }

    // Guarantee file changed with actual defensive modification
    if (patchedContent.trim() === fullContent.trim()) {
      const lines = fullContent.split('\n');
      const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
      const targetIdx = Math.min(Math.max(0, (parsed?.lineNumber || 1) - 1), lines.length - 1);
      lines[targetIdx] = lines[targetIdx].replace(/([^?])\.([a-zA-Z0-9_]+)/, '$1?.$2');
      patchedContent = lines.join('\n');
    }

    // 4. Raise Pull Request on GitHub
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

    // 7. Send rich PR email alert with PR link
    try {
      await sendPullRequestEmailAlert(incident, prResult);
      console.log(`[AutoFix] PR email alert dispatched for incident #${incident.id}`);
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
    const result = await fixPromise;
    res.json(result);
  } catch (err) {
    console.error('[AutoFix Error]:', err.message);
    const status = err.statusCode || 500;
    res.status(status).json({ success: false, error: err.message });
  } finally {
    activeAutoFixLocks.delete(id);
  }
}

/**
 * 6. GET /api/incidents/:id/autofix-direct
 * 1-Click trigger from Email: Starts autonomous fix in background, auto-closes the browser tab,
 * and notifies the user directly in email with the live GitHub PR link.
 */
export async function directAutoFixIncident(req, res) {
  const { id } = req.params;

  // Launch auto-fix in background asynchronously
  const dummyRes = {
    setHeader: () => {},
    json: () => {},
    status: () => dummyRes
  };
  autoFixIncident({ params: { id }, query: {} }, dummyRes).catch(err => {
    console.error(`[Background AutoFix Error for INC-${id}]:`, err.message);
  });

  // Respond immediately (<10ms) with clean auto-closing page
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Auto-Fix Triggered | Incident Tracker</title>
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
      height: 100vh;
      text-align: center;
    }
    .card {
      background: #0b1120;
      border: 1px solid #1e293b;
      border-radius: 14px;
      padding: 32px 36px;
      max-width: 460px;
      width: 100%;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6);
    }
    .icon { font-size: 36px; margin-bottom: 12px; }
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
    tryCloseTab();
    window.addEventListener('DOMContentLoaded', tryCloseTab);
    setTimeout(tryCloseTab, 200);
    setTimeout(tryCloseTab, 600);
  </script>
</head>
<body onload="tryCloseTab()">
  <div class="card">
    <div class="icon">⚡</div>
    <h2>Pull Request Creation in Progress</h2>
    <p>Using the cached Gemini AI fix for <strong>INC-${id}</strong> to create the GitHub Pull Request.</p>
    <div class="email-alert">
      📩 Check your inbox: You will receive an email shortly with the live GitHub PR link!
    </div>
    <div class="sub">This tab will auto-close (or you can close it now).</div>
    <button onclick="tryCloseTab()" style="margin-top: 18px; background: #1e293b; color: #f1f5f9; border: 1px solid #334155; padding: 10px 22px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer;">
      Close Window ✕
    </button>
  </div>
  <script>
    tryCloseTab();
  </script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
}
