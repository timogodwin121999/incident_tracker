import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.cache',
  'local-repo-mirror',
  'repo-mirror',
  'logs',
  'scratch',
  '.system_generated'
]);

const SOURCE_EXTENSIONS = new Set(['.js', '.ts', '.mjs', '.cjs', '.sql', '.json']);

/**
 * Generate visual directory tree
 */
export function generateDirectoryTree(dir, prefix = '', maxDepth = 4, currentDepth = 0) {
  if (currentDepth >= maxDepth) return '';
  let output = '';
  
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return output;
  }

  // Filter out ignored dirs and dotfiles
  entries = entries.filter(e => !IGNORED_DIRS.has(e.name) && !e.name.startsWith('.'));
  // Sort directories first, then files
  entries.sort((a, b) => {
    if (a.isDirectory() === b.isDirectory()) return a.name.localeCompare(b.name);
    return a.isDirectory() ? -1 : 1;
  });

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const isLast = i === entries.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    output += `${prefix}${connector}${entry.name}${entry.isDirectory() ? '/' : ''}\n`;

    if (entry.isDirectory()) {
      const childPrefix = prefix + (isLast ? '    ' : '│   ');
      output += generateDirectoryTree(path.join(dir, entry.name), childPrefix, maxDepth, currentDepth + 1);
    }
  }

  return output;
}

/**
 * Extract Express routes from source files
 */
export function extractRoutes(dir) {
  const routes = [];
  const files = getAllSourceFiles(dir, ['.js', '.mjs', '.ts']);

  for (const file of files) {
    const relativePath = path.relative(dir, file).replace(/\\/g, '/');
    const content = fs.readFileSync(file, 'utf-8');

    // Match patterns like: router.get('/path', handler) or app.post('/path', ...)
    const routeRegex = /(?:router|app)\.(get|post|put|delete|patch|options|all)\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*(?:[a-zA-Z0-9_\$]+\s*,\s*)*([a-zA-Z0-9_\$]+|\(?[a-zA-Z0-9_\$,\s]*\)?\s*=>)/gi;
    let match;
    while ((match = routeRegex.exec(content)) !== null) {
      const method = match[1].toUpperCase();
      const routePath = match[2];
      let handler = match[3] || 'Anonymous';
      if (handler.includes('=>') || handler.includes('function')) {
        handler = '(Inline Function)';
      }
      routes.push({
        method,
        path: routePath,
        handler: handler.trim(),
        file: relativePath
      });
    }
  }

  return routes;
}

/**
 * Extract exported functions and classes from source files
 */
export function extractExports(dir) {
  const exportsByFile = [];
  const files = getAllSourceFiles(dir, ['.js', '.mjs', '.ts']);

  for (const file of files) {
    const relativePath = path.relative(dir, file).replace(/\\/g, '/');
    const content = fs.readFileSync(file, 'utf-8');
    const symbols = [];

    // export function name(...)
    const funcRegex = /export\s+(?:async\s+)?function\s+([a-zA-Z0-9_\$]+)/g;
    let match;
    while ((match = funcRegex.exec(content)) !== null) {
      symbols.push(`function ${match[1]}()`);
    }

    // export const/let name = ...
    const constRegex = /export\s+(?:const|let|var)\s+([a-zA-Z0-9_\$]+)\s*=/g;
    while ((match = constRegex.exec(content)) !== null) {
      symbols.push(`const ${match[1]}`);
    }

    // export class Name
    const classRegex = /export\s+class\s+([a-zA-Z0-9_\$]+)/g;
    while ((match = classRegex.exec(content)) !== null) {
      symbols.push(`class ${match[1]}`);
    }

    // export default
    if (/export\s+default\s+/g.test(content)) {
      symbols.push('default export');
    }

    if (symbols.length > 0) {
      exportsByFile.push({
        file: relativePath,
        symbols
      });
    }
  }

  return exportsByFile;
}

