// Inline the viewer, the drawing modules and the data into one offline HTML file.
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const SHARED_MODULES = ['./layout.mjs', './render.mjs', './animate.mjs', '../viewer/stage.js'];
const BROWSER_MODULES = [...SHARED_MODULES, '../viewer/viewer.js'];
const TOPIC_MODULES = [...SHARED_MODULES, '../viewer/map.js', '../viewer/topic.js'];

// The modules only use single-line imports and `export` prefixes, so this is enough.
const inline = (source) => source.replace(/^import .*$/gm, '').replace(/^export (?=(const|function)\b)/gm, '');

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Escaping "<" keeps embedded text from closing the script element.
const embed = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const script = (modules) => `(() => {\n'use strict';\n${modules.map((m) => inline(read(m))).join('\n')}\n})();`;
const fill = (template, parts) => read(template).replace(/\{\{(\w+)\}\}/g, (_, key) => parts[key]);

export function bundle(graph, { light = false } = {}) {
  return fill('../viewer/index.html', {
    THEME: light ? 'light' : 'dark',
    TITLE: escapeHtml(`${graph.meta.title} · ${graph.meta.project}`),
    STYLE: read('../viewer/style.css'),
    GRAPH: embed(graph),
    SCRIPT: script(BROWSER_MODULES),
  });
}

export function bundleTopic(topic, { light = false } = {}) {
  const needsMap = topic.views.some((v) => v.map);
  return fill('../viewer/topic.html', {
    THEME: light ? 'light' : 'dark',
    TITLE: escapeHtml(topic.meta.title),
    STYLE: `${read('../viewer/style.css')}\n${read('../viewer/topic.css')}`,
    DATA: embed({ ...topic, land: needsMap ? JSON.parse(read('../assets/land.json')).path : null }),
    SCRIPT: script(TOPIC_MODULES),
  });
}
