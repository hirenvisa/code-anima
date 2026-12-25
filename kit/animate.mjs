// Signal pulses travelling along the active edges.
import { pointAt } from './render.mjs';
import { PAYLOAD_COLOR } from './render.mjs';

const SPEED = { happy: 150, error: 90, full: 150 };
const GAP = 0.9; // seconds of quiet before an edge fires again
const STEP = 0.35; // stagger between consecutive hops

export function drawPulses(ctx, scene, seconds) {
  const { theme, view, paths, activeEdges, mode } = scene;
  let hop = 0;
  view.edges.forEach((edge, i) => {
    if (!activeEdges.has(i)) return;
    const path = paths[i];
    const travel = path.length / (SPEED[mode] ?? SPEED.full);
    const period = travel + GAP;
    const t = (seconds - hop++ * STEP) % period;
    if (t < 0 || t > travel || !path.length) return;
    const progress = t / travel;
    const color = theme[PAYLOAD_COLOR[edge.payload]];
    ctx.globalAlpha = Math.min(1, progress / 0.1, (1 - progress) / 0.1);
    ctx.shadowBlur = 8;
    ctx.shadowColor = color;
    ctx.fillStyle = color;
    const p = pointAt(path, progress * path.length);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}
