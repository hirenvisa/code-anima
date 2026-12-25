// Lane layout. Deterministic: a role picks the lane, call depth picks the column inside it.
// Inlined into the output page, so it runs again whenever the viewport changes.

export const LANES = [
  { name: 'ENTRY', roles: ['http_entry', 'scheduler', 'queue_sub'] },
  { name: 'GATE', roles: ['auth'] },
  { name: 'LOGIC', roles: ['service', 'error'] },
  { name: 'DATA READ', roles: ['db_read', 'cache_read'] },
  { name: 'DATA WRITE', roles: ['db_write', 'cache_write', 'queue_pub', 'storage'] },
  { name: 'EXTERNAL', roles: ['external_api'] },
];

export const NODE_W = 184;
export const NODE_H = 56;
const GAP_X = 72;
const GAP_Y = 34;
const PAD = 40;
const HEADER = 34;

// Topic flows name a lane outright; code graphs derive it from the role.
const laneOf = (node) => node.lane ?? Math.max(0, LANES.findIndex((l) => l.roles.includes(node.role)));

// Longest chain of same-lane callers, so controller -> service -> helper reads left to right.
function depths(nodes, edges) {
  const lane = new Map(nodes.map((n) => [n.id, laneOf(n)]));
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const e of edges) {
      const target = nodes.find((n) => n.id === e.to);
      if (e.from === e.to || target.role === 'error' || lane.get(e.from) !== lane.get(e.to)) continue;
      const want = depth.get(e.from) + 1;
      if (want > depth.get(e.to) && want < nodes.length) { depth.set(e.to, want); changed = true; }
    }
    if (!changed) break;
  }
  // An error node sits in the column of whatever raises it, underneath.
  for (const e of edges) {
    const target = nodes.find((n) => n.id === e.to);
    if (target.role === 'error' && lane.get(e.from) === lane.get(e.to)) depth.set(e.to, depth.get(e.from));
  }
  return { lane, depth };
}

export function cubicAt(s, t) {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return {
    x: k[0] * s[0] + k[1] * s[2] + k[2] * s[4] + k[3] * s[6],
    y: k[0] * s[1] + k[1] * s[3] + k[2] * s[5] + k[3] * s[7],
  };
}

const sample = (segments) => segments.flatMap((s) => Array.from({ length: 33 }, (_, i) => cubicAt(s, i / 32)));
const hits = (points, boxes) => boxes.some((b) => points.some(
  (p) => p.x > b.x - 4 && p.x < b.x + b.w + 4 && p.y > b.y - 4 && p.y < b.y + b.h + 4));

function curve(x1, y1, x2, y2) {
  const mid = (x1 + x2) / 2;
  return [x1, y1, mid, y1, mid, y2, x2, y2];
}

function routeWide(a, b, edge, boxes, band, channel) {
  const ay = a.y + a.h / 2;
  const by = b.y + b.h / 2;
  if (a.column === b.column) {
    const down = b.y > a.y;
    const adjacent = Math.abs(a.row - b.row) === 1;
    if (adjacent) {
      const x = a.x + a.w / 2;
      const y1 = down ? a.y + a.h : a.y;
      const y2 = down ? b.y : b.y + b.h;
      return [curve(x, y1, x, y2)];
    }
    const x = a.x + a.w;
    return [[x, ay, x + GAP_X * 0.8, ay, x + GAP_X * 0.8, by, x, by]];
  }
  const forward = b.column > a.column;
  const x1 = forward ? a.x + a.w : a.x;
  const x2 = forward ? b.x : b.x + b.w;
  const direct = [curve(x1, ay, x2, by)];
  const others = boxes.filter((o) => o !== a && o !== b);
  if (!edge.async && forward && !hits(sample(direct), others)) return direct;

  // Go around: async work dips below the band, blocked sync edges hop above it.
  const below = edge.async || !forward;
  const n = below ? channel.below++ : channel.above++;
  const y = below ? band.bottom + 22 + n * 12 : band.top - 14 - n * 12;
  const dir = forward ? 1 : -1;
  const turn = GAP_X * 0.55 * dir;
  const left = x1 + turn;
  const right = x2 - turn;
  return [
    [x1, ay, left, ay, x1, y, left, y],
    [left, y, left + (right - left) / 3, y, left + (2 * (right - left)) / 3, y, right, y],
    [right, y, x2, y, right, by, x2, by],
  ];
}

