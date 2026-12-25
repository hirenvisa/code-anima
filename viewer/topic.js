// Topic page: tabs over flow, catalog and source views.
/* global createStage, wirePause, hitTarget, createMap */

const topic = JSON.parse(document.getElementById('topic').textContent);
const $ = (id) => document.getElementById(id);
const sourceById = new Map(topic.sources.map((s, i) => [s.id, { ...s, number: i + 1 }]));
const stages = [];
const tabs = [];
let closeDetail = () => {};

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const link = (source, label) => make('a', { href: source.url, textContent: label, target: '_blank', rel: 'noopener noreferrer', title: source.title });

const sourceRow = (id) => {
  const s = sourceById.get(id);
  return make('li', { value: s.number }, link(s, s.title), make('div', { className: 'note', textContent: new URL(s.url).hostname }));
};

function openDrawer(open) {
  $('drawer').classList.toggle('open', open);
  $('drawer').inert = !open;
}

function flowPanel(view) {
  const nodes = new Map(view.nodes.map((n) => [n.id, n]));
  const canvas = make('canvas', { role: 'img' });
  canvas.setAttribute('aria-label', `${view.title}. ${topic.meta.summary}`);
  const surface = make('div', { className: 'surface' }, canvas);
  const panel = make('main', {}, surface);
  const state = { scenario: null, selected: null, pinned: false };

  const show = (id, pin) => {
    const node = nodes.get(id);
    Object.assign(state, { selected: id, pinned: pin });
    $('d-title').textContent = node.label;
    $('d-meta').textContent = [view.lanes[node.lane], node.sublabel].filter(Boolean).join(' · ');
    $('d-detail').textContent = node.detail;
    $('d-sources').replaceChildren(...node.sources.map(sourceRow));
    openDrawer(true);
    closeDetail = () => {
      Object.assign(state, { selected: null, pinned: false });
      openDrawer(false);
      stage.redraw();
    };
    stage.redraw();
  };

  const stage = createStage({
    stage: panel, surface, canvas, nodes,
    graph: { meta: {}, nodes: view.nodes, edges: view.edges },
    lanes: view.lanes.map((name) => ({ name, roles: [] })),
    selected: () => state.selected,
    mode: () => (state.scenario === null ? 'full' : 'happy'),
    activeSets: (shown) => {
      if (state.scenario === null) return { activeNodes: new Set(nodes.keys()), activeEdges: new Set(shown.edges.keys()) };
      const { path } = view.scenarios[state.scenario];
      const pairs = new Set(path.slice(1).map((to, i) => JSON.stringify([path[i], to])));
      const activeEdges = new Set([...shown.edges.keys()].filter((i) => pairs.has(JSON.stringify([shown.edges[i].from, shown.edges[i].to]))));
      return { activeNodes: new Set(path), activeEdges };
    },
    buttonFor: (node) => hitTarget(node, {
      label: `${node.label}, ${view.lanes[node.lane]}`, tone: node.tone, onSelect: show, pinned: () => state.pinned,
    }),
  });
  stages.push(stage);

  const controls = () => {
    if (!view.scenarios.length) return [];
    const options = [['All', null], ...view.scenarios.map((s, i) => [s.name, i])];
    return [make('h2', { textContent: 'PATHS' }), ...options.map(([name, index]) => {
      const input = make('input', { type: 'radio', name: 'path', checked: state.scenario === index });
      input.addEventListener('change', () => { state.scenario = index; stage.restart(); });
      return make('label', {}, input, ` ${name}`);
    })];
  };
  return { title: view.title, panel, controls, animated: true, start: () => stage.start() };
}

