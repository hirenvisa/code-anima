// Resolve the input (folder or git URL), walk it, and read the source files.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MAX_FILES = 300;
const MAX_FILE_BYTES = 512 * 1024;

export const LANGUAGES = {
  '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'tsx',
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript',
  '.py': 'python', '.go': 'go', '.java': 'java', '.cs': 'csharp',
};

const SKIP_DIRS = new Set([
  'node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'coverage', '__pycache__',
  'venv', '.venv', 'env', 'migrations', 'Migrations', 'bin', 'obj', 'test', 'tests', '__tests__',
]);
const TEST_PROJECT = /(Unit|Functional|Integration)Tests?$/; // .NET test projects
const SKIP_FILES = /(\.(test|spec|e2e-spec|d)\.[cm]?[jt]sx?$)|(_test\.go$)|(^test_.*\.py$)|(\.min\.js$)|(\.(g|Designer)\.cs$)/;

const isUrl = (s) => /^(https?:\/\/|ssh:\/\/|git@)/.test(s);

function cloneRepo(url) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-anima-'));
  const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  if (/^https:\/\/github\.com\//.test(url)) {
    try {
      run('gh', ['repo', 'clone', url, dir, '--', '--depth', '1']);
      return dir;
    } catch { /* gh missing or not signed in: fall back to git */ }
  }
  run('git', ['clone', '--depth', '1', '--', url, dir]);
  return dir;
}

function walk(root, dir, found) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const full = path.join(dir, e.name);
    // Symlinks are skipped so a cloned repo cannot pull in files from outside itself.
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !TEST_PROJECT.test(e.name) && !e.name.startsWith('.')) walk(root, full, found);
    } else if (LANGUAGES[path.extname(e.name)] && !SKIP_FILES.test(e.name)) {
      if (fs.statSync(full).size <= MAX_FILE_BYTES) found.push(path.relative(root, full).replaceAll('\\', '/'));
    }
  }
}

export function ingest(input) {
  const cloned = isUrl(input);
  const root = cloned ? cloneRepo(input) : path.resolve(input);
  const cleanup = () => { if (cloned) fs.rmSync(root, { recursive: true, force: true }); };
  try {
    const single = fs.statSync(root).isFile();
    const base = single ? path.dirname(root) : root;
    const paths = [];
    if (single) paths.push(path.basename(root));
    else walk(root, root, paths);
    if (!paths.length) throw new Error(`No supported source files in ${input} (JS/TS, Python, Go, Java, C#).`);
    if (paths.length > MAX_FILES) {
      throw new Error(`${paths.length} source files exceeds the ${MAX_FILES} cap. Point at a subfolder or an entry file.`);
    }
    const files = paths.map((p) => ({
      path: p,
      language: LANGUAGES[path.extname(p)],
      text: fs.readFileSync(path.join(base, p), 'utf8').replaceAll('\r\n', '\n'),
    }));
    const counts = {};
    for (const f of files) counts[f.language] = (counts[f.language] ?? 0) + 1;
    const language = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const name = cloned ? input.replace(/\.git$/, '').replace(/\/+$/, '').split('/').pop() : path.basename(root);
    return { name, language, files };
  } finally {
    cleanup();
  }
}
