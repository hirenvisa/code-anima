// Page wiring: path selector, hit targets, drawer, pause, resize and the frame loop.
/* global layout, readTheme, measure, drawScene, drawPulses, ROLE_COLOR */

const graph = JSON.parse(document.getElementById('graph').textContent);
const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const surface = $('surface');
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const state = { mode: 'happy', selected: null, pinned: false, paused: false, clock: 0, last: null };
let scene;
let scale = 1;
const base = document.createElement('canvas'); // static layer, redrawn only on change

function activeSets(view) {
  const path = state.mode === 'full' ? null : graph.meta[`${state.mode}_path`];
  if (!path) return { activeNodes: new Set(nodes.keys()), activeEdges: new Set(view.edges.keys()) };
  const pairs = new Set(path.slice(1).map((to, i) => JSON.stringify([path[i], to])));
  const activeEdges = new Set([...view.edges.keys()].filter((i) => pairs.has(JSON.stringify([view.edges[i].from, view.edges[i].to]))));
  return { activeNodes: new Set(path), activeEdges };
}

function paint(target) {
  const dpr = devicePixelRatio || 1;
  target.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
}

function redraw() {
  Object.assign(scene, activeSets(scene.view), { selected: state.selected, mode: state.mode, still: reduced.matches });
  const layer = base.getContext('2d');
  paint(layer);
  drawScene(layer, scene);
  frame();
}

function frame() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(base, 0, 0);
  if (reduced.matches) return;
  paint(ctx);
  drawPulses(ctx, scene, state.clock);
}

function tick(now) {
  if (!state.paused && !reduced.matches) {
    state.clock += Math.min(0.05, (now - (state.last ?? now)) / 1000);
    frame();
  }
  state.last = now;
  requestAnimationFrame(tick);
}

function reflow() {
  const width = stage.clientWidth;
  const view = layout(graph, width);
  scale = view.narrow ? Math.min(1, width / view.width) : Math.max(0.7, Math.min(1.15, width / view.width, stage.clientHeight / view.height));
  const dpr = devicePixelRatio || 1;
  const w = view.width * scale;
  const h = view.height * scale;
  surface.style.width = `${w}px`;
  surface.style.height = `${h}px`;
  for (const c of [canvas, base]) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  scene = { theme: readTheme(document.documentElement), view, nodes, paths: view.edges.map((e) => measure(e.segments)) };
  for (const button of surface.querySelectorAll('button')) {
    const box = view.boxes.get(button.dataset.id);
    Object.assign(button.style, {
      left: `${box.x * scale}px`, top: `${box.y * scale}px`, width: `${box.w * scale}px`, height: `${box.h * scale}px`,
    });
  }
  redraw();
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
  redraw();
}

function hide() {
  state.selected = null;
  state.pinned = false;
  $('drawer').classList.remove('open');
  $('drawer').inert = true;
  redraw();
}

function setMode(mode) {
  state.mode = mode;
  state.clock = 0;
  redraw();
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

  let timer;
  for (const node of [...graph.nodes]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = node.id;
    button.className = ROLE_COLOR[node.role];
    button.setAttribute('aria-label', `${node.label}, ${node.role.replaceAll('_', ' ')}, ${node.file} line ${node.line}`);
    button.addEventListener('click', () => show(node.id, true));
    button.addEventListener('pointerenter', () => { timer = setTimeout(() => { if (!state.pinned) show(node.id, false); }, 150); });
    button.addEventListener('pointerleave', () => clearTimeout(timer));
    surface.append(button);
  }

  $('close').addEventListener('click', hide);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });

  $('pause').addEventListener('click', () => {
    state.paused = !state.paused;
    $('pause').textContent = state.paused ? '▶ play' : '⏸ pause';
    $('status').textContent = state.paused ? '○ paused' : '● live';
  });
  const motion = () => {
    $('pause').hidden = reduced.matches;
    $('status').textContent = reduced.matches ? '○ still' : state.paused ? '○ paused' : '● live';
    if (scene) redraw();
  };
  reduced.addEventListener('change', motion);
  motion();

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

  new ResizeObserver(reflow).observe(stage);
  reflow();
  requestAnimationFrame(tick);
}

build();
