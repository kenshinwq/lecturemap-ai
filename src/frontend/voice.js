// The star that listens: its rays follow the loudness of the voice.
import { calm } from "./dom.js";

const NS = "http://www.w3.org/2000/svg";
const RAYS = 44;
const s = (tag, props) => { const el = document.createElementNS(NS, tag); Object.entries(props).forEach(([k, v]) => el.setAttribute(k, v)); return el; };

export function voiceStar() {
  const el = s("svg", { viewBox: "44 44 312 312", class: "voice", "aria-hidden": "true" });
  const rays = Array.from({ length: RAYS }, () => [s("line", { x1: 200, y1: 200 }), s("circle", { r: 2.6 })]);
  el.append(...rays.flat(), s("circle", { cx: 200, cy: 200, r: 15 }));
  let source = () => 0;
  let level = 0;
  let frame = 0;
  let on = true;
  function paint(now) {
    const t = now / 1000;
    level += (Math.max(0.04, source()) - level) * 0.18;
    rays.forEach(([line, tip], i) => {
      const a = (i / RAYS) * Math.PI * 2;
      const wave = calm() ? 0.5 : 0.5 + 0.5 * Math.sin(i * 2.4 + t * 5) * Math.cos(i * 0.9 - t * 3.1);
      const r = 62 + (i % 3) * 8 + level * 78 * wave;
      const [x, y] = [200 + Math.cos(a) * r, 200 + Math.sin(a) * r];
      line.setAttribute("x2", x); line.setAttribute("y2", y); tip.setAttribute("cx", x); tip.setAttribute("cy", y);
    });
    if (on) frame = requestAnimationFrame(paint);
  }
  paint(performance.now());
  return { el,
    /** Off screen the star rests and costs nothing. */
    run(next) { if (next === on) return; on = next; cancelAnimationFrame(frame); if (on) frame = requestAnimationFrame(paint); },
    /** Shows progress: only this part of the rays is lit. */
    light(part) { rays.forEach((ray, i) => ray.forEach((x) => x.classList.toggle("dim", i / RAYS >= part))); },
    follow(fn) { source = fn || (() => 0); }, stop() { on = false; cancelAnimationFrame(frame); } };
}
