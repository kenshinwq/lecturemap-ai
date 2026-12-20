// The same topics as plain text, grouped by section.
import { clock, h } from "./dom.js";
import { spoken } from "./player.js";

const LABELS = { green: "подтверждено", yellow: "не закреплено", red: "пробел", none: "" };

export function createOutline(data, onSelect, onHover) {
  const rows = new Map();
  const order = data.map.sections.flatMap((s) => s.topics).sort((a, b) => a.segments[0][0] - b.segments[0][0]);
  const row = (topic) => {
    const state = h("span", { class: "state" });
    const el = h("button", {
      type: "button", class: data.map.has_slides && spoken(topic) ? "row aloud" : "row", onclick: () => onSelect(topic),
      onpointerenter: () => onHover(topic, true), onpointerleave: () => onHover(topic, false),
    }, h("i", { class: "dot" }), h("span", { class: "row-num", "aria-hidden": "true" }, String(order.indexOf(topic) + 1)), h("span", { class: "row-name" }, topic.title), state, h("span", { class: "row-time" }, clock(topic.segments[0][0])));
    rows.set(topic, { el, state });
    return el;
  };
  return {
    el: h("div", { class: "outline" }, data.map.sections.map((s) => h("section", {}, h("h2", {}, s.title), s.topics.map(row)))),
    update(status) {
      rows.forEach(({ el, state }, topic) => {
        const value = status(topic);
        el.classList.remove("green", "yellow", "red");
        if (value !== "none") el.classList.add(value);
        state.textContent = LABELS[value];
      });
    },
  };
}
