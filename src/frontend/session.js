// The session: every exam in one place, how ready the student is, what changed lately, and a mock exam.
import { h, plural } from "./dom.js";
import { MS_PER_DAY } from "./memory.js";
import { mock } from "./mock.js";
import { byStage, days, standing, week } from "./progress.js";
import { openSubject, perDay } from "./shell.js";
import { percent, schedule } from "./study.js";

const NAMES = { proven: "подтверждено", passed: "тест пройден один раз", gap: "пробел или мало ответов", new: "не проверено" };
const topicsWord = (n) => `${n} ${plural(n, "тема", "темы", "тем")}`;
const daysWord = (n) => `${n} ${plural(n, "день", "дня", "дней")}`;
const dayName = (day, options = { day: "numeric", month: "long" }) => new Date(day * MS_PER_DAY).toLocaleDateString("ru", options);
const suffix = (page) => (page.example ? "/example" : "");

const ADVICE = {
  late: ({ late }) => `${topicsWord(late)} не ${plural(late, "попадает", "попадают", "попадают")} в план. Добавь темы на день.`,
  gap: ({ counts }) => `Начни с пробелов, их ${counts.gap}.`,
  new: ({ counts }) => `Осталось проверить: ${topicsWord(counts.new)}.`,
  passed: ({ counts }) => `Осталось подтвердить: ${topicsWord(counts.passed)}.`,
  ready: () => "Всё подтверждено. Повторяй по плану, чтобы не забыть.",
};
const when = (course) => (course.left === null ? "Дата экзамена не указана" : `${dayName(course.exam)}, ${course.left ? `через ${daysWord(course.left)}` : "сегодня"}`);

function subject({ course, state }, page) {
  const dot = ({ topic, stage }) => h("i", { class: stage === "started" ? "gap" : stage, title: topic.title });
  return h("li", { class: "exam-row" },
    h("div", { class: "exam-name" }, h("h2", {}, course.title), h("p", {}, when(course))),
    h("div", { class: "exam-topics" }, h("div", { class: "stars", "aria-hidden": "true" }, byStage(course.topics).map(dot)),
      h("p", {}, h("b", {}, `Подтверждено ${state.counts.proven} из ${state.total}. `), ADVICE[state.advice](state))),
    h("dl", { class: "exam-numbers" }, h("div", {}, h("dt", {}, "Помнишь сейчас"), h("dd", {}, percent(state.now))), h("div", {}, h("dt", {}, course.date ? "На экзамене" : "Через две недели"), h("dd", {}, percent(state.exam)))),
    h("a", { class: "button white", href: `#/today${suffix(page)}`, onclick: () => openSubject(course.title) }, state.today ? `Сегодня ${topicsWord(state.today)}` : "Открыть план"));
}

function growth(topics, now) {
  const all = days(topics, now);
  const last = all.at(-1);
  const part = (name, n) => { const el = h("i", { class: name }); el.style.height = `${(n / topics.length) * 100}%`; return el; };
  const columns = all.map((d) => h("div", { class: "column", title: `${dayName(d.at)}: подтверждено ${d.proven}, тест пройден ${d.passed}` }, part("passed", d.passed), part("proven", d.proven)));
  const { gained, lost, checks, answers } = week(topics, now);
  const title = gained ? `За неделю подтверждено ${topicsWord(gained)}` : answers ? "За неделю новых подтверждённых тем нет" : "На этой неделе ты ещё не занимался";
  return h("section", { class: "growth" },
    h("div", { class: "growth-text" }, h("h2", {}, title),
      h("p", {}, `За семь дней ${checks} ${plural(checks, "проверка", "проверки", "проверок")} и ${answers} ${plural(answers, "ответ", "ответа", "ответов")}.`, lost > 0 && ` Ещё ${topicsWord(lost)} ${plural(lost, "потеряла", "потеряли", "потеряли")} подтверждение из-за ошибок, их нужно пройти снова.`),
      h("p", { class: "note" }, "Тема подтверждена, когда ты объяснил её сам или прошёл тест в два разных дня. Один удачный тест показывает только то, что ты помнишь её сегодня.")),
    h("figure", {}, h("figcaption", {}, `Сколько тем из ${topics.length} ты знаешь`),
      h("div", { class: "columns", role: "img", "aria-label": `Две недели назад подтверждено ${all[0].proven}, сегодня ${last.proven}` }, columns),
      h("div", { class: "columns-days" }, h("span", {}, dayName(all[0].at)), h("span", {}, "Сегодня")),
      h("p", { class: "key" }, h("span", { class: "proven" }, h("i", {}), `подтверждено ${last.proven}`), h("span", { class: "passed" }, h("i", {}), `тест пройден ${last.passed}`)),
      h("details", { class: "numbers" }, h("summary", {}, "Показать числа таблицей"), h("table", {}, h("thead", {}, h("tr", {}, ["День", "Подтверждено", "Тест пройден"].map((t) => h("th", { scope: "col" }, t)))),
        h("tbody", {}, all.map((d) => h("tr", {}, h("th", { scope: "row" }, dayName(d.at)), h("td", {}, String(d.proven)), h("td", {}, String(d.passed)))))))));
}

