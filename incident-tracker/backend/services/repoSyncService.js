import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { buildRepoMap, packCodeBundle } from './generateRepoMap.js';

let memoryCache = {
  sha: null,
  repoMap: null,
  codeBundle: null,
  lastChecked: 0
};

/**
 * Determine local repository mirror directory path
 */
export function getLocalRepoDir() {
  if (process.env.LOCAL_REPO_DIR) {
    return path.resolve(process.env.LOCAL_REPO_DIR);
  }

  // Inside Docker container
  const dockerContainerPath = '/app/local-repo-mirror';
  if (fs.existsSync(dockerContainerPath)) {
    return dockerContainerPath;
  }

  // Host path relative to incident-tracker/backend
  const relativeHostPath = path.resolve(process.cwd(), '../../local-repo-mirror');
  if (fs.existsSync(relativeHostPath)) {
    return relativeHostPath;
  }

  // Fallback to process.cwd()/local-repo-mirror
  return path.resolve(process.cwd(), 'local-repo-mirror');
}

/**
 * Ensure the local mirror exists, cloning from GitHub if necessary
 */
export function ensureLocalMirrorExists(repoDir) {
  const gitDir = path.join(repoDir, '.git');
  if (fs.existsSync(gitDir)) {
    return true;
  }

  const owner = process.env.GITHUB_OWNER || 'timogodwin121999';
  const repo = process.env.GITHUB_REPO || 'incident_tracker';
  const token = process.env.GITHUB_TOKEN;
  const cloneUrl = token
    ? `https://${token}@github.com/${owner}/${repo}.git`
    : `https://github.com/${owner}/${repo}.git`;

  console.log(`[RepoSync] Initializing local repository mirror at: ${repoDir}...`);
  fs.mkdirSync(repoDir, { recursive: true });

  try {
    execSync(`git clone "${cloneUrl}" "${repoDir}"`, { stdio: 'inherit' });
    console.log('[RepoSync] Repository mirror successfully cloned.');
    return true;
  } catch (err) {
    console.error('[RepoSync] Failed to clone repository mirror:', err.message);
    return false;
  }
}

/**
 * Phase 1: Startup & Every-Minute Repo Prep
 * Pulls latest code, checks commit hash (HEAD), and re-indexes only if SHA changed.
 */
