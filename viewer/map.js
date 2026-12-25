// Equirectangular map: x is longitude + 180, y is 90 - latitude. Pins are approximate.

export function createMap(items, land, onSelect) {
  const make = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const svg = make('svg', { class: 'map', viewBox: '0 0 360 180', role: 'img', 'aria-label': 'World map of approximate locations. The list below holds the same entries.' });
  svg.append(make('path', { d: land }));

  // Entries that share a spot are fanned out so each stays clickable.
  const seen = new Map();
  const pins = new Map();
  for (const item of items) {
    if (item.lat === undefined) continue;
    const spot = `${Math.round(item.lon)},${Math.round(item.lat)}`;
    const n = seen.get(spot) ?? 0;
    seen.set(spot, n + 1);
    const pin = make('circle', {});
    pin.point = { x: item.lon + 180 + (n ? 1.6 * Math.cos(n * 2.1) : 0), y: 90 - item.lat + (n ? 1.6 * Math.sin(n * 2.1) : 0) };
    pin.setAttribute('cx', pin.point.x);
    pin.setAttribute('cy', pin.point.y);
    const title = make('title', {});
    title.textContent = item.name;
    pin.append(title);
    pin.addEventListener('click', () => onSelect(item.id));
    pins.set(item.id, pin);
    svg.append(pin);
  }

  return {
    element: svg,
    /** Show only these entries and zoom to fit them. */
    filter(ids) {
      const shown = [];
      for (const [id, pin] of pins) {
        pin.style.display = ids.has(id) ? '' : 'none';
        if (ids.has(id)) shown.push(pin.point);
      }
      let box = [0, 0, 360, 180];
      if (shown.length && shown.length < pins.size) {
        const xs = shown.map((p) => p.x);
        const ys = shown.map((p) => p.y);
        const w = Math.min(360, Math.max(50, Math.max(...xs) - Math.min(...xs) + 20, 2 * (Math.max(...ys) - Math.min(...ys) + 12)));
        const x = Math.max(0, Math.min(360 - w, (Math.max(...xs) + Math.min(...xs) - w) / 2));
        const y = Math.max(0, Math.min(180 - w / 2, (Math.max(...ys) + Math.min(...ys) - w / 2) / 2));
        box = [x, y, w, w / 2];
      }
      svg.setAttribute('viewBox', box.join(' '));
      for (const pin of pins.values()) pin.setAttribute('r', (box[2] / 260).toFixed(2));
    },
    select(id) {
      for (const [key, pin] of pins) pin.classList.toggle('on', key === id);
      if (pins.has(id)) svg.append(pins.get(id));
    },
  };
}