function mocks(rows, start, example) {
  return h("section", { class: "mocks" },
    h("div", { class: "growth-text" }, h("h2", {}, "Проверь прогноз пробным экзаменом"),
      h("p", {}, "Двадцать вопросов по всем лекциям предмета, подсказок нет до самого конца. Потом сайт сравнит результат со своим прогнозом, и станет видно, можно ли ему верить."),
      example && h("p", { class: "note" }, "В примере вопросы есть только по предмету «Базы данных», они взяты из лекции по SQL.")),
    h("ul", { class: "list" }, rows.map(({ course }, i) => {
      const last = course.mocks.at(-1);
      return h("li", { class: "mock-row" }, h("b", {}, course.title),
        h("span", {}, last ? `${dayName(last.at)}: верно ${percent(last.right / last.total)}, прогноз был ${last.forecast}%` : "Ещё не проходил"),
        (!example || i === 0) && h("button", { type: "button", class: "button quiet", onclick: () => start(course) }, last ? "Пройти ещё раз" : "Начать"));
    })));
}

export function session(courses, page) {
  const root = h("div", { class: "page" });
  const rows = [...courses].sort((a, b) => Number(!a.date) - Number(!b.date) || a.exam - b.exam)
    .map((course) => ({ course, state: standing(course, schedule(course, perDay.get())) }));
  const topics = courses.flatMap((c) => c.topics);
  const next = rows.find(({ course }) => course.left !== null);
  const mean = (key) => rows.reduce((sum, { state }) => sum + state[key] * state.total, 0) / topics.length;
  const busy = topicsWord(perDay.get() * rows.length);
  let gone = false;

  function overview() {
    root.replaceChildren(
      h("header", { class: "page-head" }, h("h1", { class: "big" },
        h("span", {}, next ? (next.course.left ? `До первого экзамена ${daysWord(next.course.left)}. ` : "Первый экзамен сегодня. ") : "Укажи даты экзаменов. "),
        h("span", {}, `Готовность ${percent(mean("now"))}, по плану ${percent(mean("exam"))}.`))),
      h("div", { class: "window session" }, h("ul", {}, rows.map((row) => subject(row, page)))),
      h("div", { class: "star-key" }, h("p", { class: "key" }, Object.entries(NAMES).map(([name, text]) => h("span", { class: name }, h("i", {}), text))),
        h("p", { class: "note" }, `Готовность это доля тем, которую ты вспомнишь. Прогноз верен, если повторять по плану, ${busy} в день${rows.length > 1 ? " по всем предметам вместе" : ""}. `, h("a", { href: `#/memory${suffix(page)}` }, "Как это посчитано"))),
      growth(topics, courses[0].now), mocks(rows, begin, page.example));
  }
  async function begin(course) {
    root.replaceChildren(h("p", { class: "status", role: "status" }, "Собираю вопросы"));
    scrollTo(0, 0);
    let node;
    try { node = await mock(course, { ...page, onClose: page.example ? overview : page.reload, onExit: overview }); }
    catch (e) { node = h("div", {}, h("p", { class: "status" }, e.message), h("button", { type: "button", class: "button quiet", onclick: overview }, "Назад")); }
    if (!gone) { root.replaceChildren(node); node.querySelector("h2")?.focus({ preventScroll: true }); }
  }
  overview();
  return { el: root, leave() { gone = true; } };
}