function routeNarrow(a, b, edge) {
  if (b.row - a.row === 1) {
    const x = a.x + a.w / 2;
    return [curve(x, a.y + a.h, x, b.y)];
  }
  // Longer hops run down a side gutter: async on the left, everything else on the right.
  const x = edge.async ? a.x : a.x + a.w;
  const out = edge.async ? -1 : 1;
  const bow = x + out * Math.min(30, 12 + Math.abs(b.row - a.row) * 4);
  return [[x, a.y + a.h / 2, bow, a.y + a.h / 2, bow, b.y + b.h / 2, x, b.y + b.h / 2]];
}

// Narrow screens read top to bottom, so follow the hops rather than the lanes.
function flowOrder(graph) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const hops = graph.edges.flatMap((e) => [e.from, e.to]);
  return [...new Set([graph.meta.entry, ...hops, ...byId.keys()])].map((id) => byId.get(id)).filter(Boolean);
}

// Swimlanes, for flows that go back and forth between services: one row per service, nodes left
// to right in the order listed, error exits underneath whatever raises them.
function swimlanes(graph) {
  const gapX = 48;
  const gutter = 76;
  const boxes = new Map();
  const headers = [];
  const rowTop = [];
  const failures = graph.nodes.filter((n) => n.role === 'error');
  let y = PAD;
  let columns = 1;
  graph.meta.swimlanes.forEach((name, row) => {
    headers.push({ text: name, x: PAD, y });
    const top = y + HEADER;
    rowTop[row] = top;
    const members = graph.nodes.filter((n) => n.lane === row && n.role !== 'error');
    members.forEach((n, column) => boxes.set(n.id, { id: n.id, x: PAD + column * (NODE_W + gapX), y: top, w: NODE_W, h: NODE_H, column, row }));
    columns = Math.max(columns, members.length);
    let below = false;
    for (const n of failures.filter((x) => x.lane === row)) {
      const source = boxes.get(graph.edges.find((e) => e.to === n.id)?.from);
      const column = source?.row === row ? source.column : 0;
      boxes.set(n.id, { id: n.id, x: PAD + column * (NODE_W + gapX), y: top + NODE_H + GAP_Y, w: NODE_W, h: NODE_H, column, row });
      below = true;
    }
    y = top + NODE_H + (below ? GAP_Y + NODE_H : 0) + gutter;
  });

  const used = new Map(); // parallel runs in one gutter are spaced apart
  const track = (key) => { const n = used.get(key) ?? 0; used.set(key, n + 1); return n * 9; };
  const via = (x1, y1, x2, y2, mid) => [
    [x1, y1, x1, mid, x1, mid, x1, mid],
    curve(x1, mid, x2, mid),
    [x2, mid, x2, mid, x2, mid, x2, y2],
  ];
  const edges = graph.edges.map((e) => {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    const ax = a.x + a.w / 2;
    const bx = b.x + b.w / 2;
    let segments;
    if (a.row === b.row && a.column === b.column) segments = [curve(ax, a.y + a.h, bx, b.y)];
    else if (a.row === b.row && b.column === a.column + 1 && a.y === b.y) {
      segments = [curve(a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2)];
    } else if (a.row === b.row) {
      const mid = rowTop[a.row] - 10 - track(`over${a.row}`);
      segments = via(ax, a.y, bx, b.y, mid);
    } else {
      const down = b.row > a.row;
      const mid = down ? rowTop[b.row] - HEADER - 14 - track(`into${b.row}`) : rowTop[b.row] + NODE_H + 18 + track(`up${b.row}`);
      segments = via(ax, down ? a.y + a.h : a.y, bx, down ? b.y : b.y + b.h, mid);
    }
    return { ...e, segments };
  });
  return {
    narrow: false,
    width: PAD * 2 + columns * NODE_W + (columns - 1) * gapX,
    height: y - gutter + PAD,
    boxes, edges, headers,
  };
}

