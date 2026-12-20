// The forgetting curves: one thin line per topic, the average, and where the plan leads. No model here, only drawing.
import { h } from "./dom.js";
import { average, MS_PER_DAY, recall, replay, study } from "./memory.js";

const NS = "http://www.w3.org/2000/svg";
const PAST_DAYS = 14;
const STEP = 0.125; // days between two points of a line
const PAD = { top: 26, bottom: 46, left: 52 };

const s = (tag, props = {}, ...children) => {
  const el = document.createElementNS(NS, tag);
  Object.entries(props).forEach(([k, v]) => el.setAttribute(k, v));
  el.append(...children.flat().filter(Boolean));
  return el;
};
const percent = (x) => `${Math.round(x * 100)}%`;
const dateOf = (day) => new Date(day * MS_PER_DAY).toLocaleDateString("ru", { day: "numeric", month: "long" });

/** What the student remembered at a moment in the past: only the answers given before it count. */
const past = (topic, at, pace) => recall(replay(topic.reviews.filter((r) => r.at <= at), pace), at);

const times = (from, to) => {
  const count = Math.max(1, Math.ceil((to - from) / STEP));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
};
const planned = (days, topics, at) => days.filter((d) => d.at <= at + 1e-9).at(-1)?.topics || topics;

/** All lines as functions of time, so the drawing and the tooltip can never disagree. */
export function lines(course, schedule) {
  const start = Math.min(course.now - 1, ...course.topics.flatMap((t) => t.reviews.map((r) => r.at)));
  const from = Math.max(course.now - PAST_DAYS, start);
  const before = (at) => course.topics.reduce((sum, t) => sum + past(t, at, course.pace), 0) / course.topics.length;
  return {
    from, to: course.exam,
    plan: (at) => (at < course.now ? before(at) : average(planned(schedule.days, course.topics, at), at)),
    rest: (at) => (at < course.now ? before(at) : average(course.topics, at)),
    topic: (topic, at) => (at < course.now ? past(topic, at, course.pace) : recall(planned(schedule.days, course.topics, at).find((t) => t.id === topic.id).state, at)),
    events: (topic) => [...topic.reviews.map((r) => ({ at: r.at, done: true })), ...schedule.days.filter((d) => d.chosen.includes(topic.id)).map((d) => ({ at: d.at, done: false }))].filter((e) => e.at >= from),
  };
}

/** With `wait` the lines stay hidden until play(): the page decides when the reader sees them. */
export function curves(course, { wait = false } = {}) {
  const box = h("div", { class: wait ? "curves held" : "curves draws" });
  const tip = h("div", { class: "tip", hidden: true });
  const el = h("div", {}, box, tip);
  let state = null;
  let width = 0;

  function draw() {
    if (!state || !width) return;
    const { model, chosen } = state;
    const narrow = width < 620;
    const right = narrow ? 64 : 178; // room for the names at the ends of the lines
    const height = narrow ? 320 : 430;
    const x = (at) => PAD.left + ((at - model.from) / (model.to - model.from)) * (width - PAD.left - right);
    const y = (p) => PAD.top + (1 - p) * (height - PAD.top - PAD.bottom);
    const path = (from, to, value) => `M${times(from, to).map((at) => `${x(at).toFixed(1)} ${y(value(at)).toFixed(1)}`).join("L")}`;
    const grid = [0, 0.5, 1].map((p) => s("g", {}, s("line", { class: "grid", x1: PAD.left, x2: width - right, y1: y(p), y2: y(p) }), s("text", { class: "tick-y", x: PAD.left - 10, y: y(p) + 5 }, percent(p))));
    const end = [{ cls: "plan", p: model.plan(model.to), name: "по плану" }, { cls: "rest", p: model.rest(model.to), name: "без повторения" },
      chosen && { cls: "chosen", p: model.topic(chosen, model.to), name: chosen.title }].filter(Boolean).sort((a, b) => b.p - a.p);
    let last = -Infinity;
    const names = end.map(({ cls, p, name }) => {
      last = Math.max(y(p) + 5, last + (narrow ? 22 : 40)); // names never sit on each other
      const label = name.length > 20 ? `${name.slice(0, 19)}…` : name;
      return s("text", { class: `end ${cls}`, x: width - right + 12, y: last }, s("tspan", { class: "value" }, percent(p)), narrow ? null : s("tspan", { x: width - right + 12, dy: 17 }, label));
    });
    const cross = s("line", { class: "cross", y1: PAD.top, y2: height - PAD.bottom, visibility: "hidden" });
    const edge = x(model.to);
    const svg = s("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `Сейчас ${percent(model.plan(course.now))}, по плану ${percent(model.plan(model.to))}, без повторения ${percent(model.rest(model.to))}` },
      grid,
      s("line", { class: "now", x1: x(course.now), x2: x(course.now), y1: PAD.top - 8, y2: height - PAD.bottom }),
      s("g", { class: "series" }, course.topics.map((t) => s("path", { class: "thin", d: path(model.from, model.to, (at) => model.topic(t, at)) })),
      s("path", { class: "rest", d: path(course.now, model.to, model.rest) }),
      s("path", { class: "plan", d: path(model.from, model.to, model.plan) }),
      chosen && s("path", { class: "chosen", d: path(model.from, model.to, (at) => model.topic(chosen, at)) }),
      chosen && model.events(chosen).map((e) => s("circle", { class: e.done ? "event done" : "event", cx: x(e.at), cy: y(model.topic(chosen, e.at)), r: 5 }))),
      cross, names,
      s("text", { class: "tick-x", x: x(course.now), y: height - 18 }, "Сегодня"),
      s("text", { class: "tick-x last", x: edge, y: height - 18 }, course.date ? "Экзамен" : dateOf(model.to)));
    svg.addEventListener("pointermove", (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      const at = model.from + ((px - PAD.left) / (width - PAD.left - right)) * (model.to - model.from);
      const inside = at >= model.from && at <= model.to;
      tip.hidden = !inside;
      cross.setAttribute("visibility", inside ? "visible" : "hidden");
      if (!inside) return;
      cross.setAttribute("x1", px); cross.setAttribute("x2", px);
      tip.replaceChildren(h("b", {}, dateOf(at)), h("span", { class: "plan" }, h("i", {}), at < course.now ? "в среднем" : "по плану", h("b", {}, percent(model.plan(at)))),
        ...[at >= course.now && h("span", { class: "rest" }, h("i", {}), "без повторения", h("b", {}, percent(model.rest(at)))),
          chosen && h("span", { class: "chosen" }, h("i", {}), chosen.title, h("b", {}, percent(model.topic(chosen, at))))].filter(Boolean));
      tip.style.left = `${Math.min(width - tip.offsetWidth - 8, Math.max(8, px + (px > width / 2 ? -tip.offsetWidth - 14 : 14)))}px`;
    });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
    box.replaceChildren(svg);
  }
  const resize = new ResizeObserver(() => requestAnimationFrame(() => { if (box.clientWidth !== width) { width = box.clientWidth; draw(); } }));
  resize.observe(box);
  return { el, update(next) { state = next; draw(); }, play() { box.className = "curves draws"; }, stop() { resize.disconnect(); } };
}

/** The same topic with and without one repetition now. */
export const whatIf = (topic, course) => ({ now: recall(topic.state, course.now), without: recall(topic.state, course.exam), with: recall(study(topic.state, course.now, course.pace), course.exam) });
