// Where each topic stands around the lecture. Pure geometry, no DOM.
const REACH = [0.96, 0.6, 0.82, 0.46, 0.9, 0.7];
const LABEL = 64; // the label sits on the outer side of its point
const POINT = 14;
const CORE = { w: 190, above: 56, below: 26 };
const STEPS = 260;

const nominal = (i, n) => -Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2;
const limit = (v, min, max) => Math.max(min, Math.min(Math.max(min, max), v));

function overlap(a, b) {
  const dx = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
  const top = Math.max(a.y - a.above, b.y - b.above);
  const bottom = Math.min(a.y + a.below, b.y + b.below);
  return dx > 0 && bottom > top ? { dx, dy: bottom - top } : null;
}

// Moves two labels apart along the axis that needs the smaller move.
function separate(a, b, share) {
  const hit = overlap(a, b);
  if (!hit) return [a, b];
  const sideways = hit.dx < hit.dy * 1.5;
  const key = sideways ? "x" : "y";
  const move = (sideways ? hit.dx : hit.dy) * 0.55 * (a[key] < b[key] ? -1 : 1);
  return [{ ...a, [key]: a[key] + move * share }, { ...b, [key]: b[key] - move * (1 - share) }];
}

export function place(widths, W, H) {
  const centre = { x: W / 2, y: H / 2 };
  const core = { ...centre, ...CORE };
  const n = widths.length;
  const inside = (p) => ({ ...p, x: limit(p.x, p.w / 2 + 12, W - p.w / 2 - 12), y: limit(p.y, p.above + 72, H - p.below - 34) });
  let points = widths.map((w, i) => {
    const [angle, reach] = [nominal(i, n), REACH[i % REACH.length]];
    const low = Math.sin(angle) > 0;
    return inside({ w: w + 18, low, above: low ? POINT : LABEL, below: low ? LABEL : POINT, x: centre.x + Math.cos(angle) * reach * (W / 2 - Math.min(90, W * 0.07)), y: centre.y + Math.sin(angle) * reach * (H / 2 - 40) });
  });
  for (let step = 0; step < STEPS; step += 1) {
    for (let i = 0; i < n; i += 1) {
      points = points.with(i, inside(separate(points[i], core, 1)[0]));
      for (let j = i + 1; j < n; j += 1) {
        const [a, b] = separate(points[i], points[j], 0.5);
        if (a !== points[i]) points = points.with(i, inside(a)).with(j, inside(b));
      }
    }
  }
  return points.map((p, i) => {
    const raw = Math.atan2(p.y - centre.y, p.x - centre.x);
    const turn = Math.round((nominal(i, n) - raw) / (Math.PI * 2)) * Math.PI * 2;
    return { x: p.x - centre.x, y: p.y - centre.y, low: p.low, angle: raw + turn };
  });
}

// The angle of the radar hand: it passes each topic when the recording reaches it.
export function handAngle(now, stops) {
  const next = stops.findIndex((s) => s.time > now);
  if (next <= 0) return stops[next === 0 ? 0 : stops.length - 1].angle;
  const [a, b] = [stops[next - 1], stops[next]];
  return a.angle + ((now - a.time) / (b.time - a.time)) * (b.angle - a.angle);
}
