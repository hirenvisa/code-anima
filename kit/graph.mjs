// Graph model: schema for the semantic pass, validation, and snippets taken from real source.
import { redact } from './analyze.mjs';

export const ROLES = [
  'http_entry', 'scheduler', 'queue_sub', 'auth', 'service', 'db_read', 'db_write',
  'cache_read', 'cache_write', 'queue_pub', 'storage', 'external_api', 'error',
];
export const PAYLOADS = ['auth', 'data', 'db', 'queue', 'error'];
const SNIPPET_LINES = 12;

const str = { type: 'string' };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items) => ({ type: 'array', items });

export const GRAPH_SCHEMA = object({
  meta: object({
    title: str, summary: str, entry: str,
    happy_path: list(str), error_path: list(str),
  }),
  nodes: list(object({
    id: str, role: { type: 'string', enum: ROLES }, tech: str, label: str, sublabel: str,
    file: str, line: { type: 'integer' }, data_in: str, data_out: str,
  })),
  edges: list(object({
    from: str, to: str, label: str, async: { type: 'boolean' },
    payload: { type: 'string', enum: PAYLOADS }, order: { type: 'integer' },
  })),
});

/** Check references and replace every snippet with lines read from the source itself. */
export function finalizeGraph(graph, project, framework) {
  const problems = [];
  if (!graph?.meta || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges) || !graph.nodes.length) {
    throw new Error('Invalid graph: expected { meta, nodes: [..], edges: [..] } with at least one node.');
  }
  const files = new Map(project.files.map((f) => [f.path, f.text.split('\n')]));
  const ids = new Set();
  const nodes = graph.nodes.map((n) => {
    if (ids.has(n.id)) problems.push(`duplicate node id ${n.id}`);
    ids.add(n.id);
    if (!ROLES.includes(n.role)) problems.push(`node ${n.id}: unknown role ${n.role}`);
    const lines = files.get(n.file);
    if (!lines) problems.push(`node ${n.id}: file not in the project: ${n.file}`);
    else if (!(n.line >= 1 && n.line <= lines.length)) problems.push(`node ${n.id}: line ${n.line} is outside ${n.file}`);
    const snippet = lines ? redact(lines.slice(n.line - 1, n.line - 1 + SNIPPET_LINES).join('\n').trimEnd()) : '';
    return { ...n, snippet };
  });
  const swimlanes = graph.meta.swimlanes;
  if (swimlanes) {
    for (const n of graph.nodes) {
      if (!(Number.isInteger(n.lane) && n.lane >= 0 && n.lane < swimlanes.length)) {
        problems.push(`node ${n.id}: lane must be an index into meta.swimlanes`);
      }
    }
  }
  for (const e of graph.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) problems.push(`edge ${e.from} -> ${e.to}: unknown node`);
  }
  for (const key of ['happy_path', 'error_path']) {
    for (const id of graph.meta[key] ?? []) if (!ids.has(id)) problems.push(`${key}: unknown node ${id}`);
  }
  if (!ids.has(graph.meta.entry)) problems.push(`meta.entry: unknown node ${graph.meta.entry}`);
  if (problems.length) throw new Error(`Invalid graph:\n  - ${problems.join('\n  - ')}`);

  const edges = graph.edges
    .map((e, i) => ({ async: false, label: '', payload: e.async ? 'queue' : 'data', order: i + 1, ...e }))
    .sort((a, b) => a.order - b.order);
  const meta = {
    happy_path: [], error_path: [], summary: '', ...graph.meta,
    title: graph.meta.title || project.name,
    project: project.name,
    language: project.language,
    framework: framework ?? '',
  };
  return { meta, nodes, edges };
}
