// The switch "whole lecture / slides only": what the student loses by reading only the slides.
import { h, plural } from "./dom.js";
import { spoken } from "./player.js";

const topicsWord = (n) => `${n} ${plural(n, "тема", "темы", "тем")}`;

export function slideSwitch(topics, graph, { start = "all", onTouch } = {}) {
  const printed = topics.length - topics.filter(spoken).length;
  const text = h("p", { class: "count", role: "status" });
  const radios = new Map();
  const options = [["all", "Вся лекция"], ["slides", "Только слайды"]].map(([value, label]) => {
    const radio = h("input", { type: "radio", name: "layer", value, onchange: () => { onTouch?.(); set(value); } });
    radios.set(value, radio);
    return h("label", {}, radio, h("span", {}, label));
  });
  function set(value) {
    radios.get(value).checked = true;
    graph.slidesOnly(value === "slides");
    text.textContent = value === "slides" ? `Слайды объясняют ${printed} из ${topics.length}`
      : `${topicsWord(topics.length)}, из них ${topics.length - printed} объяснили только вслух`;
  }
  set(start);
  return { el: h("div", { class: "layers" }, h("div", { class: "switch", role: "radiogroup", "aria-label": "Слой карты" }, options), text), set };
}

export const legend = () => h("p", { class: "legend" }, h("span", {}, h("i", { class: "dot" }), "есть на слайдах"), h("span", { class: "aloud" }, h("i", { class: "dot" }), "только вслух"));
