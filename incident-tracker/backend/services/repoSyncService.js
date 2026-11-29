import fs from 'fs';
import path from 'path';

/**
 * Determine local repository mirror directory path (used only as an offline fallback if GitHub API is unreachable)
 */
export function getLocalRepoDir() {
  if (process.env.LOCAL_REPO_DIR) {
    return path.resolve(process.env.LOCAL_REPO_DIR);
  }

  const dockerContainerPath = '/app/local-repo-mirror';
  if (fs.existsSync(dockerContainerPath)) {
    return dockerContainerPath;
  }

  const relativeHostPath = path.resolve(process.cwd(), '../../local-repo-mirror');
  if (fs.existsSync(relativeHostPath)) {
    return relativeHostPath;
  }

  return path.resolve(process.cwd(), 'local-repo-mirror');
}

/**
 * Fallback helper to read file content from local repository mirror when GitHub API is unreachable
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
