// All lectures of a subject on one map. White arcs show what a topic builds on.
import * as api from "./api.js";
import { h, plural } from "./dom.js";
import { recall } from "./memory.js";
import { lessonLink } from "./shell.js";
import { level, percent } from "./study.js";

const NS = "http://www.w3.org/2000/svg";
const CELL = 212;
const WIDEST = 400;
const SIDE = 150; // room for the names at both edges
const HEIGHT = 520; // of one lecture on a phone
const WIDE_HEIGHT = 560; // the lowest names have two lines
const RING = 46;
// Places for the topics with names; the rest are small dots around the lecture.
const SPOTS = [[-76, -206], [78, -184], [-82, -124], [74, -104], [-78, 112], [80, 132], [-72, 190], [76, 212]];
const LINE = 18;
const MAX_WAVE = 520; // ms

const s = (tag, props = {}, ...children) => {
  const el = document.createElementNS(NS, tag);
  Object.entries(props).forEach(([k, v]) => (k.startsWith("on") ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v)));
  el.append(...children.flat());
  return el;
};

function lines(title) {
  const rows = title.split(/\s+/).reduce((all, word) => {
    const last = all.at(-1);
    return last !== undefined && `${last} ${word}`.length <= LINE ? [...all.slice(0, -1), `${last} ${word}`] : [...all, word];
  }, []);
  const two = rows.length > 2 ? [rows[0], `${rows[1]}…`] : rows;
  return two.map((row) => (row.length > LINE + 3 ? `${row.slice(0, LINE + 1)}…` : row));
}
const label = (x, y, title) => s("text", { x, y }, lines(title).map((row, i) => s("tspan", { x, dy: i ? 16 : 0 }, row)));

function positions(course, tall, width) {
  const degree = new Map(course.topics.map((t) => [t.id, 0]));
  course.links.flat().forEach((id) => degree.set(id, degree.get(id) + 1));
  const count = course.lectures.length;
  const step = count > 1 ? Math.min(WIDEST, Math.max(CELL, (width - 2 * SIDE) / (count - 1))) : 0;
  const start = Math.max(SIDE, (width - step * (count - 1)) / 2);
  return course.lectures.map((lecture, i) => {
    const centre = tall ? [width / 2, 250 + i * HEIGHT] : [start + i * step, 268 + (i % 2 ? 22 : -14)];
    const own = course.topics.filter((t) => t.lecture === lecture);
    const named = new Set([...own].sort((a, b) => degree.get(b.id) - degree.get(a.id)).slice(0, SPOTS.length).map((t) => t.id));
    const small = own.filter((t) => !named.has(t.id));
    const big = own.filter((t) => named.has(t.id));
    const gap = SPOTS.length / Math.max(1, big.length); // few topics spread over all places
    const at = (t) => {
      const j = big.indexOf(t);
      if (j >= 0) { const [dx, dy] = SPOTS[Math.floor(j * gap)]; return [centre[0] + dx, centre[1] + dy]; }
      const a = (small.indexOf(t) / small.length) * Math.PI * 2 - Math.PI / 2;
      return [centre[0] + Math.cos(a) * RING, centre[1] + Math.sin(a) * RING];
    };
    return { lecture, centre, topics: own.map((topic) => ({ topic, spot: at(topic), named: named.has(topic.id) })) };
  });
}

export function drawMap(course, onPick, width, tall = width < 700) {
  const groups = positions(course, tall, width);
  const all = new Map(groups.flatMap((g) => g.topics.map((t) => [t.topic.id, t])));
  const size = tall ? [width, course.lectures.length * HEIGHT] : [Math.max(width, 2 * SIDE + CELL * (course.lectures.length - 1)), WIDE_HEIGHT];
  const arc = ([a, b]) => {
    const [[x1, y1], [x2, y2]] = [all.get(b).spot, all.get(a).spot];
    return `M${x1} ${y1}Q${(x1 + x2) / 2 + (y2 - y1) * 0.18} ${(y1 + y2) / 2 - Math.abs(x2 - x1) * 0.18} ${x2} ${y2}`;
  };
  const links = course.links.map((pair) => ({ pair, el: s("path", { class: "link-line", d: arc(pair), pathLength: 1 }) }));
  const nodes = new Map([...all].map(([id, { topic, spot: [x, y], named }]) => {
    const state = level(topic, course.now);
    const dot = s("circle", { class: "dot-s", cx: x, cy: y, r: named ? 7 : 4.5 });
    if (topic.state) dot.style.opacity = 0.35 + 0.65 * recall(topic.state, course.now); // a forgotten topic fades
    const open = () => onPick(id);
    const wave = Math.min(MAX_WAVE, 70 * topic.lecture.n + 18 * [...all.keys()].indexOf(id) % 90);
    const group = s("g", { class: `node s-${state}${named ? "" : " small"}`, tabindex: 0, role: "button", "aria-label": topic.title, onclick: open, onkeydown: (e) => { if (["Enter", " "].includes(e.key)) { e.preventDefault(); open(); } } },
      s("circle", { class: "hit", cx: x, cy: y, r: named ? 22 : 8 }), s("circle", { class: "ring", cx: x, cy: y, r: 14 }), dot, label(x, y + 28, topic.title));
    group.style.animationDelay = `${wave}ms`;
    return [id, group];
  }));
  const svg = s("svg", { width: size[0], height: size[1], viewBox: `0 0 ${size.join(" ")}`, role: "group", "aria-label": "Карта курса" },
    groups.slice(1).map((g, i) => s("line", { class: "spine", x1: groups[i].centre[0], y1: groups[i].centre[1], x2: g.centre[0], y2: g.centre[1] })),
    groups.flatMap((g) => g.topics.map(({ spot }) => s("line", { class: "ray", pathLength: 1, x1: g.centre[0], y1: g.centre[1], x2: spot[0], y2: spot[1] }))),
    links.map((l) => l.el),
    groups.map(({ lecture, centre: [x, y] }) => s("g", { class: "hub" }, s("circle", { cx: x, cy: y, r: 10, fill: "#fff" }), label(x, y + 68, /^лекция\s*\d/i.test(lecture.title) ? lecture.title : `${lecture.n}. ${lecture.title}`))),
    [...nodes.values()]);

  return { svg, show(id) {
    const chain = [];
    const walk = (from) => links.filter((l) => l.pair[0] === from && !chain.includes(l)).forEach((l) => { chain.push(l); walk(l.pair[1]); });
    walk(id);
    const on = new Set([id, ...chain.flatMap((l) => l.pair)]);
    svg.classList.add("focus");
    links.forEach((l) => l.el.classList.toggle("on", chain.includes(l)));
    nodes.forEach((el, key) => { el.classList.toggle("on", on.has(key)); el.classList.toggle("main", key === id); });
    return [...on].filter((key) => key !== id).map((key) => all.get(key).topic);
  } };
}

