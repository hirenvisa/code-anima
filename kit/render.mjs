// Canvas 2D drawing: background, lane headers, edges and nodes.
import { cubicAt } from './layout.mjs';

export const ROLE_COLOR = {
  http_entry: 'blue', scheduler: 'blue', queue_sub: 'purple', auth: 'amber', service: 'slate',
  db_read: 'green', db_write: 'green', cache_read: 'teal', cache_write: 'teal', queue_pub: 'purple',
  storage: 'teal', external_api: 'pink', error: 'red',
};
export const PAYLOAD_COLOR = { auth: 'amber', data: 'blue', db: 'green', queue: 'purple', error: 'red' };

const ICONS = {
  blue: 'M1 4h5V2l5 4-5 4V8H1z',
  amber: 'M3 5V3.5a3 3 0 016 0V5h1v6H2V5zm1.5 0h3V3.5a1.5 1.5 0 00-3 0z',
  slate: 'M2 2h8v8H2zM0 4h2M0 8h2M10 4h2M10 8h2',
  green: 'M1 3c0-2.5 10-2.5 10 0v6c0 2.5-10 2.5-10 0zm0 0c0 2.5 10 2.5 10 0',
  teal: 'M7 0L2 7h4l-1 5 5-7H6z',
  purple: 'M1 3h10M1 6h10M1 9h6',
  pink: 'M6 6v6M3 3a4 4 0 000 6M9 3a4 4 0 010 6',
  red: 'M6 1l5.5 10H.5zM6 5v3M6 9.5v.5',
};

export function readTheme(element) {
  const css = getComputedStyle(element);
  const get = (name) => css.getPropertyValue(`--${name}`).trim();
  const names = ['bg', 'node', 'border', 'text', 'muted', 'blue', 'amber', 'slate', 'green', 'teal', 'purple', 'pink', 'red'];
  return { ...Object.fromEntries(names.map((n) => [n, get(n)])), font: get('font') };
}

const toneOf = (node) => node.tone ?? ROLE_COLOR[node.role];

/** Flatten an edge into points with cumulative length, for constant-speed travel. */
export function measure(segments) {
  const points = [];
  let length = 0;
  for (const s of segments) {
    for (let i = points.length ? 1 : 0; i <= 40; i++) {
      const p = cubicAt(s, i / 40);
      const prev = points.at(-1);
      if (prev) length += Math.hypot(p.x - prev.x, p.y - prev.y);
      points.push({ x: p.x, y: p.y, at: length });
    }
  }
  return { points, length };
}

export function pointAt(path, distance) {
  const { points } = path;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].at < distance) lo = mid + 1; else hi = mid;
  }
  const b = points[lo];
  const a = points[Math.max(0, lo - 1)];
  const t = b.at === a.at ? 0 : (distance - a.at) / (b.at - a.at);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text.length;
  while (cut > 1 && ctx.measureText(`${text.slice(0, cut)}…`).width > width) cut--;
  return `${text.slice(0, cut)}…`;
}

function arrowhead(ctx, path, color, size) {
  const tip = path.points.at(-1);
  const back = pointAt(path, path.length - 6);
  const angle = Math.atan2(tip.y - back.y, tip.x - back.x);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(tip.x - size * Math.cos(angle - 0.45), tip.y - size * Math.sin(angle - 0.45));
  ctx.lineTo(tip.x - size * Math.cos(angle + 0.45), tip.y - size * Math.sin(angle + 0.45));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawScene(ctx, scene) {
  const { theme, view, nodes, paths, activeNodes, activeEdges, selected, still } = scene;
  ctx.clearRect(0, 0, view.width, view.height);

  ctx.fillStyle = theme.border;
  for (let x = 8; x < view.width; x += 24) for (let y = 8; y < view.height; y += 24) ctx.fillRect(x, y, 1, 1);

  ctx.font = `600 10px ${theme.font}`;
  ctx.fillStyle = theme.muted;
  ctx.textBaseline = 'alphabetic';
  for (const h of view.headers) ctx.fillText(h.text, h.x, h.y);

  view.edges.forEach((edge, i) => {
    const on = activeEdges.has(i);
    const color = theme[edge.payload === 'error' ? 'red' : toneOf(nodes.get(edge.to))];
    ctx.globalAlpha = on ? 0.55 : 0.12;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(edge.async ? [4, 4] : []);
    ctx.beginPath();
    for (const s of edge.segments) {
      ctx.moveTo(s[0], s[1]);
      ctx.bezierCurveTo(s[2], s[3], s[4], s[5], s[6], s[7]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = on ? 0.9 : 0.15;
    arrowhead(ctx, paths[i], color, still ? 10 : 7);
  });

  for (const [id, box] of view.boxes) {
    const node = nodes.get(id);
    const tone = toneOf(node);
    ctx.globalAlpha = activeNodes.has(id) ? 1 : 0.28;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 6);
    ctx.fillStyle = theme.node;
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = theme[tone];
    ctx.fillRect(box.x, box.y, 4, box.h);
    ctx.restore();

    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 6);
    ctx.strokeStyle = id === selected ? theme[tone] : theme.border;
    ctx.lineWidth = id === selected ? 2 : 1;
    ctx.stroke();

    ctx.save();
    ctx.translate(box.x + 12, box.y + 12);
    ctx.strokeStyle = theme[tone];
    ctx.lineWidth = 1.2;
    ctx.stroke(new Path2D(ICONS[tone]));
    ctx.restore();

    ctx.fillStyle = theme.text;
    ctx.font = `600 12px ${theme.font}`;
    ctx.fillText(fit(ctx, node.label, box.w - 40), box.x + 32, box.y + 22);
    ctx.fillStyle = theme.muted;
    ctx.font = `11px ${theme.font}`;
    ctx.fillText(fit(ctx, node.sublabel || node.tech, box.w - 22), box.x + 12, box.y + 42);
  }
  ctx.globalAlpha = 1;
}
