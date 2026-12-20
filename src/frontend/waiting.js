import { h, icon } from "./dom.js";
import { voiceStar } from "./voice.js";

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
  const star = voiceStar();
  star.follow(() => 0.22 + 0.12 * Math.sin(performance.now() / 900)); // quiet breathing while the server works
  star.light(0);
  let last = -1;

  function update({ status, stage }) {
    const now = status === "UPLOADING" ? 0 : Math.max(1, STAGES.findIndex(([key]) => key === stage));
    if (now === last) return;
    last = now;
    star.light((now + 1) / STAGES.length);
    live.textContent = STAGES[now][1];
    rows.forEach((row, i) => { row.className = i < now ? "done" : i === now ? "now" : ""; });
  }

  return {
    update,
    stop: star.stop,
    el: h("section", { class: "waiting" }, h("div", {}, h("h1", {}, "Слушаем лекцию"),
      h("p", {}, "Обычно это до пяти минут. Страницу можно закрыть: лекция появится в разделе «Лекции»."),
      h("ol", { class: "stages" }, rows), live), h("div", { class: "window" }, star.el)),
  };
}
