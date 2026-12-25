// Topic model: a researched explanation of a technology. Every claim-bearing element cites a source.
import { PAYLOADS } from './graph.mjs';

export const TONES = ['blue', 'amber', 'slate', 'green', 'teal', 'purple', 'pink', 'red'];

const text = (v) => typeof v === 'string' && v.trim() !== '';
const list = (v) => (Array.isArray(v) ? v : []);
const isHttps = (url) => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };

function uniqueIds(items, what, problems) {
  const ids = new Set();
  for (const item of items) {
    if (!text(item?.id)) problems.push(`${what}: every entry needs an id`);
    else if (ids.has(item.id)) problems.push(`${what}: duplicate id ${item.id}`);
    ids.add(item?.id);
  }
  return ids;
}

/** Validate a topic model and fill defaults. Citations are checked for presence, not for truth. */
export function finalizeTopic(topic) {
  const problems = [];
  const { meta, sources, views } = topic ?? {};
  if (!meta || !Array.isArray(sources) || !Array.isArray(views) || !views.length || !sources.length) {
    throw new Error('Invalid topic: expected { meta, sources: [..], views: [..] } with at least one source and view.');
  }
  for (const key of ['title', 'summary']) if (!text(meta[key])) problems.push(`meta.${key} is required`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.checked ?? '')) problems.push('meta.checked must be a YYYY-MM-DD date');

  const sourceIds = uniqueIds(sources, 'sources', problems);
  for (const s of sources) {
    if (!text(s.title)) problems.push(`source ${s.id}: title is required`);
    if (!isHttps(s.url)) problems.push(`source ${s.id}: url must be https`);
  }
  const cited = (entry, what) => {
    if (!list(entry.sources).length) problems.push(`${what}: cites no source`);
    for (const id of list(entry.sources)) if (!sourceIds.has(id)) problems.push(`${what}: unknown source ${id}`);
  };

  const out = views.map((view, v) => {
    const at = `view ${v + 1}`;
    if (!text(view.title)) problems.push(`${at}: title is required`);
    if (view.type === 'flow') {
      const lanes = list(view.lanes);
      if (!lanes.length || !lanes.every(text)) problems.push(`${at}: lanes must be a list of names`);
      if (!list(view.nodes).length) problems.push(`${at}: needs at least one node`);
      const ids = uniqueIds(list(view.nodes), `${at} nodes`, problems);
      for (const n of list(view.nodes)) {
        if (!text(n.label)) problems.push(`node ${n.id}: label is required`);
        if (!Number.isInteger(n.lane) || n.lane < 0 || n.lane >= lanes.length) problems.push(`node ${n.id}: lane ${n.lane} is out of range`);
        if (n.tone !== undefined && !TONES.includes(n.tone)) problems.push(`node ${n.id}: unknown tone ${n.tone}`);
        cited(n, `node ${n.id}`);
      }
      const edges = list(view.edges).map((e, i) => ({ async: false, label: '', payload: 'data', order: i + 1, ...e }));
      for (const e of edges) {
        if (!ids.has(e.from) || !ids.has(e.to)) problems.push(`edge ${e.from} -> ${e.to}: unknown node`);
        if (!PAYLOADS.includes(e.payload)) problems.push(`edge ${e.from} -> ${e.to}: unknown payload ${e.payload}`);
      }
      for (const s of list(view.scenarios)) {
        const path = list(s.path);
        if (!text(s.name) || !path.length) problems.push(`${at}: a scenario needs a name and a path`);
        for (const id of path) if (!ids.has(id)) problems.push(`scenario ${s.name}: unknown node ${id}`);
        path.slice(1).forEach((to, i) => {
          if (!edges.some((e) => e.from === path[i] && e.to === to)) problems.push(`scenario ${s.name}: no edge ${path[i]} -> ${to}`);
        });
      }
      return {
        type: 'flow', title: view.title, lanes, scenarios: list(view.scenarios),
        nodes: list(view.nodes).map((n) => ({ tone: 'slate', sublabel: '', tech: '', detail: '', ...n })),
        edges: edges.sort((a, b) => a.order - b.order),
      };
    }
    if (view.type === 'catalog') {
      if (!list(view.items).length) problems.push(`${at}: needs at least one item`);
      uniqueIds(list(view.items), `${at} items`, problems);
      for (const item of list(view.items)) {
        if (!text(item.name) || !text(item.group)) problems.push(`item ${item.id}: name and group are required`);
        if (!list(item.fields).every((f) => text(f?.label) && text(f?.value))) problems.push(`item ${item.id}: fields need a label and a value`);
        const hasLat = item.lat !== undefined;
        if (hasLat !== (item.lon !== undefined)) problems.push(`item ${item.id}: lat and lon go together`);
        else if (hasLat && !(Math.abs(item.lat) <= 90 && Math.abs(item.lon) <= 180)) problems.push(`item ${item.id}: lat/lon out of range`);
        cited(item, `item ${item.id}`);
      }
      return { type: 'catalog', title: view.title, map: view.map === true, items: list(view.items).map((i) => ({ fields: [], ...i })) };
    }
    problems.push(`${at}: type must be flow or catalog`);
    return view;
  });

  if (problems.length) throw new Error(`Invalid topic:\n  - ${problems.join('\n  - ')}`);
  return { meta: { title: meta.title, summary: meta.summary, checked: meta.checked }, sources, views: out };
}
