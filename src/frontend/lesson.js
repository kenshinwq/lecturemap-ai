import * as api from "./api.js";
import { clock, h } from "./dom.js";

const RESULT = { green: "Тема понята", yellow: "Понято частично", red: "Здесь пробел" };
const block = (title, text) => text && h("section", {}, h("h3", {}, title), h("p", {}, text));

function slideNote({ status, page, quote }) {
  if (status === "mentioned") return h("p", { class: "spoken" }, `На слайде ${page} только «${quote}», объяснение прозвучало в лекции`);
  if (status === "not_found") return h("p", { class: "spoken" }, "Не найдено на слайдах, прозвучало только в лекции");
  return status === "found" ? h("p", { class: "note" }, quote ? `Есть на слайде ${page}: «${quote.slice(0, 160)}»` : `Есть на слайде ${page}`) : null;
}

// Used in the demo and whenever the AI is unavailable.
function selfCheck(topic, onDone, reason) {
  const boxes = topic.key_points.map((text) => ({ text, input: h("input", { type: "checkbox" }) }));
  return h("div", { class: "self" }, reason && h("p", { class: "note" }, reason),
    h("h3", {}, "Отметь, что было в твоём ответе"),
    boxes.map(({ text, input }) => h("label", {}, input, h("span", {}, text))),
    h("button", {
      type: "button", class: "button",
      onclick: () => {
        const points = boxes.map(({ text, input }) => ({ text, covered: input.checked }));
        const n = points.filter((p) => p.covered).length;
        onDone({ points, feedback: "", status: n === points.length ? "green" : n ? "yellow" : "red" });
      },
    }, "Оценить ответ"));
}

export function lesson({ lecture, topic, play, onGrade, onNext, hasNext }) {
  const root = h("article", { class: "lesson" });
  const heading = () => h("h2", {}, topic.title);
  const listen = () => play && h("div", { class: "actions" }, topic.segments.map((s) =>
    h("button", { type: "button", class: "button quiet", onclick: () => play(s) }, `Послушать с ${clock(s[0])}`)));

  function read() {
    root.replaceChildren(heading(), slideNote(topic.slides) ?? "", listen() ?? "",
      ...[block("Простыми словами", topic.explanation), block("Пример", topic.example), block("Частая ошибка", topic.common_mistake)].filter(Boolean),
      h("button", { type: "button", class: "button", onclick: check }, "Объяснить своими словами"));
  }

  function result(grade) {
    onGrade(grade.status);
    root.replaceChildren(heading(), h("p", { class: `verdict ${grade.status}`, role: "status" }, RESULT[grade.status]),
      grade.feedback ? h("p", {}, grade.feedback) : "",
      h("ul", { class: "points" }, grade.points.map((p) => h("li", { class: p.covered ? "yes" : "no" },
        h("b", {}, p.covered ? "Есть: " : "Упущено: "), p.text))),
      grade.status === "green" ? "" : listen() ?? "",
      h("div", { class: "actions" },
        grade.status !== "green" && h("button", { type: "button", class: "button", onclick: read }, "Повторить тему"),
        hasNext() && h("button", { type: "button", class: grade.status === "green" ? "button" : "button quiet", onclick: onNext }, "Следующая тема")));
  }

  function check() {
    const text = h("textarea", { rows: 6, maxlength: "1500", required: true, "aria-label": "Твоё объяснение" });
    const submit = h("button", { type: "submit", class: "button" }, "Проверить ответ");
    const form = h("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        if (!text.value.trim()) return text.focus();
        if (lecture.demo) return selfMode("В примере нет AI-проверки, сверь ответ сам.");
        submit.disabled = true;
        submit.textContent = "Проверяем";
        try { result(await api.answer(lecture.lecture_id, topic.id, text.value)); }
        catch (error) { selfMode(error.message); }
      },
    }, h("p", {}, "Представь, что объясняешь другу, который пропустил лекцию. Хватит двух-трёх предложений."),
    text, h("div", { class: "actions" }, submit, h("button", { type: "button", class: "button quiet", onclick: read }, "Вернуться к объяснению")));
    const selfMode = (reason) => {
      text.readOnly = true;
      form.querySelector(".actions").remove();
      form.append(selfCheck(topic, result, reason));
    };
    root.replaceChildren(heading(), form);
    text.focus();
  }

  read();
  return root;
}