function catalogPanel(view) {
  const groups = [...new Set(view.items.map((i) => i.group))].sort();
  const search = make('input', { type: 'search', placeholder: 'Search', ariaLabel: 'Search entries' });
  const filter = make('select', { ariaLabel: 'Filter by group' },
    make('option', { value: '', textContent: 'All groups' }), ...groups.map((g) => make('option', { value: g, textContent: g })));
  const count = make('p', { className: 'count', role: 'status' });
  const cards = new Map();
  const list = make('ul', { className: 'cards' });
  let selected = null;
  let map = null;

  const select = (id, scroll) => {
    selected = selected === id && !scroll ? null : id;
    for (const [key, card] of cards) {
      card.classList.toggle('on', key === selected);
      card.querySelector('button').setAttribute('aria-pressed', String(key === selected));
    }
    map?.select(selected);
    if (scroll) {
      cards.get(id).scrollIntoView({ block: 'nearest' });
      cards.get(id).querySelector('button').focus({ preventScroll: true });
    }
  };

  for (const item of view.items) {
    const name = make('button', { type: 'button', textContent: item.name });
    name.setAttribute('aria-pressed', 'false');
    name.addEventListener('click', () => select(item.id, false));
    const fields = make('dl', {}, ...item.fields.flatMap((f) => [make('dt', { textContent: f.label }), make('dd', { textContent: f.value })]));
    const refs = make('div', { className: 'refs' }, ...item.sources.map((id) => link(sourceById.get(id), `[${sourceById.get(id).number}]`)));
    const card = make('li', {}, name, make('p', { className: 'group', textContent: item.group }), fields, refs);
    cards.set(item.id, card);
    list.append(card);
  }

  const apply = () => {
    const needle = search.value.trim().toLowerCase();
    const shown = new Set(view.items.filter((i) => (!filter.value || i.group === filter.value)
      && [i.name, i.group, ...i.fields.map((f) => f.value)].join(' ').toLowerCase().includes(needle)).map((i) => i.id));
    for (const [id, card] of cards) card.hidden = !shown.has(id);
    count.textContent = `${shown.size} of ${view.items.length}`;
    map?.filter(shown);
  };
  search.addEventListener('input', apply);
  filter.addEventListener('change', apply);

  const panel = make('main', { className: 'scroll' }, make('div', {}, make('div', { className: 'toolbar' }, search, filter, count)));
  const body = panel.firstChild;
  if (view.map) {
    map = createMap(view.items, topic.land, (id) => select(id, true));
    body.append(map.element, make('p', { className: 'note', textContent: 'Pin positions are approximate, placed from the published location name. Land outline: Natural Earth.' }));
  }
  body.append(list);
  apply();
  return { title: view.title, panel, controls: () => [], animated: false, start: () => {} };
}

function sourcePanel() {
  const panel = make('main', { className: 'scroll' }, make('div', {},
    make('p', { className: 'note', textContent: `Checked against these pages on ${topic.meta.checked}. Facts may have changed since.` }),
    make('ol', { className: 'sources' }, ...topic.sources.map((s) => sourceRow(s.id)))));
  return { title: 'Sources', panel, controls: () => [], animated: false, start: () => {} };
}

function open(index) {
  closeDetail();
  tabs.forEach((tab, i) => {
    tab.panel.hidden = i !== index;
    tab.button.setAttribute('aria-pressed', String(i === index));
  });
  $('scenarios').replaceChildren(...tabs[index].controls());
  $('motion').hidden = !tabs[index].animated;
}

function build() {
  $('t-title').textContent = topic.meta.title;
  $('t-checked').textContent = `sources checked ${topic.meta.checked}`;
  $('summary').textContent = topic.meta.summary;

  const panels = [...topic.views.map((v) => (v.type === 'flow' ? flowPanel(v) : catalogPanel(v))), sourcePanel()];
  panels.forEach((tab, i) => {
    tab.button = make('button', { type: 'button', textContent: tab.title });
    tab.button.addEventListener('click', () => open(i));
    $('tabs').append(tab.button);
    $('panels').append(tab.panel);
    tabs.push(tab);
  });
  wirePause($('pause'), $('status'), stages);
  open(0);
  for (const tab of tabs) tab.start();

  $('close').addEventListener('click', () => closeDetail());
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
}

build();