const KEY = [["green", "помнишь"], ["yellow", "начинаешь забывать"], ["red", "забыл"], ["none", "ещё не проверял"]];

export function courseMap(course, { example, reload }) {
  const box = h("div", { class: "scroll" });
  const advice = h("div", { class: "advice", "aria-live": "polite" });
  const status = h("p", { class: "note", role: "status" });
  let map = null;
  let shown = 0;
  let gone = false;
  // The most useful thing to show first: a forgotten topic that others stand on.
  const start = [...course.topics].sort((a, b) => b.holds * (1 - recall(b.state, course.now)) - a.holds * (1 - recall(a.state, course.now)));
  let picked = (start.find((t) => course.links.some(([topic]) => topic === t.id)) || start[0]).id;

  function pick(id) {
    picked = id;
    const topic = course.topics.find((t) => t.id === id);
    const needs = map.show(id);
    const weak = needs.map((t) => ({ t, p: recall(t.state, course.now) })).filter(({ p }) => p < 0.7).sort((a, b) => a.p - b.p)[0]?.t;
    const holds = topic.holds ? ` На ней самой ${plural(topic.holds, "держится", "держатся", "держится")} ещё ${topic.holds} ${plural(topic.holds, "тема", "темы", "тем")}.` : "";
    const text = weak ? `«${topic.title}» опирается на «${weak.title}» из лекции ${weak.lecture.n}. ${weak.state ? `Эту тему ты помнишь на ${percent(recall(weak.state, course.now))}` : "Её ты ещё не проверял"}, начни с неё.`
      : needs.length ? `Всё, на чём держится «${topic.title}», ты помнишь.${holds}` : `«${topic.title}» можно учить сразу, она ни на что не опирается.${holds}`;
    const target = weak || topic;
    advice.replaceChildren(h("p", {}, text), h("a", { class: "button white", href: lessonLink(target, example) }, `Открыть «${target.title}»`));
  }

  let fresh = true;
  // Drawing changes the height of the page, so it waits for the next frame: the observer must not trigger itself.
  const resize = new ResizeObserver(() => requestAnimationFrame(() => {
    const width = box.clientWidth;
    if (!width || width === shown) return;
    shown = width;
    map = drawMap(course, pick, width);
    map.svg.classList.toggle("draws", fresh);
    fresh = false;
    box.replaceChildren(map.svg);
    pick(picked);
  }));
  resize.observe(box);

  // Links are found once for every lecture, in the order of the course.
  async function connect() {
    const ready = course.lectures.filter((l) => l.topics.length);
    const missing = ready.filter((l) => !course.linked.includes(l.lecture_id));
    if (example || !missing.length) return;
    status.textContent = "AI ищет связи между темами. Обычно это меньше минуты.";
    try {
      for (const lecture of missing) {
        const earlier = ready.slice(0, ready.indexOf(lecture)).slice(-20).map((l) => l.lecture_id);
        await api.links(course.title, lecture.lecture_id, earlier);
        if (gone) return;
      }
      reload();
    } catch (e) { status.textContent = e.message; }
  }
  connect();

  const known = course.topics.filter((t) => level(t, course.now) === "green").length;
  const count = course.lectures.length;
  return {
    leave() { gone = true; resize.disconnect(); },
    el: h("div", { class: "page" },
      h("header", { class: "page-head" }, h("h1", { class: "big" }, course.title), h("p", {}, `${count} ${plural(count, "лекция", "лекции", "лекций")}, тем: ${course.topics.length}, помнишь: ${known}`)),
      status, h("div", { class: "window course" }, box, advice),
      h("p", { class: "key" }, KEY.map(([c, t]) => h("span", { class: c }, h("i", {}), t)), h("span", {}, "Чем тусклее точка, тем больше забыто"))),
  };
}