export async function syncAndMapRepo() {
  const repoDir = getLocalRepoDir();
  const cacheDir = path.join(repoDir, '.cache');
  const lastShaFile = path.join(cacheDir, 'last_sha.txt');
  const repoMapFile = path.join(cacheDir, 'REPO_MAP.md');
  const codeBundleFile = path.join(cacheDir, 'CODE_BUNDLE.txt');

  ensureLocalMirrorExists(repoDir);

  const branch = process.env.GITHUB_BRANCH || 'main';
  const token = process.env.GITHUB_TOKEN;
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;

  // 1. Pull latest code locally
  try {
    const gitEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0'
    };

    if (token && owner && repo) {
      const authOrigin = `https://${token}@github.com/${owner}/${repo}.git`;
      try {
        execSync(`git remote set-url origin "${authOrigin}"`, { cwd: repoDir, env: gitEnv, stdio: 'ignore' });
      } catch (e) {}
    }

    execSync(`git fetch origin ${branch} && git reset --hard origin/${branch}`, {
      cwd: repoDir,
      env: gitEnv,
      stdio: 'pipe',
      timeout: 10000
    });
  } catch (pullErr) {
    console.warn(`[RepoSync] Warning: git fetch failed (${pullErr.message}). Continuing with local mirror state.`);
  }

  // 2. Read commit hash (HEAD)
  let currentSha = 'unknown';
  try {
    currentSha = execSync('git rev-parse HEAD', { cwd: repoDir, encoding: 'utf-8' }).trim();
  } catch (e) {
    console.warn('[RepoSync] Could not read git rev-parse HEAD:', e.message);
  }

  fs.mkdirSync(cacheDir, { recursive: true });

  // 3. Compare with last_sha.txt
  let cachedSha = null;
  if (fs.existsSync(lastShaFile)) {
    try {
      cachedSha = fs.readFileSync(lastShaFile, 'utf-8').trim();
    } catch (e) {}
  }

  const cacheFilesExist = fs.existsSync(repoMapFile) && fs.existsSync(codeBundleFile);

  if (cachedSha && cachedSha === currentSha && cacheFilesExist) {
    // Same SHA (99% of ticks): Skips scanning completely, loads from disk/memory in 1ms
    if (!memoryCache.repoMap || memoryCache.sha !== currentSha) {
      memoryCache = {
        sha: currentSha,
        repoMap: fs.readFileSync(repoMapFile, 'utf-8'),
        codeBundle: fs.readFileSync(codeBundleFile, 'utf-8'),
        lastChecked: Date.now()
      };
    }

    return {
      sha: currentSha,
      repoMap: memoryCache.repoMap,
      codeBundle: memoryCache.codeBundle,
      repoDir,
      rebuilt: false
    };
  }

  // 4. New SHA or cache missing: Rebuild REPO_MAP.md and CODE_BUNDLE.txt
  console.log(`[RepoSync] New commit detected (${currentSha.slice(0, 7)}). Generating REPO_MAP.md and CODE_BUNDLE.txt...`);

  const startTime = Date.now();
  const repoMap = buildRepoMap(repoDir);
  const codeBundle = packCodeBundle(repoDir);

  fs.writeFileSync(repoMapFile, repoMap, 'utf-8');
  fs.writeFileSync(codeBundleFile, codeBundle, 'utf-8');
  fs.writeFileSync(lastShaFile, currentSha, 'utf-8');

  memoryCache = {
    sha: currentSha,
    repoMap,
    codeBundle,
    lastChecked: Date.now()
  };

  const elapsed = Date.now() - startTime;
  console.log(`[RepoSync] Rebuilt REPO_MAP.md (${(repoMap.length / 1024).toFixed(1)} KB) and CODE_BUNDLE.txt (${(codeBundle.length / 1024).toFixed(1)} KB) in ${elapsed}ms.`);

  return {
    sha: currentSha,
    repoMap,
    codeBundle,
    repoDir,
    rebuilt: true
  };
}

/**
 * Retrieve cached repository map and code bundle from memory or disk
 */
export function getCachedRepoContext() {
  if (memoryCache.repoMap && memoryCache.codeBundle) {
    return memoryCache;
  }
  const repoDir = getLocalRepoDir();
  const cacheDir = path.join(repoDir, '.cache');
  const repoMapFile = path.join(cacheDir, 'REPO_MAP.md');
  const codeBundleFile = path.join(cacheDir, 'CODE_BUNDLE.txt');
  const lastShaFile = path.join(cacheDir, 'last_sha.txt');

  if (fs.existsSync(repoMapFile) && fs.existsSync(codeBundleFile)) {
    const sha = fs.existsSync(lastShaFile) ? fs.readFileSync(lastShaFile, 'utf-8').trim() : 'cached';
    memoryCache = {
      sha,
      repoMap: fs.readFileSync(repoMapFile, 'utf-8'),
      codeBundle: fs.readFileSync(codeBundleFile, 'utf-8'),
      lastChecked: Date.now()
    };
    return memoryCache;
  }

  return null;
}

/**
 * Read file content directly from local mirror instead of GitHub API
 */
export function readFileFromLocalMirror(relativeRepoPath) {
  const repoDir = getLocalRepoDir();
  const fullPath = path.join(repoDir, relativeRepoPath);
  if (fs.existsSync(fullPath)) {
    return {
      ok: true,
      content: fs.readFileSync(fullPath, 'utf-8'),
      fullPath
    };
  }
  return {
    ok: false,
    error: `File not found in local repository mirror: ${relativeRepoPath}`
  };
}
