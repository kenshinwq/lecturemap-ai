// The plan until the exam: one dot is one topic, the line leads to the exam.
import * as api from "./api.js";
import { h, icon, plural } from "./dom.js";
import { average, MS_PER_DAY } from "./memory.js";
import { fold } from "./progress.js";
import { lessonLink, perDay } from "./shell.js";
import { level, percent, reason, schedule } from "./study.js";

const WAVE_MS = 45; // the path to the exam is drawn day by day
const date = (day) => new Date(day * MS_PER_DAY);
const weekday = (day) => date(day).toLocaleDateString("ru", { weekday: "short" });
const iso = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const topicsWord = (n) => `${n} ${plural(n, "тема", "темы", "тем")}`;

function timeline(course, days, today, fresh) {
  const room = innerWidth < 560 ? 7 : 11;
  const shown = days.length > room + 1 ? days.slice(0, room) : days;
  const hidden = days.length - shown.length;
  const dots = (colours) => {
    const { shown: few, hidden: rest } = fold(colours);
    return h("div", { class: "dots" }, rest > 0 && h("small", {}, `+${rest}`), few.map((c) => h("i", { class: c })));
  };
  const column = (day, i) => h("div", { class: i ? "day" : "day now" },
    dots(i ? day.chosen.map(() => "") : today.map(({ topic }) => (topic.doneToday ? "done" : level(topic, course.now)))),
    h("div", { class: "tick" }), h("b", {}, String(date(day.at).getDate())), h("small", {}, i ? weekday(day.at) : "Сегодня"));
  const el = h("div", { class: fresh ? "window days arrives" : "window days", role: "img", "aria-label": `План на ${days.length} ${plural(days.length, "день", "дня", "дней")}` },
    shown.map(column),
    hidden > 0 && h("div", { class: "day gap" }, h("div", { class: "tick" }), h("b", {}, `+${hidden}`), h("small", {}, plural(hidden, "день", "дня", "дней"))),
    course.date && h("div", { class: "day end" }, h("div", { class: "dots" }, "Экзамен"), h("div", { class: "tick" }), h("b", {}, String(date(course.exam).getDate())), h("small", {}, weekday(course.exam))));
  [...el.children].forEach((column, i) => column.style.setProperty("--wave", `${i * WAVE_MS}ms`));
  el.style.gridTemplateColumns = `minmax(0, 1.5fr) repeat(${shown.length - 1 + Number(hidden > 0)}, minmax(0, 1fr))${course.date ? " minmax(0, 2fr)" : ""}`;
  return el;
}

function examDate(course, { example, reload }) {
  const problem = h("span", { class: "status", role: "alert" });
  const input = h("input", {
    type: "date", min: iso(new Date()), max: iso(new Date(Date.now() + 364 * MS_PER_DAY)), disabled: example, value: course.date || "",
    onchange: async () => {
      problem.textContent = "";
      try { await api.setExam(course.title, input.value || null); reload(); }
      catch (e) { problem.textContent = e.message; }
    },
  });
  return h("label", { class: "exam-date" }, h("span", {}, "Дата экзамена"), input, problem);
}

export function today(course, page) {
  const root = h("div", { class: "page" });
  let fresh = true;

  function draw() {
    const amount = perDay.get();
    const { days, topics } = schedule(course, amount);
    const done = course.topics.filter((t) => t.doneToday);
    const next = (days[0]?.chosen || []).map((id) => course.topics.find((t) => t.id === id)).filter((t) => !t.doneToday);
    const list = [...next.map((topic) => ({ topic })), ...done.map((topic) => ({ topic }))];
    const planned = new Set(days.flatMap((d) => d.chosen));
    const left = course.topics.filter((t) => !t.state && !planned.has(t.id)).length;
    const change = (step) => () => { perDay.set(amount + step); draw(); };
    const title = next.length ? `Сегодня ${topicsWord(next.length)}.` : done.length ? "На сегодня всё." : "Сегодня можно отдохнуть.";
    const item = ({ topic }) => h("li", {}, h("a", { class: `item ${topic.doneToday ? "done" : level(topic, course.now)}`, href: lessonLink(topic, page.example) },
      topic.doneToday ? icon("check") : h("i", {}), h("b", {}, topic.title), h("span", {}, topic.lecture.title), h("span", { class: "reason" }, topic.doneToday ? "Повторил сегодня" : reason(topic, course.now))));
    root.replaceChildren(
      h("header", { class: "page-head" },
        h("h1", { class: "big" }, course.left !== null && h("span", {}, course.left ? `До экзамена ${course.left} ${plural(course.left, "день", "дня", "дней")}. ` : "Экзамен сегодня. "), h("span", {}, title)),
        examDate(course, page)),
      timeline(course, days, list, fresh),
      h("section", { class: "plan" },
        h("div", {},
          h("h2", {}, `По плану вспомнишь ${percent(average(topics, course.exam))}`),
          h("p", {}, `${course.date ? "Это прогноз на день экзамена" : "Это прогноз через две недели"}. Если не повторять, останется ${percent(average(course.topics, course.exam))}. `, h("a", { href: `#/memory${page.example ? "/example" : ""}` }, "Как это посчитано")),
          left > 0 && h("p", {}, h("b", {}, `${topicsWord(left)} не ${plural(left, "успевает", "успевают", "успевают")} попасть в план. `), "Добавь темы на каждый день, и прогноз вырастет."),
          h("div", { class: "stepper", role: "group", "aria-label": "Тем в день" }, h("button", { type: "button", "aria-label": "Меньше", disabled: amount <= 1, onclick: change(-1) }, "−"), h("span", { role: "status" }, `${topicsWord(amount)} в день`), h("button", { type: "button", "aria-label": "Больше", disabled: amount >= 12, onclick: change(1) }, "+")),
          next.length > 0 && h("a", { class: "button", href: lessonLink(next[0], page.example) }, "Начать повторение")),
        list.length > 0 && h("ul", { class: "list" }, list.map(item))));
    fresh = false;
  }
  draw();
  return { el: root };
}
