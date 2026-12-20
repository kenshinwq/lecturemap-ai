// The memory screen: the forecast, the curves, the formulas with the student's own numbers, and the experiment.
import { curves, lines, whatIf } from "./curves.js";
import { h, plural, reveal } from "./dom.js";
import { RESULT } from "./experiment-result.js";
import { SETUP } from "./experiment.js";
import { average, bayes, MS_PER_DAY, recall, replay, RULES } from "./memory.js";
import { perDay } from "./shell.js";
import { percent, schedule } from "./study.js";

const MAX_SKIP = 7;
const TRIAL = 100; // students in the run on the page
const num = (x, digits = 1) => x.toLocaleString("ru", { maximumFractionDigits: digits });
const daysWord = (n) => `${n} ${plural(n, "день", "дня", "дней")}`;
const WAYS = { cram: ["Зубрёжка", "всё в последние дни"], even: ["Поровну", "по кругу, каждый день"], plan: ["План LectureMap", "то, что нужнее сегодня"] };

const law = (title, formula, ...text) => h("section", { class: "law" }, h("h3", {}, title), h("p", { class: "formula" }, formula), ...text.map((t) => h("p", {}, t)));

function laws(topic, course) {
  const last = topic.reviews.at(-1);
  if (!last) return [law("Эту тему ты ещё не проверял", "P = 0", "Пока нет ни одного ответа, сайт не делает вид, что знает. Пройди тест, и появится кривая.")];
  const before = Math.max(RULES.prior, recall(replay(topic.reviews.slice(0, -1), course.pace), last.at));
  const after = bayes(before, last);
  const ago = course.now - last.at;
  const { state } = topic;
  const effect = whatIf(topic, course);
  return [
    law("Сколько осталось в памяти", [`P = ${num(state.known, 2)} · 2`, h("sup", {}, `−${num(ago)} / ${num(state.halfLife)}`), ` = ${percent(effect.now)}`],
      `Каждые ${num(state.halfLife)} дн. остаётся половина. Вовремя повторишь, и этот срок вырастет.`),
    law("Знаешь или угадал", `${percent(before)} → ${percent(after)}`,
      `В последний раз верно ${last.right} из ${last.total}. ${{ quiz: `Угадать ответ можно с шансом ${percent(RULES.guess.quiz)}`, self: "Ты оценил себя сам, поэтому сайт верит этому вполсилы" }[last.kind] || "Объяснение угадать почти нельзя"}, ошибиться случайно с шансом ${percent(RULES.slip)}. Теорема Байеса учитывает и то и другое.`),
    law("Что даст повтор сегодня", `${percent(effect.without)} → ${percent(effect.with)}`,
      `Столько ты вспомнишь ${course.date ? "на экзамене" : "через две недели"}. ${topic.holds ? `На теме держится ещё ${topic.holds}, поэтому её вес ${num(topic.weight, 2)}.` : "На теме ничего не держится, её вес 1."}`)];
}

function results(result) {
  const bar = (value, cls) => { const fill = h("i", { class: cls }); fill.style.width = percent(value.mean); return h("div", { class: "meter", title: `У большинства от ${percent(value.low)} до ${percent(value.high)}` }, fill, h("b", {}, percent(value.mean))); };
  return h("table", { class: "trial" }, h("caption", { class: "sr" }, "Сколько тем вспомнят виртуальные студенты"),
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Как готовились"), h("th", { scope: "col" }, "На экзамене"), h("th", { scope: "col" }, "Через две недели"))),
    h("tbody", {}, Object.entries(WAYS).map(([key, [name, how]]) => h("tr", { class: key },
      h("th", { scope: "row" }, name, h("small", {}, how)), h("td", {}, bar(result[key].exam, "exam")), h("td", {}, bar(result[key].later, "later"))))));
}

