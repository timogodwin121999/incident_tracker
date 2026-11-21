import pool from '../config/db.js';
import { parseStackTrace } from '../services/logScanner.js';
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

    // Attempt to fetch source code snippet
    const parsed = parseStackTrace(incident.stack_trace, incident.service_name, incident.message);
    let codeSnippet = '';
    let targetFileName = 'Application Source';
    let targetLineNumber = parsed ? parsed.lineNumber : 'Unknown';

    if (parsed) {
      targetFileName = parsed.fileName || parsed.repoPath;
      try {
        const ghFile = await fetchFileFromGitHub(parsed.repoPath, GITHUB_BRANCH);
        if (ghFile.ok && ghFile.content) {
          const lines = ghFile.content.split('\n');
          const tLine = parsed.lineNumber;
          const s = Math.max(0, tLine - 10);
          const e = Math.min(lines.length, tLine + 10);
          codeSnippet = lines.slice(s, e).map((l, idx) => `${s + idx + 1}: ${l}`).join('\n');
        }
      } catch (e) {
        console.warn('[Gemini Code Fetch Warning]:', e.message);
      }
    }

    // Build structured prompt for Gemini
    const prompt = `You are a Principal Software Reliability Engineer and Expert Full-Stack Developer.
An error incident was logged in a production environment:

[INCIDENT DETAILS]
- Incident ID: INC-${incident.id}
- Service: ${incident.service_name || 'user-management-api'}
- HTTP Method: ${incident.http_method || 'UNKNOWN'}
- HTTP Status Code: ${incident.status_code || 500}
- Error Message: ${incident.error_message || incident.message}
- File: ${targetFileName} (Target Line: ${targetLineNumber})

[STACK TRACE]
${incident.stack_trace || 'No explicit stack trace available'}

[CODE SNIPPET FROM GITHUB (NEAR ERROR)]
${codeSnippet || 'Code snippet not directly available'}

Please provide a clear, professional, and actionable code review containing:
1. 🔍 **Root Cause Explanation**: Explain in 2-3 concise paragraphs why this error occurred.
2. 🛠️ **Recommended Code Changes**: Exact code improvements, defensive guards, input validation, or try/catch handling needed.
3. 💻 **Proposed Fix (Code Block)**: Provide the clean, production-ready replacement code snippet in markdown \`\`\`javascript.
4. 🛡️ **Long-term Resilience Recommendations**: Suggestions to prevent future incidents (e.g. timeouts, rate limits, schema validation).`;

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
