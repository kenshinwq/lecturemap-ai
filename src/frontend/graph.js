// The lecture as a constellation: one ray per topic, in the order they were said.
import { calm, clock, h } from "./dom.js";
import { handAngle, place } from "./layout.js";
import { spoken } from "./player.js";

const NS = "http://www.w3.org/2000/svg";
const LABELS = { green: "подтверждено", yellow: "не закреплено", red: "пробел" };
const STAGGER_MS = 420;
const HIDDEN = 0.05;
const BEAM = 0.2; // radians of trail behind the radar hand
const svgEl = (name, cls) => { const el = document.createElementNS(NS, name); el.setAttribute("class", cls); return el; };

export function createGraph(data, onSelect) {
  const { map } = data;
  const topics = map.sections.flatMap((s) => s.topics).sort((a, b) => a.segments[0][0] - b.segments[0][0]);
  const svg = svgEl("svg", "rays");
  svg.setAttribute("aria-hidden", "true");
  const beam = svgEl("path", "beam");
  const hand = svgEl("line", "hand");
  const radar = svgEl("svg", "rays radar"); // above the labels, so it lights them too
  radar.setAttribute("aria-hidden", "true");
  radar.append(beam, hand);
  const core = h("div", { class: "core" }, h("span", { class: "tag" }, h("b", {}, map.title || data.title), h("small", {}, clock(map.duration))), h("i", { class: "dot" }));
  const el = h("div", { class: "sky" }, svg, core);

  const stars = topics.map((topic, i) => {
    const aloud = map.has_slides && spoken(topic);
    const state = h("small", {});
    const tag = h("span", { class: "tag" }, h("b", {}, topic.title), h("span", { class: "when" }, h("small", {}, clock(topic.segments[0][0])), state));
    const button = h("button", { type: "button", class: aloud ? "star aloud" : "star", "aria-label": topic.title, onclick: () => onSelect(topic) }, tag, h("i", { class: "dot" }), h("span", { class: "num", "aria-hidden": "true" }, String(i + 1)));
    const ray = svgEl("line", aloud ? "ray aloud" : "ray");
    svg.append(ray);
    el.append(button);
    return { topic, aloud, button, tag, ray, state, reach: calm() ? 1 : 0, goal: 1, wait: STAGGER_MS * Math.sqrt(i / topics.length), depth: 0.35 + ((i * 37) % 65) / 100, x: 0, y: 0 };
  });
  el.append(radar);
  const byId = new Map(stars.map((s) => [s.topic.id, s]));

  let [W, H, stops, now, frame, last, born] = [0, 0, [], null, 0, 0, 0];
  let seen = true;
  let drawn = false;
  const look = { x: 0, y: 0, toX: 0, toY: 0 };

  function layout() {
    [W, H] = [el.clientWidth, el.clientHeight];
    if (!W) return;
    const spots = place(stars.map((s) => s.tag.offsetWidth), W, H);
    stars.forEach((s, i) => {
      Object.assign(s, { x: spots[i].x, y: spots[i].y });
      s.button.classList.toggle("low", spots[i].low);
    });
    let top = -Math.PI / 2;
    stops = [{ time: 0, angle: top }, ...stars.map((s, i) => { top = Math.max(top, spots[i].angle); return { time: s.topic.segments[0][0], angle: top }; }), { time: map.duration, angle: Math.max(top, Math.PI * 1.5) }];
    drawn = true;
    paint(performance.now(), 0);
  }

  function paintHand(cx, cy) {
    const on = now !== null;
    radar.classList.toggle("playing", on);
    if (!on || !stops.length) return;
    const [a, far] = [handAngle(now, stops), Math.hypot(W, H)];
    const end = (t) => `${cx + Math.cos(t) * far} ${cy + Math.sin(t) * far}`;
    beam.setAttribute("d", `M${cx} ${cy}L${end(a - BEAM)}L${end(a)}Z`);
    const set = { x1: cx, y1: cy, x2: cx + Math.cos(a) * far, y2: cy + Math.sin(a) * far };
    Object.entries(set).forEach(([k, v]) => hand.setAttribute(k, v));
  }

  function paint(time, dt) {
    if (!drawn) return;
    const still = calm();
    born ||= time;
    const ease = 1 - Math.exp(-dt * 5.5);
    look.x += (look.toX - look.x) * ease;
    look.y += (look.toY - look.y) * ease;
    const [cx, cy] = [W / 2, H / 2];
    core.style.transform = `translate(${cx}px, ${cy}px)`;
    stars.forEach((s, i) => {
      if (still) s.reach = s.goal;
      else if (time - born > s.wait) s.reach += (s.goal - s.reach) * ease;
      const sway = still ? 0 : 4 * s.depth;
      const x = cx + s.x * s.reach + Math.sin(time / 2600 + i * 1.7) * sway - look.x * s.depth * 14;
      const y = cy + s.y * s.reach + Math.cos(time / 3100 + i * 2.3) * sway - look.y * s.depth * 10;
      s.button.style.transform = `translate(${x}px, ${y}px)`;
      s.button.style.opacity = s.reach;
      s.button.style.visibility = s.goal || s.reach > HIDDEN ? "" : "hidden"; // no ghosts behind the centre
      Object.entries({ x1: cx, y1: cy, x2: x, y2: y }).forEach(([k, v]) => s.ray.setAttribute(k, v));
      s.ray.style.opacity = s.reach;
    });
    paintHand(cx, cy);
  }

  function tick(time) {
    paint(time, Math.min(0.05, (time - last) / 1000));
    last = time;
    frame = requestAnimationFrame(tick);
  }
  function run() {
    cancelAnimationFrame(frame);
    if (calm()) paint(performance.now(), 0);
    else if (seen) { last = performance.now(); frame = requestAnimationFrame(tick); }
  }
  const resize = new ResizeObserver(layout);
  const sight = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); });
  resize.observe(el);
  sight.observe(el);
  addEventListener("motion", run);
  document.fonts?.ready.then(layout);
  el.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const box = el.getBoundingClientRect();
    [look.toX, look.toY] = [(e.clientX - box.left) / box.width - 0.5, (e.clientY - box.top) / box.height - 0.5];
  });
  el.addEventListener("pointerleave", () => { look.toX = look.toY = 0; });

  const mark = (id, cls, on) => { const s = byId.get(id); [s.button, s.ray].forEach((n) => n.classList.toggle(cls, on)); };
  stars.forEach((s) => ["pointerenter", "pointerleave", "focus", "blur"].forEach((type) =>
    s.button.addEventListener(type, () => mark(s.topic.id, "lit", type === "pointerenter" || type === "focus"))));

  return {
    el,
    // Topics that the slides do not explain fall back into the centre.
    slidesOnly(on) {
      const aloud = stars.filter((s) => s.aloud);
      aloud.forEach((s, i) => {
        s.goal = on ? 0 : 1;
        s.button.inert = on;
        if (!on && born) s.wait = performance.now() - born + STAGGER_MS * Math.sqrt(i / aloud.length); // they come back as a wave
      });
      paint(performance.now(), 0);
    },
    listen(seconds, playing) {
      now = playing ? seconds : null;
      stars.forEach((s) => mark(s.topic.id, "now", playing && s.topic.segments.some(([a, b]) => seconds >= a && seconds < b)));
      if (calm()) paint(performance.now(), 0);
    },
    /** Topics that answer the question stay lit until the next one. */
    found(ids) { stars.forEach((s) => mark(s.topic.id, "found", ids.includes(s.topic.id))); },
    light(topic, on) { mark(topic.id, "lit", on); },
    update(status) {
      stars.forEach((s) => {
        const value = status(s.topic);
        s.button.classList.remove(...Object.keys(LABELS));
        if (LABELS[value]) s.button.classList.add(value);
        s.state.textContent = LABELS[value] || "";
        s.button.setAttribute("aria-label", LABELS[value] ? `${s.topic.title}, ${LABELS[value]}` : s.topic.title);
      });
    },
    focus(topic) { byId.get(topic.id).button.focus({ preventScroll: true }); },
    stop() { cancelAnimationFrame(frame); removeEventListener("motion", run); resize.disconnect(); sight.disconnect(); },
  };
}
