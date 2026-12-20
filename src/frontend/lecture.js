import { h, icon } from "./dom.js";
import { askLecture } from "./ask.js";
import { lesson } from "./lesson.js";
import { createGraph } from "./graph.js";
import { legend, slideSwitch } from "./layers.js";
import { createOutline } from "./outline.js";
import { player } from "./player.js";
import { colour, queue } from "./knowledge.js";
import { MS_PER_DAY } from "./memory.js";
import { examItems, examResult, listOf, reviewsOf, runQuiz } from "./quiz.js";
import * as store from "./store.js";

const EXAM_QUESTIONS = [10, 20]; // at least and at most: one for every topic, if possible

export function lecture(data) {
  const topics = data.map.sections.flatMap((s) => s.topics);
  let progress = store.load(data);
  let current = null;
  const status = (t) => progress.colours[t.id] || "none";
  const historyOf = (t) => progress.reviews[t.id] || [];
  const audio = player(data.audio_url, topics, data.map.duration);
  const graph = createGraph(data, select);
  const outline = createOutline(data, select, graph.light);
  audio.follow(graph.listen);
  const repaint = () => { graph.update(status); outline.update(status); };
  const summary = h("p", { class: "summary", role: "status" });
  const place = h("div", {}, audio.el); // the player moves into the lesson while it is open
  const action = h("button", { class: "button", type: "button", onclick: () => { const { gaps, fresh, confirm } = work(); select([...gaps, ...fresh, ...confirm][0]); } });
  const examButton = topics.some((t) => t.quiz?.length) && h("button", { class: "button quiet", type: "button", onclick: exam }, "Тест по лекции");
  const body = h("div", { class: "drawer-body" });
  const close = h("button", { type: "button", class: "close", "aria-label": "Закрыть", onclick: () => drawer.close() }, icon("cross"));
  const drawer = h("dialog", { class: "drawer", "aria-label": "Урок" }, close, body);

  const work = () => queue(topics, status, historyOf);
  function nextTopic() {
    const { gaps, fresh, confirm } = work();
    const others = [gaps, fresh, confirm].map((list) => list.filter((t) => t !== current)).find((list) => list.length) || [];
    // Topics that were never checked go on from this place in the lecture, gaps start with the worst.
    const onward = others[0] && status(others[0]) === "none" && others.find((t) => topics.indexOf(t) > topics.indexOf(current));
    return onward || others[0] || (current && status(current) !== "green" ? current : null);
  }

  function refresh() {
    const { gaps, fresh, confirm } = work();
    const done = topics.filter((t) => status(t) === "green").length;
    summary.textContent = fresh.length < topics.length ? `Подтверждено ${done} из ${topics.length}` : "Нажми на тему, чтобы открыть урок";
    action.textContent = gaps.length ? `Закрыть пробелы: ${gaps.length}` : fresh.length ? "Проверить себя" : confirm.length ? `Подтвердить темы: ${confirm.length}` : "Все темы подтверждены";
    action.disabled = !gaps.length && !fresh.length && !confirm.length;
    repaint();
  }

  const problem = h("p", { class: "note", role: "alert" });
  const save = store.saver(data, (text) => { problem.textContent = text && `Прогресс пока не сохранён. ${text}`; });
  /** The colour comes from the whole history of answers, not from the last test. */
  function grade(answers) {
    const at = Date.now() / MS_PER_DAY;
    const reviews = { ...progress.reviews, ...Object.fromEntries(answers.map(({ topic, ...r }) => [topic.id, [...historyOf(topic), { at, ...r }]])) };
    const colours = Object.fromEntries(answers.map(({ topic }) => [topic.id, colour(reviews[topic.id])]));
    progress = { colours: { ...progress.colours, ...colours }, reviews };
    save(colours, progress, answers.map((a) => ({ ...a, topic: a.topic.id })));
    refresh();
  }

  const base = location.hash.split("/").slice(0, location.hash.startsWith("#/l/") ? 3 : 2).join("/");
  function openDrawer(label, topic) {
    history.replaceState(null, "", topic ? `${base}/${topic.id}` : base);
    drawer.setAttribute("aria-label", label);
    if (audio.play) drawer.append(audio.el);
    drawer.scrollTop = 0;
    if (!drawer.open) drawer.showModal();
  }

  function exam() {
    current = null;
    audio.watch(null);
    body.replaceChildren(runQuiz(listOf(examItems(topics, Math.max(EXAM_QUESTIONS[0], Math.min(EXAM_QUESTIONS[1], topics.length)))), {
      named: true,
      result(answers) {
        grade(reviewsOf(answers));
        return examResult(answers, { onTopic: select, onAgain: exam, onClose: () => drawer.close() });
      },
    }));
    openDrawer("Тест по лекции");
  }

  function select(topic) {
    if (!topic) return;
    current = topic;
    audio.watch(null);
    body.replaceChildren(lesson({
      lecture: data, topic, audio, history: () => historyOf(topic),
      onGrade: (review) => grade([{ topic, ...review }]),
      onNext: () => select(nextTopic()), hasNext: () => Boolean(nextTopic()) && nextTopic() !== topic, onClose: () => drawer.close(),
    }));
    openDrawer(`Урок: ${topic.title}`, topic);
  }

  drawer.addEventListener("close", () => {
    audio.watch(null);
    place.append(audio.el);
    if (view.isConnected && location.hash.startsWith(base)) history.replaceState(null, "", base);
    if (current) graph.focus(current);
  });
  drawer.addEventListener("click", (e) => { if (e.target === drawer) drawer.close(); });

  refresh();
  const view = h("div", { class: "lecture" },
      h("header", { class: "lecture-top" }, h("div", {}, h("h1", {}, data.title), summary, problem), h("div", { class: "actions" }, examButton, action)),
      h("div", { class: "window" }, graph.el, data.map.has_slides && slideSwitch(topics, graph).el, data.map.has_slides && legend()),
      askLecture(data, topics, { audio, graph, onTopic: select }), outline.el, data.credit && h("p", { class: "note" }, data.credit), place, drawer);
  return {
    leave() { audio.stop(); graph.stop(); },
    open(topicId) { select(topics.find((t) => t.id === topicId)); },
    el: view,
  };
}
