// Page wiring: path selector, hit targets, drawer, pause, resize and the frame loop.
/* global createStage, wirePause, hitTarget, ROLE_COLOR */

const graph = JSON.parse(document.getElementById('graph').textContent);
const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
const $ = (id) => document.getElementById(id);
const canvas = $('canvas');

const state = { mode: 'happy', selected: null, pinned: false };
let view;

function activeSets(view) {
  const path = state.mode === 'full' ? null : graph.meta[`${state.mode}_path`];
  if (!path) return { activeNodes: new Set(nodes.keys()), activeEdges: new Set(view.edges.keys()) };
  const pairs = new Set(path.slice(1).map((to, i) => JSON.stringify([path[i], to])));
  const activeEdges = new Set([...view.edges.keys()].filter((i) => pairs.has(JSON.stringify([view.edges[i].from, view.edges[i].to]))));
  return { activeNodes: new Set(path), activeEdges };
}

function show(id, pin) {
  const node = nodes.get(id);
  state.selected = id;
  state.pinned = pin;
  $('d-title').textContent = node.label;
  $('d-meta').textContent = [node.sublabel, node.tech, node.role.replaceAll('_', ' ')].filter(Boolean).join(' · ');
  $('d-data').textContent = [node.data_in && `in  ${node.data_in}`, node.data_out && `out ${node.data_out}`].filter(Boolean).join('\n');
  $('d-code').textContent = node.snippet;
  $('d-where').textContent = `${node.file}:${node.line}`;
  $('drawer').classList.add('open');
  $('drawer').inert = false;
  view.redraw();
}

function hide() {
  state.selected = null;
  state.pinned = false;
  $('drawer').classList.remove('open');
  $('drawer').inert = true;
  view.redraw();
}

function setMode(mode) {
  state.mode = mode;
  view.restart();
}

function build() {
  const { meta } = graph;
  $('t-entry').textContent = meta.title;
  $('t-where').textContent = [meta.project, meta.framework || meta.language].filter(Boolean).join(' · ');
  $('summary').textContent = meta.summary;
  canvas.setAttribute('aria-label', `Signal flow diagram. ${meta.summary}`);

  for (const input of document.querySelectorAll('input[name=path]')) {
    if (input.value !== 'full' && !meta[`${input.value}_path`].length) input.disabled = true;
    input.addEventListener('change', () => setMode(input.value));
  }
  if (!meta.happy_path.length) {
    state.mode = 'full';
    document.querySelector('input[value=full]').checked = true;
  }

  view = createStage({
    stage: $('stage'), surface: $('surface'), canvas, graph, nodes, activeSets,
    selected: () => state.selected,
    mode: () => state.mode,
    buttonFor: (node) => hitTarget(node, {
      label: `${node.label}, ${node.role.replaceAll('_', ' ')}, ${node.file} line ${node.line}`,
      tone: ROLE_COLOR[node.role], onSelect: show, pinned: () => state.pinned,
    }),
  });

  $('close').addEventListener('click', hide);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });

  wirePause($('pause'), $('status'), [view]);

  $('embed').addEventListener('click', async () => {
    const file = decodeURIComponent(location.pathname.split('/').pop() || 'graph.html').replaceAll('"', '%22');
    const code = `<iframe src="${file}" title="Signal flow" width="100%" height="600" style="border:0"></iframe>`;
    try {
      await navigator.clipboard.writeText(code);
      $('embed').textContent = 'copied';
    } catch {
      prompt('Copy the embed code', code);
    }
    setTimeout(() => { $('embed').textContent = 'copy embed'; }, 1500);
  });

  // Drag the drawer's left edge to resize it.
  $('grip').addEventListener('pointerdown', (start) => {
    const grip = start.currentTarget;
    grip.setPointerCapture(start.pointerId);
    const move = (e) => {
      const width = Math.max(240, Math.min(innerWidth * 0.8, innerWidth - e.clientX));
      document.documentElement.style.setProperty('--drawer', `${width}px`);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', () => grip.removeEventListener('pointermove', move), { once: true });
  });

  view.start();
}

build();
