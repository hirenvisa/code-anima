import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { finalizeTopic } from '../kit/topic.mjs';
import { bundleTopic } from '../kit/bundle.mjs';
import { layout } from '../kit/layout.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (name) => JSON.parse(fs.readFileSync(`${root}/examples/topics/${name}/topic.json`, 'utf8'));
const scriptOf = (html) => html.match(/<script>\n([\s\S]*)\n<\/script>/)[1];

test('both topic examples validate, build offline and lay out without overlap', () => {
  for (const name of ['kafka', 'azure-regions']) {
    const topic = finalizeTopic(load(name));
    const html = bundleTopic(topic);
    assert.doesNotMatch(html, /<script[^>]+src=|<link |\{\{\w+\}\}/);
    new Function(scriptOf(html)); // parses
    for (const view of topic.views.filter((v) => v.type === 'flow')) {
      const lanes = view.lanes.map((n) => ({ name: n, roles: [] }));
      for (const width of [390, 1280]) {
        const boxes = [...layout({ meta: {}, nodes: view.nodes, edges: view.edges }, width, lanes).boxes.values()];
        assert.equal(boxes.length, view.nodes.length);
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(
          a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${name}@${width}: ${a.id}/${b.id}`)));
      }
    }
  }
});

test('the map outline is embedded only when a view needs it', () => {
  const landOf = (name) => JSON.parse(bundleTopic(finalizeTopic(load(name))).match(/id="topic">(.*)<\/script>/)[1]).land;
  assert.equal(landOf('kafka'), null);
  assert.ok(landOf('azure-regions').startsWith('M'));
});

test('uncited, unsafe or dangling input is rejected', () => {
  const broken = (change, message) => {
    const topic = load('kafka');
    change(topic);
    assert.throws(() => finalizeTopic(topic), message);
  };
  broken((t) => { t.views[0].nodes[0].sources = []; }, /cites no source/);
  broken((t) => { t.views[2].items[0].sources = ['nope']; }, /unknown source/);
  broken((t) => { t.sources[0].url = 'javascript:alert(1)'; }, /must be https/);
  broken((t) => { t.views[0].edges[0].to = 'nope'; }, /unknown node/);
  broken((t) => { t.views[0].nodes[0].lane = 9; }, /out of range/);
  broken((t) => { t.views[0].scenarios[0].path = ['prodA', 'c2']; }, /no edge/);
  broken((t) => { t.views[2].items[0].lat = 10; }, /go together/);
  broken((t) => { delete t.meta.checked; }, /checked/);
});

test('topic text cannot break out of the page', () => {
  const topic = load('kafka');
  topic.meta.title = '</title><img src=x>';
  topic.views[0].nodes[0].detail = '</script><img src=x onerror=alert(1)>';
  assert.ok(!bundleTopic(finalizeTopic(topic)).includes('<img src=x'));
});

test('the CLI builds a topic, and still needs exactly one input otherwise', () => {
  const out = `${fs.mkdtempSync(`${process.env.TEMP ?? '/tmp'}/anima-`)}/t.html`;
  execFileSync(process.execPath, [`${root}/build.mjs`, '--topic', `${root}/examples/topics/kafka/topic.json`, '--out', out], { stdio: 'ignore' });
  assert.ok(fs.statSync(out).size > 1000);
  assert.throws(() => execFileSync(process.execPath, [`${root}/build.mjs`], { stdio: 'ignore' }));
});
