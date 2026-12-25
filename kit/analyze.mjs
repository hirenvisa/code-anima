// ingest -> structure -> classify, packaged as the compact report the semantic pass reads.
import { analyzeFile } from './sitter.mjs';
import { classify, detectFramework } from './classify.mjs';

const CONTEXT = 6;
const MAX_REPORT_CHARS = 180_000;
const SECRET = /((?:secret|password|passwd|token|api[_-]?key|access[_-]?key)\w*["']?\s*[:=]\s*)(["'`])[^"'`\n]{6,}\2/gi;
const KEY_SHAPES = /\b(sk-[\w-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,})\b|:\/\/[^\s/:@"']+:[^\s/@"']+@/g;

export const redact = (text) => text
  .replace(SECRET, '$1$2[redacted]$2')
  .replace(KEY_SHAPES, (m) => (m.startsWith('://') ? '://[redacted]@' : '[redacted]'));

export async function analyze(project) {
  const analyses = [];
  for (const file of project.files) analyses.push(await analyzeFile(file));
  const { symbols, sites, entries } = classify(analyses);

  // Merge the context windows around every infrastructure call and entry point.
  const excerpts = [];
  for (const file of project.files) {
    const lines = file.text.split('\n');
    const marks = [...sites, ...entries].filter((s) => s.file === file.path).map((s) => s.line).sort((a, b) => a - b);
    const windows = [];
    for (const line of marks) {
      const from = Math.max(1, line - CONTEXT);
      const to = Math.min(lines.length, line + CONTEXT);
      const last = windows.at(-1);
      if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
      else windows.push({ from, to });
    }
    for (const w of windows) {
      const code = lines.slice(w.from - 1, w.to).map((l, i) => `${w.from + i}| ${l}`).join('\n');
      excerpts.push({ file: file.path, code: redact(code) });
    }
  }

  const report = {
    name: project.name,
    language: project.language,
    framework: detectFramework(analyses),
    files: project.files.map((f) => f.path),
    entry_candidates: entries,
    sites,
    symbols: symbols.map((s) => ({
      at: `${s.file}:${s.line}`,
      name: s.name,
      role: s.role === 'service' ? undefined : s.role,
      decorators: s.decorators.length ? s.decorators : undefined,
      calls: s.calls.map((c) => c.callee),
    })),
    excerpts,
  };
  while (JSON.stringify(report).length > MAX_REPORT_CHARS && (report.excerpts.length || report.symbols.length)) {
    report.truncated = true;
    const list = report.excerpts.length ? report.excerpts : report.symbols;
    list.splice(Math.floor(list.length * 0.8));
  }
  return report;
}
