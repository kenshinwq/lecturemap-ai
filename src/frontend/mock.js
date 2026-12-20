// A mock exam: questions from all lectures of a subject, no hints until the end, then the mistakes one by one.
import * as api from "./api.js";
import { h, plural } from "./dom.js";
import { colour, expected } from "./knowledge.js";
import { MS_PER_DAY } from "./memory.js";
import { compare } from "./progress.js";
import { examItems, listOf, reviewsOf, runQuiz, score } from "./quiz.js";
import { lessonLink } from "./shell.js";

const QUESTIONS = 20;
const VERDICT = {
  inside: "Результат совпал с прогнозом, значит, ему можно верить.",
  below: "Результат хуже прогноза. Верь результату: темы с ошибками уже вернулись в план.",
  above: "Результат лучше прогноза. Ты знаешь больше, чем сайт успел проверить.",
};

/** Topics that were never checked give no forecast, only a guess. */
const meaning = (items, share, forecast) => {
  if (items.filter(({ topic }) => !topic.state).length * 2 > items.length) return "Больше половины этих тем сайт раньше не проверял, поэтому прогноза ещё не было. Теперь он появился.";
  const [from, to] = [forecast.low, forecast.high].map((p) => Math.round(p * items.length));
  return `Сайт ждал от ${from} до ${to} верных ответов. ${VERDICT[compare(share, forecast)]}`;
};

/** The example has an invented student, so the questions come from the example lecture and nothing is saved. */
async function gather(course, example) {
  const lectures = example ? [await api.demo()] : await Promise.all(course.lectures.filter((l) => l.topics.length).map((l) => api.get(l.lecture_id)));
  const lessons = lectures.flatMap((l) => l.map.sections.flatMap((s) => s.topics).map((t) => ({ ...t, ref: `${l.lecture_id}/${t.id}` })));
  if (example) return lessons.map((t) => ({ ...t, topicId: t.id, lecture: { title: lectures[0].title }, reviews: [], state: null }));
  const quiz = new Map(lessons.map((t) => [t.ref, t.quiz]));
  return course.topics.map((t) => ({ ...t, quiz: quiz.get(t.ref) || [] }));
}

async function save(course, answers, forecast) {
  const at = Date.now() / MS_PER_DAY;
  const reviews = reviewsOf(answers);
  const lectures = [...new Set(reviews.map(({ topic }) => topic.lecture.lecture_id))];
  await Promise.all([
    api.saveMock(course.title, { right: score(answers), total: reviews.reduce((n, r) => n + r.total, 0), forecast }),
    ...lectures.map((id) => {
      const own = reviews.filter(({ topic }) => topic.lecture.lecture_id === id);
      const colours = Object.fromEntries(own.map(({ topic, ...r }) => [topic.topicId, colour([...topic.reviews, { at, ...r }])]));
      return api.saveProgress(id, colours, own.map(({ topic, ...r }) => ({ topic: topic.topicId, ...r })));
    }),
  ]);
}

const mistake = (example) => ({ topic, quiz, chosen }) => h("li", {}, h("h3", {}, quiz.question),
  h("p", {}, "Ты ответил: ", quiz.options[chosen]), h("p", {}, h("b", {}, "Верно: "), quiz.options[quiz.answer]),
  quiz.why && h("p", { class: "note" }, quiz.why), h("a", { href: example ? `#/demo/${topic.topicId}` : lessonLink(topic, false) }, `Открыть урок «${topic.title}»`));

/** Returns the page of the exam. Throws when the questions cannot be loaded. */
export async function mock(course, { example, onClose, onExit }) {
  const items = examItems(await gather(course, example), QUESTIONS);
  if (!items.length) throw new Error("В лекциях этого предмета пока нет вопросов.");
  const forecast = expected(items.map((i) => i.topic), course.now);

  const exit = h("button", { type: "button", class: "link", onclick: onExit }, "Выйти без результата");

  function result(answers) {
    exit.remove();
    const right = score(answers);
    const wrong = answers.filter((a) => !a.right);
    const status = h("p", { class: "status", role: "status" });
    if (!example) save(course, answers, Math.round(forecast.mean * 100)).catch((e) => { status.textContent = `Результат не сохранён. ${e.message}`; });
    return h("article", { class: "lesson mock" }, h("h2", { tabindex: "-1" }, `Пробный экзамен: ${example ? "пример" : course.title}`),
      h("p", { class: "mock-score" }, `${right} из ${answers.length}`),
      h("p", { class: "feedback" }, example ? "Вопросы взяты из примера лекции, результат не сохраняется. В своём предмете сайт сравнит его с прогнозом."
        : meaning(items, { right, total: answers.length }, forecast)), status,
      h("div", { class: "actions" }, h("button", { type: "button", class: "button", onclick: onClose }, "К сессии")),
      wrong.length > 0 && h("section", { class: "mistakes" }, h("h2", {}, `${wrong.length} ${plural(wrong.length, "ошибка", "ошибки", "ошибок")}`), h("ol", {}, wrong.map(mistake(example)))));
  }
  return h("div", { class: "mock-room" }, exit, runQuiz(listOf(items), { named: false, silent: true, result }));
}