export function layout(graph, width, lanes = LANES) {
  const narrow = width < 620;
  if (graph.meta.swimlanes) {
    if (!narrow) return swimlanes(graph);
    lanes = graph.meta.swimlanes.map((name) => ({ name }));
  }
  const { lane, depth } = depths(graph.nodes, graph.edges);
  const key = (n) => lane.get(n.id) * 100 + depth.get(n.id);
  const keys = [...new Set(graph.nodes.map(key))].sort((a, b) => a - b);
  const columns = keys.map((k) => graph.nodes.filter((n) => key(n) === k));
  const boxes = new Map();
  const headers = [];

  if (narrow) {
    const w = Math.max(200, width - 72);
    // Error exits go straight under whatever raises them.
    const ordered = flowOrder(graph).filter((n) => n.role !== 'error');
    for (const n of graph.nodes.filter((x) => x.role === 'error')) {
      const source = graph.edges.find((e) => e.to === n.id)?.from;
      const at = ordered.findIndex((o) => o.id === source);
      ordered.splice(at < 0 ? ordered.length : at + 1, 0, n);
    }
    let y = PAD;
    ordered.forEach((n, row) => {
      const l = lane.get(n.id);
      if (row === 0 || lane.get(ordered[row - 1].id) !== l) {
        headers.push({ text: lanes[l].name, x: 36, y: y - 8 });
        if (row) y += 6;
      }
      boxes.set(n.id, { id: n.id, x: 36, y, w, h: NODE_H, column: 0, row });
      y += NODE_H + GAP_Y;
    });
    const edges = graph.edges.map((e) => ({ ...e, segments: routeNarrow(boxes.get(e.from), boxes.get(e.to), e) }));
    return { narrow, width: w + 72, height: y + PAD / 2, boxes, edges, headers };
  }

  const height = Math.max(...columns.map((c) => c.length)) * (NODE_H + GAP_Y) - GAP_Y;
  const top = PAD + HEADER + 40;
  columns.forEach((column, i) => {
    // Order by where the callers sit, which keeps crossings down.
    const pull = (n) => {
      const ys = graph.edges.filter((e) => e.to === n.id && boxes.has(e.from)).map((e) => boxes.get(e.from).y);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : top + height / 2;
    };
    column.sort((a, b) => (a.role === 'error') - (b.role === 'error') || pull(a) - pull(b));
    const x = PAD + i * (NODE_W + GAP_X);
    const offset = top + (height - (column.length * (NODE_H + GAP_Y) - GAP_Y)) / 2;
    column.forEach((n, row) => boxes.set(n.id, { id: n.id, x, y: offset + row * (NODE_H + GAP_Y), w: NODE_W, h: NODE_H, column: i, row }));
    const name = lanes[lane.get(column[0].id)].name;
    if (headers.at(-1)?.text !== name) headers.push({ text: name, x, y: PAD });
  });

  const band = { top, bottom: top + height };
  const channel = { above: 0, below: 0 };
  const all = [...boxes.values()];
  const edges = graph.edges.map((e) => ({ ...e, segments: routeWide(boxes.get(e.from), boxes.get(e.to), e, all, band, channel) }));
  return {
    narrow,
    width: PAD * 2 + columns.length * NODE_W + (columns.length - 1) * GAP_X,
    height: band.bottom + 40 + channel.below * 12 + PAD,
    boxes, edges, headers,
  };
}
