// Multiple choice questions, one at a time. The explanation appears right after the answer.
import { h, icon } from "./dom.js";

const RIGHT = { true: "Верно", false: "Неверно" };

function question({ topic, quiz }, number, total, named, onNext) {
  const after = h("div", { class: "why", role: "status" });
  const options = quiz.options.map((text, i) => h("button", { type: "button", class: "option", onclick: () => pick(i) }, h("span", {}, text)));
  function pick(chosen) {
    const right = chosen === quiz.answer;
    options.forEach((el, i) => {
      el.disabled = true;
      if (i !== quiz.answer && i !== chosen) return;
      el.classList.add(i === quiz.answer ? "yes" : "no");
      el.append(icon(i === quiz.answer ? "check" : "cross"), h("span", { class: "sr" }, i === quiz.answer ? "Правильный ответ" : "Твой ответ, неверно"));
    });
    const next = h("button", { type: "button", class: "button", onclick: () => onNext({ topic, right }) }, number === total ? "Результат" : "Следующий вопрос");
    after.append(h("p", {}, h("b", {}, RIGHT[right]), quiz.why && `. ${quiz.why}`), next);
    next.focus({ preventScroll: true });
    after.scrollIntoView({ block: "nearest" });
  }
  const bar = h("i", {});
  bar.style.transform = `scaleX(${number / total})`;
  return h("article", { class: "lesson quiz" },
    h("div", { class: "quiz-top" }, h("p", {}, `Вопрос ${number} из ${total}`, named && `, ${topic.title}`), h("div", { class: "bar" }, bar)),
    h("h2", { tabindex: "-1" }, quiz.question), h("div", { class: "options" }, options), after);
}

export function runQuiz(items, { named = false, result }) {
  const root = h("div", {});
  let answers = [];
  function step() {
    const node = answers.length < items.length
      ? question(items[answers.length], answers.length + 1, items.length, named, (a) => { answers = [...answers, a]; step(); })
      : result(answers);
    root.replaceChildren(node);
    const heading = node.querySelector("h2");
    if (root.isConnected) { heading?.focus({ preventScroll: true }); root.closest("dialog")?.scrollTo(0, 0); }
  }
  step();
  return root;
}

export const score = (answers) => answers.filter((a) => a.right).length;
export const scoreText = (n, total) => `Верных ответов: ${n} из ${total}`;

const shuffled = (list) => list.map((value) => [Math.random(), value]).sort(([a], [b]) => a - b).map(([, value]) => value);

// The exam covers as many topics as possible before it asks about one of them twice.
export function examItems(topics, count) {
  const rounds = shuffled(topics.filter((t) => t.quiz?.length)).map((topic) => shuffled(topic.quiz).map((quiz) => ({ topic, quiz })));
  const deepest = Math.max(0, ...rounds.map((r) => r.length));
  return Array.from({ length: deepest }, (_, i) => rounds.map((r) => r[i]).filter(Boolean)).flat().slice(0, count);
}

export function examResult(answers, { onTopic, onAgain, onClose }) {
  const n = score(answers);
  const level = n === answers.length ? "green" : n * 2 >= answers.length ? "yellow" : "red";
  const weak = [...new Set(answers.filter((a) => !a.right).map((a) => a.topic))];
  return h("article", { class: "lesson" }, h("h2", { tabindex: "-1" }, "Тест по лекции"),
    h("p", { class: `verdict ${level}`, role: "status" }, h("span", {}, `${n} из ${answers.length}`)),
    weak.length ? h("section", { class: "weak" }, h("h3", {}, "Повтори эти темы"),
      weak.map((t) => h("button", { type: "button", class: "row", onclick: () => onTopic(t) }, h("span", { class: "row-name" }, t.title))))
      : h("p", { class: "feedback" }, "Все ответы верные."),
    h("div", { class: "foot actions" }, h("button", { type: "button", class: "button", onclick: onAgain }, "Новый тест"),
      h("button", { type: "button", class: "button quiet", onclick: onClose }, "К карте")));
}