/**
 * Get last 5 git commits
 */
export function getLastCommits(dir, count = 5) {
  try {
    const log = execSync(`git log -n ${count} --pretty=format:"* %h - %an: %s (%cd)" --date=short`, {
      cwd: dir,
      encoding: 'utf-8'
    });
    return log.trim();
  } catch (e) {
    return '* (No git commit history available)';
  }
}

/**
 * Recursively find all source files matching extensions
 */
export function getAllSourceFiles(dir, extensions = ['.js']) {
  let results = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        results = results.concat(getAllSourceFiles(fullPath, extensions));
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (extensions.includes(ext) && !entry.name.endsWith('.min.js') && !entry.name.endsWith('.bundle.js')) {
        results.push(fullPath);
      }
    }
  }

  return results;
}

/**
 * Generate full REPO_MAP.md content
 */
export function buildRepoMap(dir, pathPrefix = '') {
  const cleanPrefix = pathPrefix ? pathPrefix.replace(/\/+$/, '') + '/' : '';
  const tree = generateDirectoryTree(dir);
  const routes = extractRoutes(dir);
  const exportsList = extractExports(dir);
  const commits = getLastCommits(dir, 5);

  let md = cleanPrefix ? `# MODULE MAP: ${pathPrefix}\n\n` : '# REPOSITORY MAP\n\n';

  md += '## 1. Directory Structure\n```text\n';
  md += tree || '(empty)\n';
  md += '```\n\n';

  md += '## 2. API Routes (METHOD /path -> Handler)\n\n';
  if (routes.length > 0) {
    md += '| Method | Route Path | Handler / Scope | File |\n';
    md += '|---|---|---|---|\n';
    for (const r of routes) {
      md += `| \`${r.method}\` | \`${r.path}\` | \`${r.handler}\` | \`${cleanPrefix}${r.file}\` |\n`;
    }
  } else {
    md += '_No express routes detected._\n';
  }
  md += '\n';

  md += '## 3. Exported Functions & Modules\n\n';
  if (exportsList.length > 0) {
    for (const item of exportsList) {
      md += `- **\`${cleanPrefix}${item.file}\`**\n`;
      for (const s of item.symbols) {
        md += `  - \`${s}\`\n`;
      }
    }
  } else {
    md += '_No exports detected._\n';
  }
  md += '\n';

  if (!cleanPrefix) {
    md += '## 4. Last 5 Commits\n\n';
    md += commits ? `${commits}\n\n` : '_No commit history._\n\n';
  }

  return md;
}

/**
 * Pack clean source files into CODE_BUNDLE.txt
 */
export function packCodeBundle(dir, pathPrefix = '') {
  const cleanPrefix = pathPrefix ? pathPrefix.replace(/\/+$/, '') + '/' : '';
  const allowedExts = ['.js', '.mjs', '.sql', '.prisma', '.env.example'];
  const files = getAllSourceFiles(dir, allowedExts);

  // Filter out test files or non-core bundles to keep code bundle lean and high-density
  const relevantFiles = files.filter(f => {
    const rel = path.relative(dir, f).replace(/\\/g, '/');
    if (rel.includes('test/') || rel.includes('tests/') || rel.includes('coverage/')) return false;
    if (rel.endsWith('.map') || rel.endsWith('.lock')) return false;
    return true;
  });

  let bundle = '';
  for (const file of relevantFiles) {
    const relativePath = cleanPrefix + path.relative(dir, file).replace(/\\/g, '/');
    let content = '';
    try {
      content = fs.readFileSync(file, 'utf-8');
    } catch (e) {
      continue;
    }

    bundle += `================================================================================\n`;
    bundle += `FILE: ${relativePath}\n`;
    bundle += `================================================================================\n`;
    bundle += content;
    if (!content.endsWith('\n')) bundle += '\n';
    bundle += '\n';
  }

  return bundle;
}
