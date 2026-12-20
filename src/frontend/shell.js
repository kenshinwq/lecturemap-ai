// What the study screens share: loading, the example, the choice of a subject.
import * as api from "./api.js";
import * as auth from "./auth.js";
import { h } from "./dom.js";
import { sample } from "./sample.js";
import { build, first } from "./study.js";

const CHOICE = "lecturemap:subject";
const PER_DAY = "lecturemap:per-day";
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private window */ } };
const kept = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

export const perDay = { get: () => Math.min(12, Math.max(1, Number(kept(PER_DAY)) || 4)), set: (n) => keep(PER_DAY, String(n)) };

export const openSubject = (title) => keep(CHOICE, title);

export const lessonLink = (topic, example) => (example ? "#/demo" : `#/l/${topic.lecture.lecture_id}/${topic.topicId}`);

const empty = () => h("section", { class: "message" }, h("h1", {}, "Здесь появится твой план"),
  h("p", {}, "Загрузи лекцию, и сайт посчитает, какие темы и когда повторять."),
  h("div", { class: "actions" }, h("a", { class: "button", href: "#/upload" }, "Загрузить лекцию"), h("a", { class: "button quiet", href: `${location.hash.split("/").slice(0, 2).join("/")}/example` }, "Посмотреть пример")));

/** draw(course, {example, reload}) returns {el, leave?}. With `all` it gets every subject at once, with `fixed` the example has one. */
export function studyPage(draw, wantExample, { all = false, fixed = false } = {}) {
  const example = wantExample || !auth.email();
  const root = h("div", { class: "page" }, h("div", { class: "skeleton", role: "status" }, h("span", { class: "sr" }, "Считаем план"), h("i", {}), h("i", {})));
  let gone = false;
  let inner = null;

  async function load() {
    const data = example ? sample() : await api.study();
    if (gone) return;
    const { courses, pace } = build(data);
    const usable = courses.filter((c) => c.topics.length);
    if (!usable.length) { root.replaceChildren(empty()); return; }
    if (example && fixed) render([usable[0]], usable[0], pace); // its questions come from one lecture
    else render(usable, usable.find((c) => c.title === kept(CHOICE)) || first(usable), pace);
  }

  function render(courses, course, pace) {
    inner?.leave?.();
    inner = draw(all ? courses : course, { example, reload: run, pace });
    const choice = !all && courses.length > 1 && h("label", { class: "subject" }, h("span", { class: "sr" }, "Предмет"),
      h("select", { onchange: (e) => { keep(CHOICE, e.target.value); render(courses, courses.find((c) => c.title === e.target.value), pace); } },
        courses.map((c) => h("option", { value: c.title, selected: c === course }, c.title))));
    const note = example && h("p", { class: "example-note" }, "Это пример с выдуманным студентом. ",
      auth.email() ? h("a", { href: "#/upload" }, "Загрузи свою лекцию") : h("a", { href: "#/login" }, "Войди, чтобы увидеть свой план"));
    root.replaceChildren(...[note, choice, inner.el].filter(Boolean));
  }
  const run = () => load().catch((e) => {
    if (!gone) root.replaceChildren(h("p", { class: "status" }, e.message), h("div", {}, h("button", { type: "button", class: "button quiet", onclick: run }, "Попробовать снова")));
  });
  run();
  return { el: root, leave() { gone = true; inner?.leave?.(); } };
}
