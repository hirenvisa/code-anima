// The animated canvas: sizing, hit targets, frame loop, pause and reduced motion.
// Shared by the code page and the topic page.
/* global layout, readTheme, measure, drawScene, drawPulses */

export function createStage({ stage, surface, canvas, graph, lanes, nodes, buttonFor, activeSets, selected, mode }) {
  const ctx = canvas.getContext('2d');
  const base = document.createElement('canvas'); // static layer, redrawn only on change
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const run = { paused: false, clock: 0, last: null };
  let scene;
  let scale = 1;

  const paint = (target) => {
    const dpr = devicePixelRatio || 1;
    target.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  };

  function frame() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    if (reduced.matches) return;
    paint(ctx);
    drawPulses(ctx, scene, run.clock);
  }

  function redraw() {
    if (!scene) return;
    Object.assign(scene, activeSets(scene.view), { selected: selected(), mode: mode(), still: reduced.matches });
    const layer = base.getContext('2d');
    paint(layer);
    drawScene(layer, scene);
    frame();
  }

  function tick(now) {
    if (scene && stage.clientWidth && !run.paused && !reduced.matches) {
      run.clock += Math.min(0.05, (now - (run.last ?? now)) / 1000);
      frame();
    }
    run.last = now;
    requestAnimationFrame(tick);
  }

  function reflow() {
    const width = stage.clientWidth;
    if (!width) return; // hidden tab
    const view = layout(graph, width, lanes);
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

  return {
    redraw,
    restart() { run.clock = 0; redraw(); },
    setPaused(paused) { run.paused = paused; },
    start() {
      for (const node of graph.nodes) {
        const button = buttonFor(node);
        button.type = 'button';
        button.dataset.id = node.id;
        surface.append(button);
      }
      new ResizeObserver(reflow).observe(stage);
      reflow();
      requestAnimationFrame(tick);
    },
  };
}

/** Header pause button and status light, driving any number of stages. */
export function wirePause(button, status, stages) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = false;
  const show = () => {
    button.hidden = reduced.matches;
    button.textContent = paused ? '▶ play' : '⏸ pause';
    status.textContent = reduced.matches ? '○ still' : paused ? '○ paused' : '● live';
  };
  button.addEventListener('click', () => {
    paused = !paused;
    for (const s of stages) s.setPaused(paused);
    show();
  });
  reduced.addEventListener('change', () => {
    show();
    for (const s of stages) s.redraw();
  });
  show();
}

/** Node buttons: click pins the drawer, resting the pointer previews it. */
export function hitTarget(node, { label, tone, onSelect, pinned }) {
  const button = document.createElement('button');
  let timer;
  button.className = tone;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', () => onSelect(node.id, true));
  button.addEventListener('pointerenter', () => { timer = setTimeout(() => { if (!pinned()) onSelect(node.id, false); }, 150); });
  button.addEventListener('pointerleave', () => clearTimeout(timer));
  return button;
}
