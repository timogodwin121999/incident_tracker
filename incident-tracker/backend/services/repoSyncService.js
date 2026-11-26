import fs from 'fs';
import path from 'path';
import { exec, execSync } from 'child_process';
import { promisify } from 'util';
import { buildRepoMap, packCodeBundle } from './generateRepoMap.js';

const execAsync = promisify(exec);

let syncInFlightPromise = null;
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
 * Determine workspace directory containing active local app modules (e.g. unpushed branches)
 */
export function getWorkspaceDir() {
  if (process.env.WORKSPACE_DIR && fs.existsSync(process.env.WORKSPACE_DIR)) {
    return path.resolve(process.env.WORKSPACE_DIR);
  }
  const dockerWorkspace = '/app/workspace';
  if (fs.existsSync(dockerWorkspace)) {
    return dockerWorkspace;
  }
  const hostWorkspace = path.resolve(process.cwd(), '../..');
  if (fs.existsSync(path.join(hostWorkspace, 'docker-compose.yml'))) {
    return hostWorkspace;
  }
  return null;
}

/**
 * List workspace app folders that do not yet exist in local-repo-mirror
 */
function getMissingWorkspaceApps(repoDir, workspaceDir) {
  if (!workspaceDir || !fs.existsSync(workspaceDir)) return [];
  const skip = new Set(['local-repo-mirror', 'node_modules', '.git', '.cache', 'mysql-init']);
  try {
    return fs
      .readdirSync(workspaceDir, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('.') && !skip.has(d.name))
      .filter(d => !fs.existsSync(path.join(repoDir, d.name)))
      .map(d => d.name)
      .sort();
  } catch (e) {
    return [];
  }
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
  // Fast-path: if synced within last 30s, return immediately without blocking git
  if (memoryCache.repoMap && (Date.now() - memoryCache.lastChecked < 30000)) {
    return {
      sha: memoryCache.sha,
      repoMap: memoryCache.repoMap,
      codeBundle: memoryCache.codeBundle,
      repoDir: getLocalRepoDir(),
      rebuilt: false
    };
  }

  // Coalesce concurrent cron calls so multiple app crons never block or race
  if (syncInFlightPromise) {
    return syncInFlightPromise;
  }

  syncInFlightPromise = (async () => {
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

    // 1. Pull latest code asynchronously (never blocks Node event loop or other crons)
    let repoCleaned = false;
    try {
      const gitEnv = {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0'
      };

      if (token && owner && repo) {
        const authOrigin = `https://${token}@github.com/${owner}/${repo}.git`;
        try {
          await execAsync(`git remote set-url origin "${authOrigin}"`, { cwd: repoDir, env: gitEnv });
        } catch (e) {}
      }

      const { stdout: pullOut } = await execAsync(
        `git fetch origin ${branch} && git reset --hard origin/${branch} && git clean -fd -e .cache`,
        {
          cwd: repoDir,
          env: gitEnv,
          timeout: 30000
        }
      );
      if (pullOut && pullOut.includes('Removing ')) {
        repoCleaned = true;
      }
    } catch (pullErr) {
      console.warn(`[RepoSync] Warning: git fetch failed (${pullErr.message}). Continuing with local mirror state.`);
    }

    // 2. Read commit hash (HEAD) & detect unpushed local workspace modules
    let currentSha = 'unknown';
    try {
      const { stdout } = await execAsync('git rev-parse HEAD', { cwd: repoDir });
      currentSha = stdout.trim();
    } catch (e) {
      console.warn('[RepoSync] Could not read git rev-parse HEAD:', e.message);
    }

    const workspaceDir = getWorkspaceDir();
    const missingApps = getMissingWorkspaceApps(repoDir, workspaceDir);
    const effectiveSha = missingApps.length > 0
      ? `${currentSha}+ws:${missingApps.join(',')}`
      : currentSha;

    fs.mkdirSync(cacheDir, { recursive: true });

    // 3. Compare with last_sha.txt
    let cachedSha = null;
    if (fs.existsSync(lastShaFile)) {
      try {
        cachedSha = fs.readFileSync(lastShaFile, 'utf-8').trim();
      } catch (e) {}
    }

    const cacheFilesExist = fs.existsSync(repoMapFile) && fs.existsSync(codeBundleFile);

    if (!repoCleaned && cachedSha && cachedSha === effectiveSha && cacheFilesExist) {
      if (!memoryCache.repoMap || memoryCache.sha !== effectiveSha) {
        memoryCache = {
          sha: effectiveSha,
          repoMap: fs.readFileSync(repoMapFile, 'utf-8'),
          codeBundle: fs.readFileSync(codeBundleFile, 'utf-8'),
          lastChecked: Date.now()
        };
      } else {
        memoryCache.lastChecked = Date.now();
      }

      console.log(`[RepoSync] HEAD unchanged (${effectiveSha.slice(0, 7)}) — loaded cached REPO_MAP.md & CODE_BUNDLE.txt.`);

      return {
        sha: effectiveSha,
        repoMap: memoryCache.repoMap,
        codeBundle: memoryCache.codeBundle,
        repoDir,
        rebuilt: false
      };
    }

    // 4. New SHA or cache missing: Rebuild REPO_MAP.md and CODE_BUNDLE.txt
    console.log(`[RepoSync] New commit/workspace state detected (${effectiveSha.slice(0, 24)}). Generating REPO_MAP.md and CODE_BUNDLE.txt...`);

    const startTime = Date.now();
    let repoMap = buildRepoMap(repoDir);
    let codeBundle = packCodeBundle(repoDir);

    // Overlay active local workspace apps (e.g. network-operations, payment-network) if not yet pushed to origin/main
    for (const appFolder of missingApps) {
      const appDir = path.join(workspaceDir, appFolder);
      repoMap += `\n${buildRepoMap(appDir, appFolder)}`;
      codeBundle += `\n${packCodeBundle(appDir, appFolder)}`;
    }

    fs.writeFileSync(repoMapFile, repoMap, 'utf-8');
    fs.writeFileSync(codeBundleFile, codeBundle, 'utf-8');
    fs.writeFileSync(lastShaFile, effectiveSha, 'utf-8');

    memoryCache = {
      sha: effectiveSha,
      repoMap,
      codeBundle,
      lastChecked: Date.now()
    };

    const elapsed = Date.now() - startTime;
    console.log(`[RepoSync] Rebuilt REPO_MAP.md (${(repoMap.length / 1024).toFixed(1)} KB) and CODE_BUNDLE.txt (${(codeBundle.length / 1024).toFixed(1)} KB) in ${elapsed}ms.`);

    return {
      sha: effectiveSha,
      repoMap,
      codeBundle,
      repoDir,
      rebuilt: true
    };
  })();

  try {
    return await syncInFlightPromise;
  } finally {
    syncInFlightPromise = null;
  }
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
 * Read file content directly from local mirror, falling back to active local workspace mounts
 */
export function readFileFromLocalMirror(relativeRepoPath) {
  const cleanRel = String(relativeRepoPath || '').replace(/^[\\/]+/, '');
  if (!cleanRel) {
    return { ok: false, error: 'Empty relative file path' };
  }

  const repoDir = getLocalRepoDir();
  const mirrorPath = path.join(repoDir, cleanRel);
  if (fs.existsSync(mirrorPath) && fs.statSync(mirrorPath).isFile()) {
    return {
      ok: true,
      content: fs.readFileSync(mirrorPath, 'utf-8'),
      fullPath: mirrorPath,
      origin: 'local-mirror'
    };
  }

  const workspaceDir = getWorkspaceDir();
  if (workspaceDir) {
    const workspacePath = path.join(workspaceDir, cleanRel);
    if (fs.existsSync(workspacePath) && fs.statSync(workspacePath).isFile()) {
      return {
        ok: true,
        content: fs.readFileSync(workspacePath, 'utf-8'),
        fullPath: workspacePath,
        origin: 'workspace'
      };
    }
  }

  return {
    ok: false,
    error: `File not found in local repository mirror or workspace: ${relativeRepoPath}`
  };
}
