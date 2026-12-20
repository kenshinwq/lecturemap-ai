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
  return understood ? `Подтверждено ${understood} из ${topics}` : `Тем: ${topics}`;
}

/** The subject of a lecture: a button that turns into a field. */
function subject(item, onSaved) {
  const box = h("div", { class: "mine-subject" });
  const show = (text) => box.replaceChildren(h("button", { type: "button", class: "link", "aria-label": `Предмет: ${text}. Изменить`, onclick: edit }, text));
  function edit() {
    const input = h("input", { value: item.course || "", maxlength: "80", required: true, "aria-label": "Предмет", list: "subjects" });
    const problem = h("span", { class: "status", role: "alert" });
    box.replaceChildren(h("form", { onsubmit: async (e) => {
      e.preventDefault();
      if (!input.value.trim()) return;
      try { await api.setCourse(item.lecture_id, input.value.trim()); onSaved(); }
      catch (error) { problem.textContent = error.message; }
    } }, input, h("button", { class: "button quiet" }, "Сохранить"), problem));
    input.focus();
    input.select();
  }
  show(item.course || "Мои лекции");
  return box;
}

/** Deleting asks once more in the same place: it cannot be undone. */
function remover(item, onSaved) {
  const box = h("div", { class: "mine-remove" });
  const ask = () => h("button", { type: "button", class: "link", "aria-label": `Удалить лекцию «${item.title}»`, onclick: confirm }, "Удалить");
  function confirm() {
    const problem = h("span", { class: "status", role: "alert" });
    const yes = h("button", { type: "button", class: "button danger", onclick: async () => {
      yes.disabled = true;
      try { await api.remove(item.lecture_id); onSaved(); }
      catch (error) { problem.textContent = error.message; yes.disabled = false; }
    } }, "Удалить навсегда");
    const no = h("button", { type: "button", class: "button quiet", onclick: () => { box.replaceChildren(ask()); box.firstChild.focus(); } }, "Оставить");
    box.replaceChildren(h("span", {}, "Запись, карта и ответы исчезнут."), yes, no, problem);
    no.focus();
  }
  box.append(ask());
  return box;
}

function row(item, onSaved) {
  const bar = h("i", {});
  bar.style.transform = `scaleX(${item.topics ? Math.min(1, item.understood / item.topics) : 0})`;
  return h("li", {}, h("a", { class: "mine-row", href: `#/l/${item.lecture_id}` },
    h("b", {}, item.title), h("span", { class: "mine-state" }, state(item)),
    h("time", { datetime: new Date(item.created_at * 1000).toISOString() }, day(item.created_at)),
    item.understood > 0 && h("span", { class: "bar", "aria-hidden": "true" }, bar)), h("div", { class: "mine-tools" }, subject(item, onSaved), item.status !== "PROCESSING" && remover(item, onSaved)));
}

const empty = () => h("p", { class: "mine-empty" }, "Здесь появятся твои лекции. Загрузи первую запись, карта будет готова примерно через пять минут.");

export function mine() {
  const list = h("div", { class: "mine-list", "aria-live": "polite" }, h("div", { class: "skeleton rows", role: "status" }, h("span", { class: "sr" }, "Загружаем список"), h("i", {}), h("i", {}), h("i", {})));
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
    if (now !== last) list.replaceChildren(...(lectures.length ? [h("ul", {}, lectures.map((item) => row(item, load))), h("datalist", { id: "subjects" }, [...new Set(lectures.map((l) => l.course).filter(Boolean))].map((value) => h("option", { value })))] : [empty()])); // keeps the focus when nothing changed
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
