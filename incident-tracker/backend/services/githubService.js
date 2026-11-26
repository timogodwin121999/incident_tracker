export const GITHUB_OWNER = process.env.GITHUB_OWNER;
export const GITHUB_REPO = process.env.GITHUB_REPO;
export const GITHUB_BRANCH = process.env.GITHUB_BRANCH;
export const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

export function getGitHubHeaders() {
  const headers = {
    'User-Agent': 'incident-tracker-app',
    'Accept': 'application/vnd.github.v3+json'
  };
  if (GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${GITHUB_TOKEN}`;
  }
  return headers;
}

/**
 * Fetch raw file content and SHA from GitHub
 */
export async function fetchFileFromGitHub(repoPath, ref = GITHUB_BRANCH) {
  const ghHeaders = getGitHubHeaders();
  const ghApiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${repoPath}?ref=${ref}`;
  const response = await fetch(ghApiUrl, { headers: ghHeaders });
  
  if (!response.ok) {
    return { ok: false, status: response.status, response };
  }

  const data = await response.json();
  const content = data.content ? Buffer.from(data.content, 'base64').toString('utf-8') : '';
  return {
    ok: true,
    sha: data.sha,
    content,
    raw: data
  };
}

/**
 * Query current state of a Pull Request on GitHub (OPEN, MERGED, CLOSED)
 */
export async function getPullRequestLiveStatus(prNumber) {
  const ghHeaders = getGitHubHeaders();
  const response = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/pulls/${prNumber}`, {
    headers: ghHeaders
  });

  if (!response.ok) {
    return null;
  }

  const data = await response.json();
  let status = 'OPEN';
  if (data.merged_at || data.merged) {
    status = 'MERGED';
  } else if (data.state === 'closed') {
    status = 'CLOSED';
  }

  return {
    status,
    htmlUrl: data.html_url,
    title: data.title,
    mergedAt: data.merged_at,
    closedAt: data.closed_at,
    state: data.state
  };
}

/**
 * Create a new branch, commit modified code, and raise a Pull Request
 */
export async function createPullRequestWithFix({
  incident,
  filePath,
  fileContent,
  branchName,
  prTitle,
  prDescription,
  repoFullName,
  baseBranchName
}) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not configured.');
  }

  let targetOwner = GITHUB_OWNER;
  let targetRepo = GITHUB_REPO;
  if (repoFullName && repoFullName.includes('/')) {
    const [o, r] = repoFullName.split('/');
    if (o && r) {
      targetOwner = o.trim();
      targetRepo = r.trim();
    }
  }
  const targetBaseBranch = baseBranchName || GITHUB_BRANCH || 'main';

  const ghHeaders = getGitHubHeaders();

  // 1. Get SHA of base branch
  const baseRefRes = await fetch(
    `https://api.github.com/repos/${targetOwner}/${targetRepo}/git/ref/heads/${targetBaseBranch}`,
    { headers: ghHeaders }
  );

  if (!baseRefRes.ok) {
    const errText = await baseRefRes.text();
    throw new Error(`Failed to fetch base branch ref (${targetOwner}/${targetRepo}@${targetBaseBranch}): ${errText}`);
  }

  const baseRefData = await baseRefRes.json();
  const baseSha = baseRefData.object.sha;

  // 2. Generate clean target branch name
  const timestamp = Date.now().toString().slice(-6);
  const targetBranch = (branchName || `fix/inc-${incident.id}-${timestamp}`).trim().replace(/[^a-zA-Z0-9_\-\/]/g, '-');

  // 3. Create the new branch from base branch
  const createBranchRes = await fetch(`https://api.github.com/repos/${targetOwner}/${targetRepo}/git/refs`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({
      ref: `refs/heads/${targetBranch}`,
      sha: baseSha
    })
  });

  if (!createBranchRes.ok && createBranchRes.status !== 422) {
    const errText = await createBranchRes.text();
    throw new Error(`Failed to create branch ${targetBranch}: ${errText}`);
  }

  // 4. Check existing file SHA in target branch and ensure file has actual changes
  const fileRes = await fetch(
    `https://api.github.com/repos/${targetOwner}/${targetRepo}/contents/${filePath}?ref=${targetBranch}`,
    { headers: ghHeaders }
  );

  let fileSha = undefined;
  if (fileRes.ok) {
    const fileData = await fileRes.json();
    fileSha = fileData.sha;
    if (fileData.content) {
      const existingContent = Buffer.from(fileData.content, 'base64').toString('utf-8');
      if (existingContent.trim() === fileContent.trim()) {
        const error = new Error(
          'No code changes detected. The submitted code is identical to the existing file in the repository (PR would show 0 files changed). Please apply the AI suggestion or make edits before raising the PR.'
        );
        error.statusCode = 400;
        throw error;
      }
    }
  }

  // 5. Commit updated file content
  const commitMsg = prTitle ? `fix: ${prTitle}` : `fix(inc-${incident.id}): resolve ${incident.message?.slice(0, 50) || 'error'}`;
  const updateFileRes = await fetch(
    `https://api.github.com/repos/${targetOwner}/${targetRepo}/contents/${filePath}`,
    {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: commitMsg,
        content: Buffer.from(fileContent, 'utf-8').toString('base64'),
        branch: targetBranch,
        ...(fileSha ? { sha: fileSha } : {})
      })
    }
  );

  if (!updateFileRes.ok) {
    const errText = await updateFileRes.text();
    throw new Error(`Failed to commit file ${filePath} to branch ${targetBranch}: ${errText}`);
  }

  // 6. Create the Pull Request
  const finalPrTitle = prTitle || `Fix: [INC-${incident.id}] Resolve ${incident.message?.slice(0, 50) || 'Runtime Error'}`;
  const finalPrBody = prDescription || `## Incident Fix: INC-${incident.id}

### 📋 Overview
- **Incident ID:** INC-${incident.id}
- **Service:** \`${incident.service_name || 'network-operations'}\`
- **Method:** \`${incident.http_method || 'N/A'}\`
- **Error:** ${incident.message || 'N/A'}

### 🛠️ Changes Applied
Automated fix proposed via Incident Tracker AI Code Review and reviewed by the engineer.

*Created via Incident Tracker AI Agent.*`;

  const prRes = await fetch(`https://api.github.com/repos/${targetOwner}/${targetRepo}/pulls`, {
    method: 'POST',
    headers: ghHeaders,
    body: JSON.stringify({
      title: finalPrTitle,
      head: targetBranch,
      base: targetBaseBranch,
      body: finalPrBody
    })
  });

  if (!prRes.ok) {
    const errText = await prRes.text();
    throw new Error(`Failed to create Pull Request: ${errText}`);
  }

  const prData = await prRes.json();

  return {
    prNumber: prData.number,
    prUrl: prData.html_url,
    title: finalPrTitle,
    targetBranch,
    baseBranch: targetBaseBranch,
    filePath
  };
}
