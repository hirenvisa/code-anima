import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ingest } from '../kit/ingest.mjs';
import { analyze, redact } from '../kit/analyze.mjs';
import { roleOfCall } from '../kit/classify.mjs';
import { finalizeGraph } from '../kit/graph.mjs';
import { bundle } from '../kit/bundle.mjs';
import { layout } from '../kit/layout.mjs';
import { extractGraph } from '../kit/extract.mjs';

const dir = (name) => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const load = (name) => ({ project: ingest(dir(name)), model: JSON.parse(fs.readFileSync(`${dir(name)}/graph.json`, 'utf8')) });

test('generic verbs need a telling receiver', () => {
  assert.equal(roleOfCall({ callee: 'map.get', arg: '' }), null);
  assert.equal(roleOfCall({ callee: 'this.userRepository.findOne', arg: '' }), 'db_read');
  assert.equal(roleOfCall({ callee: 'redis.get', arg: '' }), 'cache_read');
});

test('entry points are found in each example', async () => {
  for (const name of ['express-postgres', 'nestjs-kafka', 'django-celery', 'go-grpc']) {
    const report = await analyze(ingest(dir(name)));
    assert.ok(report.entry_candidates.some((e) => e.role === 'http_entry'), name);
  }
});

test('every example builds, lays out without overlap and has connected paths', () => {
  for (const name of ['express-postgres', 'nestjs-kafka', 'django-celery', 'go-grpc']) {
    const { project, model } = load(name);
    const graph = finalizeGraph(model, project);
    for (const path of [graph.meta.happy_path, graph.meta.error_path]) {
      path.slice(1).forEach((to, i) => assert.ok(graph.edges.some((e) => e.from === path[i] && e.to === to), `${name}: ${path[i]} -> ${to}`));
    }
    for (const width of [390, 1280]) {
      const boxes = [...layout(graph, width).boxes.values()];
      assert.equal(boxes.length, graph.nodes.length);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(
        a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${name}@${width}: ${a.id}/${b.id}`)));
    }
    const html = bundle(graph);
    assert.doesNotMatch(html, /<script[^>]+src=|<link /);
    new Function(html.match(/<script>\n([\s\S]*)\n<\/script>/)[1]); // parses
  }
});

test('bad references are rejected and source cannot break out of the page', () => {
  const { project, model } = load('go-grpc');
  assert.throws(() => finalizeGraph({ ...model, edges: [{ from: 'entry', to: 'nope' }] }, project), /unknown node/);
  assert.throws(() => finalizeGraph({ ...model, nodes: [{ ...model.nodes[0], file: '../secret' }] }, project), /not in the project/);
  const hostile = finalizeGraph(model, project);
  hostile.nodes[0].snippet = '</script><img src=x onerror=alert(1)>';
  assert.ok(!bundle(hostile).includes('<img src=x'));
});

test('obvious secrets are redacted', () => {
  assert.equal(redact('const apiKey = "abcdef123456";'), 'const apiKey = "[redacted]";');
  assert.equal(redact('postgres://bob:hunter2@db/x'), 'postgres://[redacted]@db/x');
});

// The API itself is not called: a stand-in client checks the request and stop handling.
test('semantic pass parses structured output and rejects an early stop', async () => {
  let sent;
  const client = (stop_reason) => ({ beta: { messages: { stream: (body) => {
    sent = body;
    return { finalMessage: async () => ({ stop_reason, content: [{ type: 'text', text: '{"ok":true}' }] }) };
  } } } });
  assert.deepEqual(await extractGraph({}, { client: client('end_turn') }), { ok: true });
  assert.equal(sent.output_config.format.type, 'json_schema');
  await assert.rejects(extractGraph({}, { client: client('refusal') }), /refusal/);
});

test('C#: attributes, bus handlers and EF calls are recognised', async () => {
  const text = `
using Microsoft.AspNetCore.Mvc;
public class OrdersController {
  [Authorize]
  [HttpPost("checkout")]
  public async Task Checkout() { await _eventBus.Publish(evt); await _context.SaveChangesAsync(); }
}
public class Placed : IIntegrationEventHandler<OrderPlaced> {
  public async Task Handle(OrderPlaced e) { await _orderRepository.GetAsync(1); }
}`;
  const report = await analyze({ name: 'x', language: 'csharp', files: [{ path: 'A.cs', language: 'csharp', text }] });
  assert.deepEqual(report.entry_candidates.map((e) => e.role), ['http_entry', 'queue_sub']);
  assert.deepEqual(report.sites.map((s) => s.role), ['queue_pub', 'db_write', 'db_read']);
});

test('swimlanes put each service on its own row, and a bad lane is rejected', () => {
  const node = (id, lane, role = 'service') => ({ id, lane, role, label: id, file: 'a.js', line: 1 });
  const project = { name: 'x', language: 'javascript', files: [{ path: 'a.js', text: 'a' }] };
  const graph = {
    meta: { entry: 'a', swimlanes: ['ONE', 'TWO'] },
    nodes: [node('a', 0, 'http_entry'), node('b', 0, 'queue_pub'), node('c', 1, 'queue_sub')],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  };
  const { boxes, headers } = layout(finalizeGraph(graph, project), 1280);
  assert.equal(boxes.get('a').y, boxes.get('b').y);
  assert.ok(boxes.get('c').y > boxes.get('b').y);
  assert.deepEqual(headers.map((h) => h.text), ['ONE', 'TWO']);
  assert.throws(() => finalizeGraph({ ...graph, nodes: [node('a', 2)], edges: [] }, project), /lane must be an index/);
});
