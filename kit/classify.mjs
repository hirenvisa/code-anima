// Deterministic role tagging over the symbol map. No model tokens are spent here.
import { PATTERNS } from './patterns.mjs';

export function roleOfCall(call) {
  return PATTERNS.find((p) => p.call?.test(call.callee) && (!p.arg || p.arg.test(call.arg)))?.role ?? null;
}

export function roleOfDecorators(decorators) {
  return PATTERNS.find((p) => p.decorator && decorators.some((d) => p.decorator.test(d)))?.role ?? null;
}

const ENTRY_ROLES = new Set(['http_entry', 'queue_sub', 'scheduler']);

export function classify(analyses) {
  const sites = [];
  const entries = [];
  const symbols = [];
  for (const file of analyses) {
    for (const fn of file.functions) {
      const calls = fn.calls.map((c) => ({ ...c, role: roleOfCall(c) }));
      const role = roleOfDecorators(fn.decorators) ?? 'service';
      const symbol = { file: file.path, name: fn.name, line: fn.line, endLine: fn.endLine, role, decorators: fn.decorators, calls };
      symbols.push(symbol);
      if (ENTRY_ROLES.has(role)) entries.push({ file: file.path, line: fn.line, name: fn.name, role });
      for (const c of calls) {
        if (!c.role) continue;
        sites.push({ file: file.path, line: c.line, in: fn.name, callee: c.callee, role: c.role });
        if (ENTRY_ROLES.has(c.role)) entries.push({ file: file.path, line: c.line, name: `${c.callee} ${c.arg}`.trim(), role: c.role });
      }
    }
  }
  return { symbols, sites, entries };
}

const FRAMEWORKS = [
  ['NestJS', /@nestjs\//], ['Express', /['"]express['"]/], ['Fastify', /['"]fastify['"]/], ['Next.js', /['"]next[/'"]/],
  ['Django', /\bdjango\b/], ['FastAPI', /\bfastapi\b/], ['Flask', /\bflask\b/],
  ['ASP.NET Core', /Microsoft\.AspNetCore/], ['Spring', /org\.springframework/], ['gRPC', /grpc/i], ['Gin', /gin-gonic/],
];

export function detectFramework(analyses) {
  const imports = analyses.flatMap((f) => f.imports).join('\n');
  return FRAMEWORKS.find(([, re]) => re.test(imports))?.[0] ?? null;
}