function research() {
  const table = h("div", { class: "held" }, results(RESULT));
  const cancel = reveal(table, () => table.classList.remove("held"));
  const status = h("p", { class: "note", role: "status" }, `Симуляция: ${num(SETUP.students)} виртуальных студентов, ${SETUP.topics} тем, ${daysWord(SETUP.days)}, ${SETUP.perDay} темы в день.`);
  let worker = null;
  const button = h("button", { type: "button", class: "button quiet", onclick: () => {
    button.disabled = true;
    status.textContent = "Считаю прямо в браузере";
    worker = new Worker(new URL("./experiment-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => { table.replaceChildren(results(data)); status.textContent = `Симуляция посчитана сейчас в твоём браузере: ${TRIAL} других виртуальных студентов.`; button.disabled = false; worker.terminate(); };
    worker.onerror = () => { status.textContent = "Браузер не смог запустить расчёт. Выше остался результат на тысяче студентов."; button.disabled = false; };
    worker.postMessage({ students: TRIAL, seed: Math.floor(Math.random() * 1e9) });
  } }, "Пересчитать на новых студентах");
  return { stop() { cancel(); worker?.terminate(); }, el: h("section", { class: "research" },
    h("div", { class: "research-text" }, h("h2", {}, "Зубрёжка помогает сдать. Помнить помогают повторения."),
      h("p", {}, "Мы проверили план на модели. На самом экзамене зубрёжка сильнее всех, зато через две недели от неё остаётся меньше всего. На экзамене план заметно лучше, чем учить всё поровну, а через две недели они почти равны."),
      h("p", { class: "note" }, "Это проверка формул, а не опыт на людях. Формулы взяты из работ Эббингауза, Корбетта и Андерсона (1994), Сеттлса и Мидера (2016), начальные числа для них выбрали мы."), button),
    h("div", {}, table, status)) };
}

function dataTable(course, model, full) {
  const points = Array.from({ length: full.days.length + 1 }, (_, i) => Math.min(course.exam, course.now + i));
  return h("details", { class: "numbers" }, h("summary", {}, "Показать числа таблицей"), h("table", {}, h("thead", {}, h("tr", {}, ["День", "По плану", "Без повторения"].map((t) => h("th", { scope: "col" }, t)))),
    h("tbody", {}, points.map((at) => h("tr", {}, h("th", { scope: "row" }, new Date(at * MS_PER_DAY).toLocaleDateString("ru", { day: "numeric", month: "long" })), h("td", {}, percent(model.plan(at))), h("td", {}, percent(model.rest(at))))))));
}

export function remember(course, { pace }) {
  const amount = perDay.get();
  const full = schedule(course, amount);
  const best = average(full.topics, course.exam);
  const chart = curves(course);
  const said = h("output", {});
  const formulas = h("div", { class: "laws", "aria-live": "polite" });
  const numbers = h("div", {});
  const study = research();
  // The first topic to show is the one with the richest history.
  let chosen = [...course.topics].sort((a, b) => b.reviews.length - a.reviews.length || b.holds - a.holds)[0];
  let skip = 0;

  function draw() {
    const now = skip ? schedule(course, amount, skip) : full;
    const model = lines(course, now);
    const value = average(now.topics, course.exam);
    chart.update({ model, chosen });
    said.textContent = skip ? `Пропустишь ${daysWord(skip)}: будет ${percent(value)} вместо ${percent(best)}` : "Без пропусков";
    formulas.replaceChildren(...laws(chosen, course));
    numbers.replaceChildren(dataTable(course, model, now));
  }
  const limit = Math.min(MAX_SKIP, full.days.length);
  const slider = h("input", { type: "range", min: "0", max: String(limit), step: "1", value: "0", oninput: (e) => { skip = Number(e.target.value); draw(); } });
  const picker = h("select", { onchange: (e) => { chosen = course.topics[Number(e.target.value)]; draw(); } }, course.topics.map((t, i) => h("option", { value: String(i), selected: t === chosen }, t.title)));
  draw();
  const speed = pace.enough ? `Ты забываешь ${pace.pace > 1.05 ? `медленнее среднего в ${num(pace.pace)} раза` : pace.pace < 0.95 ? `быстрее среднего в ${num(1 / pace.pace)} раза` : "со средней скоростью"}. Посчитано по повторным ответам: ${pace.based}.`
    : `Пока считаем по средней скорости забывания. После пяти повторных тестов сайт найдёт твою, сейчас их ${pace.based}.`;
  return {
    leave() { chart.stop(); study.stop(); },
    el: h("div", { class: "page" },
      h("header", { class: "page-head" }, h("h1", { class: "big" }, h("span", {}, `Сейчас ты помнишь ${percent(average(course.topics, course.now))}. `), h("span", {}, `По плану будет ${percent(best)}.`))),
      h("div", { class: "window memory" }, chart.el,
        h("div", { class: "controls" }, h("label", {}, h("span", {}, "А если пропустить дни?"), slider, said), h("label", {}, h("span", { class: "yellow-line" }, "Одна тема на графике"), picker))),
      h("p", { class: "key lines" }, h("span", { class: "plan" }, h("i", {}), "по плану"), h("span", { class: "rest" }, h("i", {}), "без повторения"), h("span", { class: "chosen" }, h("i", {}), "выбранная тема"), h("span", { class: "thin" }, h("i", {}), "остальные темы")),
      h("section", { class: "why-so" }, h("h2", {}, "Как это посчитано"), h("p", {}, speed), formulas), numbers, study.el),
  };
}
