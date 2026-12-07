import { clock, h } from "./dom.js";
import { LABELS } from "./lecture.js";

const NS = "http://www.w3.org/2000/svg";
const SPOKEN = { not_found: "Не найдено на слайдах", mentioned: "На слайдах только термин" };
const watched = new WeakMap();

function link(svg, box, from, to) {
  const [a, b] = [from.getBoundingClientRect(), to.getBoundingClientRect()];
  const [x1, y1, x2, y2] = [a.right - box.left, a.top + a.height / 2 - box.top, b.left - box.left, b.top + b.height / 2 - box.top];
  const mid = (x1 + x2) / 2;
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
  svg.append(path);
}

function drawLinks(map) {
  const svg = map.querySelector("svg");
  if (!svg) return;
  svg.replaceChildren();
  const box = map.getBoundingClientRect();
  map.querySelectorAll(".branch").forEach((branch) => {
    const name = branch.querySelector(".section");
    link(svg, box, map.querySelector(".root"), name);
    branch.querySelectorAll(".node").forEach((node) => link(svg, box, name, node));
  });
}

function node(topic, state, active, onSelect) {
  return h("button", {
    type: "button", class: `node ${state}${active ? " active" : ""}`, "aria-pressed": String(active), "data-topic": topic.id, onclick: () => onSelect(topic),
  },
  h("span", { class: "name" }, topic.title),
  h("span", { class: "meta" }, `${clock(topic.segments[0][0])}, ${LABELS[state]}`),
  SPOKEN[topic.slides.status] && h("span", { class: "spoken" }, SPOKEN[topic.slides.status]));
}

export function drawMap(map, data, status, current, onSelect) {
  const focused = map.contains(document.activeElement) ? document.activeElement.dataset.topic : null;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  map.replaceChildren(svg, h("div", { class: "root" }, data.title), h("div", { class: "branches" },
    data.map.sections.map((s) => h("div", { class: "branch" }, h("h2", { class: "section" }, s.title),
      h("div", { class: "nodes" }, s.topics.map((t) => node(t, status(t), t === current, onSelect)))))));
  if (focused) map.querySelector(`[data-topic="${CSS.escape(focused)}"]`)?.focus();
  if (!watched.has(map)) {
    const observer = new ResizeObserver(() => drawLinks(map));
    observer.observe(map);
    watched.set(map, observer);
  }
  requestAnimationFrame(() => drawLinks(map));
}
