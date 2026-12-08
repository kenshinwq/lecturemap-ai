import { h, icon } from "./dom.js";

// The stage names come from the Step Functions pipeline.
const STAGES = [
  ["upload", "Получаем запись"],
  ["split", "Делим её на части"],
  ["speech", "Распознаём речь"],
  ["topics", "Находим темы"],
  ["merge", "Строим карту и сверяем со слайдами"],
  ["lessons", "Пишем уроки и тесты"],
];

export function waiting() {
  const rows = STAGES.map(([, text]) => h("li", {}, h("span", { class: "dot" }, icon("check")), text));
  const live = h("p", { class: "sr", role: "status" });
  let last = -1;

  function update({ status, stage }) {
    const now = status === "UPLOADING" ? 0 : Math.max(1, STAGES.findIndex(([key]) => key === stage));
    if (now === last) return;
    last = now;
    live.textContent = STAGES[now][1];
    rows.forEach((row, i) => { row.className = i < now ? "done" : i === now ? "now" : ""; });
  }

  return {
    update,
    el: h("section", { class: "waiting" }, h("h1", {}, "Слушаем лекцию"),
      h("p", {}, "Обычно это до пяти минут. Страницу можно закрыть: лекция останется в «Моих лекциях»."),
      h("ol", { class: "stages" }, rows), live),
  };
}
