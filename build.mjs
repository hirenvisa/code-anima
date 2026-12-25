#!/usr/bin/env node
// code-anima: turn a codebase into an animated runtime signal-flow page.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { ingest } from './kit/ingest.mjs';
import { analyze } from './kit/analyze.mjs';
import { finalizeGraph } from './kit/graph.mjs';
import { bundle, bundleTopic } from './kit/bundle.mjs';
import { finalizeTopic } from './kit/topic.mjs';

const USAGE = `Usage: node build.mjs <path|git-url> [options]
       node build.mjs --topic <topic.json> [--out <file>] [--light]
  --out <file>     output HTML (default: graph.html)
  --light          light theme
  --entry <text>   which flow to trace, e.g. "POST /orders"
  --analyze        print the static analysis as JSON and stop (no model call)
  --graph <file>   render this graph model instead of calling the Claude API
  --json           print the graph model as JSON and stop`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'graph.html' }, light: { type: 'boolean' }, entry: { type: 'string' },
      analyze: { type: 'boolean' }, graph: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' },
      topic: { type: 'string' },
    },
  });
  if (values.help || positionals.length !== (values.topic ? 0 : 1)) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }

  if (values.topic) {
    const topic = finalizeTopic(JSON.parse(fs.readFileSync(values.topic, 'utf8')));
    fs.writeFileSync(values.out, bundleTopic(topic, { light: values.light }));
    return console.error(`Wrote ${values.out}: ${topic.views.length} views, ${topic.sources.length} sources, checked ${topic.meta.checked}`);
  }

  const project = ingest(positionals[0]);
  const report = await analyze(project);
  console.error(`${project.files.length} files (${project.language}), ${report.sites.length} infrastructure call sites, ${report.entry_candidates.length} entry candidates`);
  if (report.truncated) console.error('Analysis was truncated to fit. Point at a subfolder for a complete trace.');
  if (values.analyze) return console.log(JSON.stringify(report, null, 1));

  let model;
  if (values.graph) {
    model = JSON.parse(fs.readFileSync(values.graph, 'utf8'));
  } else {
    const { extractGraph, MODEL } = await import('./kit/extract.mjs');
    console.error(`Sending source excerpts to the Claude API (${MODEL})...`);
    model = await extractGraph(report, { entry: values.entry });
  }
  const graph = finalizeGraph(model, project, report.framework);
  if (values.json) return console.log(JSON.stringify(graph, null, 2));

  fs.writeFileSync(values.out, bundle(graph, { light: values.light }));
  console.error(`Wrote ${values.out}: ${graph.nodes.length} nodes, ${graph.edges.length} edges`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
