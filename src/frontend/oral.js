// The oral exam: a ticket, a spoken answer, one follow-up question, then what was right and what was missed.
import { colour } from "./knowledge.js";
import { MS_PER_DAY } from "./memory.js";
import * as api from "./api.js";
import { clock, h, icon } from "./dom.js";
import { canRecord, record } from "./recorder.js";
import { lessonLink } from "./shell.js";
import { draw } from "./study.js";
import { voiceStar } from "./voice.js";

const LIMIT = 120; // seconds for one answer
const TITLES = { green: "Отлично, всё главное сказано.", yellow: "Часть сказана верно. Остальное повтори.", red: "Эту тему стоит повторить." };

const button = (text, onclick, quiet) => h("button", { type: "button", class: quiet ? "button quiet" : "button white", onclick }, text);
const side = (text) => h("p", { class: "side" }, text);
const listOf = (title, items) => items.length > 0 && h("div", {}, h("h2", {}, title), h("ul", {}, items.map((p) =>
  h("li", { class: p.covered ? "yes" : "no" }, icon(p.covered ? "check" : "cross"), h("span", {}, p.text, p.quote && h("small", {}, `Ты: «${p.quote}»`))))));

export function oral(course, { example }) {
  const root = h("section", { class: "oral" });
  const star = voiceStar();
  const time = h("p", { class: "clock", role: "timer" });
  let recording = null;
  let timer = 0;
  let gone = false;
  let topic = null;
  let demo = null;

  const show = (...nodes) => { root.replaceChildren(...nodes.flat().filter(Boolean)); scrollTo(0, 0); root.querySelector("h1")?.focus({ preventScroll: true }); };
  const title = (text) => h("h1", { tabindex: "-1" }, text);
  const quiet = () => { clearInterval(timer); star.follow(null); recording?.cancel(); recording = null; };
  const about = () => side(topic.lecture.title);

  async function ticket() {
    quiet();
    if (example) {
      demo ||= (await api.demo()).map.sections.flatMap((x) => x.topics);
      if (gone) return;
      const pool = demo.map((t) => ({ ...t, topicId: t.id, weight: 1, state: null, lecture: { title: "SQL: от таблиц к запросам", n: 1 } }));
      topic = draw(pool, course.now, pool.find((t) => t.id === topic?.id));
    } else topic = draw(course.topics, course.now, topic);
    const spoken = canRecord();
    show(about(), title(`Расскажи про тему «${topic.title}»`), star.el,
      side(example ? "Билеты примера взяты из лекции по SQL. Отвечай вслух: в примере нет AI, в конце сверишь ответ сам, запись никуда не отправится." : "Отвечай вслух, хватит минуты. Потом будет один уточняющий вопрос."),
      h("div", { class: "actions" }, spoken && button("Отвечать вслух", () => listen(`Расскажи про тему «${topic.title}»`)), button("Ответить текстом", () => write(`Расскажи про тему «${topic.title}»`), spoken), button("Другой билет", ticket, true)));
  }

  async function listen(question, first) {
    quiet();
    try { recording = await record(); }
    catch (e) { return write(question, first, e.message); }
    if (gone) return quiet();
    const current = recording;
    const started = performance.now();
    star.follow(() => current.level());
    time.textContent = clock(0);
    const finish = async () => {
      if (recording !== current) return;
      clearInterval(timer);
      star.follow(null);
      recording = null;
      try { await hear(question, await current.stop(), first); }
      catch (e) { problem(question, first, e.message); }
    };
    timer = setInterval(() => {
      const seconds = (performance.now() - started) / 1000;
      time.textContent = clock(seconds);
      if (seconds >= LIMIT) finish();
    }, 250);
    show(title(question), star.el, time, h("div", { class: "actions" }, button("Закончить ответ", finish), button("Отменить", ticket, true)));
  }

  function write(question, first, note) {
    const text = h("textarea", { rows: 6, maxlength: "1500", "aria-label": "Твой ответ" });
    show(title(question), note && side(note), h("form", { onsubmit: (e) => { e.preventDefault(); if (text.value.trim()) hear(question, { text: text.value.trim() }, first); else text.focus(); } },
      text, h("div", { class: "actions" }, h("button", { class: "button white" }, "Ответить"), button("Другой билет", ticket, true))));
    text.focus();
  }

  const problem = (question, first, message) => { if (!gone) show(title("Ответ не проверен"), side(message), h("div", { class: "actions" }, canRecord() && button("Ответить ещё раз", () => listen(question, first)), button("Ответить текстом", () => write(question, first), canRecord()))); };

  async function hear(question, answer, first) {
    if (example) return compare();
    show(title(first ? "Оцениваю ответ" : "Слушаю, что ты сказал"), star.el, side("Обычно это занимает до пятнадцати секунд."));
    let reply;
    const asked = topic;
    try { reply = await api.oral(topic.lecture.lecture_id, topic.topicId, first ? { ...answer, first } : answer); }
    catch (e) { return problem(question, first, e.message); }
    if (gone || asked !== topic) return;
    if (first) return result(reply);
    show(side(reply.remark), title(reply.question), star.el, h("details", { class: "said" }, h("summary", {}, "Как тебя расслышали"), h("p", {}, reply.said)),
      h("div", { class: "actions" }, canRecord() && button("Отвечать вслух", () => listen(reply.question, reply.said)), button("Ответить текстом", () => write(reply.question, reply.said), canRecord())));
  }

  // Without the AI the student compares the answer with the key points.
  function compare() {
    const boxes = topic.key_points.map((text) => ({ text, input: h("input", { type: "checkbox" }) }));
    show(about(), title("Что из этого ты сказал?"), h("div", { class: "compare" }, boxes.map(({ text, input }) => h("label", {}, input, h("span", {}, text)))),
      h("div", { class: "actions" }, button("Показать итог", () => {
        const points = boxes.map(({ text, input }) => ({ text, covered: input.checked }));
        const n = points.filter((p) => p.covered).length;
        result({ points, status: n === points.length ? "green" : n ? "yellow" : "red", feedback: "" });
      })));
  }

  async function result({ points, status, feedback }) {
    const right = points.filter((p) => p.covered);
    const note = side("");
    show(about(), title(TITLES[status]), feedback && side(feedback),
      h("div", { class: "marks" }, listOf("Сказано верно", right), listOf("Упущено", points.filter((p) => !p.covered))), note,
      h("div", { class: "actions" }, button("Следующий билет", ticket), h("a", { class: "button quiet", href: example ? `#/demo/${topic.topicId}` : lessonLink(topic, false) }, "Открыть урок")));
    if (example) return;
    const review = { kind: "oral", right: right.length, total: points.length };
    const shade = colour([...topic.reviews, { at: Date.now() / MS_PER_DAY, ...review }]);
    try { await api.saveProgress(topic.lecture.lecture_id, { [topic.topicId]: shade }, [{ topic: topic.topicId, ...review }]); }
    catch (e) { note.textContent = `Результат не сохранён. ${e.message}`; }
  }

  document.body.classList.add("room");
  ticket().catch((e) => { if (!gone) show(title("Экзамен не начался"), side(e.message)); });
  return { el: root, leave() { gone = true; quiet(); star.stop(); document.body.classList.remove("room"); } };
}
