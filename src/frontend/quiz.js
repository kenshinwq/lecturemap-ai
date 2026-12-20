// Multiple choice questions, one at a time. After an answer the explanation appears, in a mock exam only at the end.
import { flag, trusted } from "./flags.js";
import { h, icon } from "./dom.js";
import { fromBank, outcome, TEST } from "./knowledge.js";

const RIGHT = { true: "Верно", false: "Неверно" };
const shuffled = (list) => list.map((value) => [Math.random(), value]).sort(([a], [b]) => a - b).map(([, value]) => value);

/** Wrong questions do not count: the student reported them. */
const valid = (answers) => answers.filter((a) => !a.flagged);
export const score = (answers) => valid(answers).filter((a) => a.right).length;
export const scoreText = (answers) => `Верных ответов: ${score(answers)} из ${valid(answers).length}`;

/** A fixed list of questions. */
export const listOf = (items) => ({ next: (answers) => items[answers.length], total: items.length });

/** A test of one topic. It decides after every answer whether another question is needed. */
export function topicTest(topic, reviews) {
  const bank = fromBank(trusted(topic.quiz), reviews);
  const left = (answers) => bank.length - (answers.length - valid(answers).length);
  return {
    result: (answers) => outcome(score(answers), valid(answers).length, left(answers)),
    next(answers) { return this.result(answers) ? null : bank[answers.length] && { topic, quiz: bank[answers.length] }; },
    total: null,
  };
}

function question({ topic, quiz }, number, { total, named, silent, isLast }, onNext) {
  const after = h("div", { class: "why", role: "status" });
  const order = shuffled(quiz.options.map((_, i) => i)); // the place of the right answer must not be remembered
  const options = order.map((i) => h("button", { type: "button", class: "option", onclick: () => pick(i) }, h("span", {}, quiz.options[i])));
  function pick(chosen) {
    const answer = { topic, quiz, chosen, right: chosen === quiz.answer };
    if (silent) return onNext(answer);
    options.forEach((el, place) => {
      const i = order[place];
      el.disabled = true;
      if (i !== quiz.answer && i !== chosen) return;
      el.classList.add(i === quiz.answer ? "yes" : "no");
      el.append(icon(i === quiz.answer ? "check" : "cross"), h("span", { class: "sr" }, i === quiz.answer ? "Правильный ответ" : "Твой ответ, неверно"));
    });
    const next = h("button", { type: "button", class: "button", onclick: () => onNext(answer) }, isLast(answer) ? "Результат" : "Следующий вопрос");
    const wrong = h("button", { type: "button", class: "link", onclick: () => { flag(quiz); onNext({ ...answer, flagged: true }); } }, "В вопросе ошибка, не считать");
    after.append(h("p", {}, h("b", {}, RIGHT[answer.right]), quiz.why && `. ${quiz.why}`), h("div", { class: "actions" }, next, wrong));
    next.focus({ preventScroll: true });
    after.scrollIntoView({ block: "nearest" });
  }
  const bar = h("i", {});
  bar.style.transform = `scaleX(${Math.min(1, number / (total || TEST.max))})`;
  return h("article", { class: "lesson quiz" },
    h("div", { class: "quiz-top" }, h("p", {}, `Вопрос ${number}${total ? ` из ${total}` : ""}`, named && `, ${topic.title}`), h("div", { class: "bar" }, bar)),
    h("h2", { tabindex: "-1" }, quiz.question), h("div", { class: "options" }, options), after);
}

export function runQuiz(source, { named = false, silent = false, result }) {
  const root = h("div", {});
  let answers = [];
  function step() {
    const item = source.next(answers);
    const isLast = (answer) => !source.next([...answers, answer]);
    const node = item ? question(item, answers.length + 1, { total: source.total, named, silent, isLast }, (a) => { answers = [...answers, a]; step(); }) : result(answers);
    root.replaceChildren(node);
    if (root.isConnected) { node.querySelector("h2")?.focus({ preventScroll: true }); root.closest("dialog")?.scrollTo(0, 0); }
  }
  step();
  return root;
}

// The exam covers as many topics as possible before it asks about one of them twice.
export function examItems(topics, count) {
  const rounds = shuffled(topics.filter((t) => trusted(t.quiz).length)).map((topic) => shuffled(trusted(topic.quiz)).map((quiz) => ({ topic, quiz })));
  const deepest = Math.max(0, ...rounds.map((r) => r.length));
  return Array.from({ length: deepest }, (_, i) => rounds.map((r) => r[i]).filter(Boolean)).flat().slice(0, count);
}

/** One review for every topic in the test, with its own number of right answers. */
export const reviewsOf = (answers) => [...new Set(valid(answers).map((a) => a.topic))].map((topic) => {
  const own = valid(answers).filter((a) => a.topic === topic);
  return { topic, kind: "quiz", right: score(own), total: own.length };
});

export function examResult(answers, { onTopic, onAgain, onClose }) {
  const [n, total] = [score(answers), valid(answers).length];
  const level = n === total ? "green" : n * 2 >= total ? "yellow" : "red";
  const weak = [...new Set(valid(answers).filter((a) => !a.right).map((a) => a.topic))];
  return h("article", { class: "lesson" }, h("h2", { tabindex: "-1" }, "Тест по лекции"),
    h("p", { class: `verdict ${level}`, role: "status" }, h("span", {}, `${n} из ${total}`)),
    weak.length ? h("section", { class: "weak" }, h("h3", {}, "Повтори эти темы"),
      weak.map((t) => h("button", { type: "button", class: "row", onclick: () => onTopic(t) }, h("span", { class: "row-name" }, t.title))))
      : h("p", { class: "feedback" }, "Все ответы верные. Чтобы подтвердить тему, одного вопроса мало: открой её и пройди отдельный тест."),
    h("div", { class: "foot actions" }, h("button", { type: "button", class: "button", onclick: onAgain }, "Новый тест"),
      h("button", { type: "button", class: "button quiet", onclick: onClose }, "К карте")));
}
