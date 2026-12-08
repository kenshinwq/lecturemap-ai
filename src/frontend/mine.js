// The student's own lectures, newest first.
import * as api from "./api.js";
import * as auth from "./auth.js";
import { h } from "./dom.js";

const POLL_MS = 5000;
const STATES = { UPLOADING: "Загружается", PROCESSING: "Разбираем лекцию", FAILED: "Не удалось разобрать" };
const day = (seconds) => new Date(seconds * 1000).toLocaleDateString("ru", { day: "numeric", month: "long" });

function state({ status, topics, understood }) {
  if (status !== "COMPLETED") return STATES[status] || "";
  if (!topics) return "Готова";
  return understood ? `Понято ${understood} из ${topics}` : `Тем: ${topics}`;
}

function row(item) {
  const bar = h("i", {});
  bar.style.transform = `scaleX(${item.topics ? Math.min(1, item.understood / item.topics) : 0})`;
  return h("li", {}, h("a", { class: "mine-row", href: `#/l/${item.lecture_id}` },
    h("b", {}, item.title), h("span", { class: "mine-state" }, state(item)),
    h("time", { datetime: new Date(item.created_at * 1000).toISOString() }, day(item.created_at)),
    item.understood > 0 && h("span", { class: "bar", "aria-hidden": "true" }, bar)));
}

const empty = () => h("p", { class: "mine-empty" }, "Здесь появятся твои лекции. Загрузи первую запись, карта будет готова примерно через пять минут.");

export function mine() {
  const list = h("div", { class: "mine-list", "aria-live": "polite" }, h("p", { class: "note" }, "Загружаем список"));
  let gone = false;
  let timer = 0;
  let last = "";

  async function load() {
    let lectures;
    try { ({ lectures } = await api.mine()); }
    catch (e) {
      if (!gone && !last) list.replaceChildren(h("p", { class: "status" }, e.message), h("button", { type: "button", class: "button quiet", onclick: load }, "Попробовать снова"));
      else if (!gone) timer = setTimeout(load, POLL_MS);
      return;
    }
    if (gone) return;
    const now = JSON.stringify(lectures);
    if (now !== last) list.replaceChildren(lectures.length ? h("ul", {}, lectures.map(row)) : empty()); // keeps the focus when nothing changed
    last = now;
    if (lectures.some((l) => ["UPLOADING", "PROCESSING"].includes(l.status))) timer = setTimeout(load, POLL_MS);
  }
  load();

  return {
    leave() { gone = true; clearTimeout(timer); },
    el: h("div", { class: "mine" },
      h("header", { class: "lecture-top" }, h("div", {}, h("h1", {}, "Мои лекции"),
        h("p", { class: "who" }, auth.email(), h("button", { type: "button", class: "link", onclick: auth.signOut }, "Выйти"))),
      h("div", { class: "actions" }, h("a", { class: "button", href: "#/upload" }, "Загрузить лекцию"))),
      list),
  };
}
