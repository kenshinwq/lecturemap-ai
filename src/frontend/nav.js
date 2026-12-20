// The menu. One line slides under the current section instead of jumping.
import * as auth from "./auth.js";
import { h } from "./dom.js";

const STUDY = [["today", "Сегодня"], ["session", "Сессия"], ["course", "Курс"], ["memory", "Память"], ["exam", "Устный"]];
const LINE_WIDTH = 100; // as in base.css: a wide line stays exact on screens scaled to 125%
const bar = document.getElementById("nav");
const line = h("i", { class: "nav-line", "aria-hidden": "true" });
let links = [];

function move(instant) {
  const current = links.find((a) => a.hasAttribute("aria-current"));
  line.classList.toggle("instant", instant || line.style.opacity !== "1"); // it must not fly in from the edge
  line.style.opacity = current ? "1" : "0";
  if (current) line.style.transform = `translate(${current.offsetLeft}px, ${current.offsetTop + current.offsetHeight - 2}px) scaleX(${current.offsetWidth / LINE_WIDTH})`;
}

export function paintNav(page) {
  const menu = [...STUDY, ...(auth.email() ? [["me", "Лекции"]] : [["demo", "Пример"], ...(auth.ready ? [["login", "Войти"]] : [])])];
  const same = links.length === menu.length && menu.every(([key], i) => links[i].hash === `#/${key}`);
  if (!same) {
    links = menu.map(([key, text]) => h("a", { href: `#/${key}` }, text));
    bar.replaceChildren(...links, line);
  }
  links.forEach((a) => { if (a.hash === `#/${page}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  move(!same);
}

new ResizeObserver(() => move(true)).observe(bar);
document.fonts?.ready.then(() => move(true));
