// Inline the viewer, the drawing modules and the graph into one offline HTML file.
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const BROWSER_MODULES = ['./layout.mjs', './render.mjs', './animate.mjs', '../viewer/viewer.js'];

// The modules only use single-line imports and `export` prefixes, so this is enough.
const inline = (source) => source.replace(/^import .*$/gm, '').replace(/^export (?=(const|function)\b)/gm, '');

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function bundle(graph, { light = false } = {}) {
  const parts = {
    THEME: light ? 'light' : 'dark',
    TITLE: escapeHtml(`${graph.meta.title} · ${graph.meta.project}`),
    STYLE: read('../viewer/style.css'),
    // Escaping "<" keeps source snippets from closing the script element.
    GRAPH: JSON.stringify(graph).replaceAll('<', '\\u003c'),
    SCRIPT: `(() => {\n'use strict';\n${BROWSER_MODULES.map((m) => inline(read(m))).join('\n')}\n})();`,
  };
  return read('../viewer/index.html').replace(/\{\{(\w+)\}\}/g, (_, key) => parts[key]);
}
