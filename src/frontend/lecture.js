import { h, icon, plural } from "./dom.js";
import { lesson } from "./lesson.js";
import { createGraph } from "./graph.js";
import { createOutline } from "./outline.js";
import { player, spoken } from "./player.js";
import { examItems, examResult, runQuiz } from "./quiz.js";
import * as store from "./store.js";

const EXAM_QUESTIONS = 10;
const topicsWord = (n) => `${n} ${plural(n, "тема", "темы", "тем")}`;

function slideSwitch(topics, graph) {
  const printed = topics.length - topics.filter(spoken).length;
  const text = h("p", { class: "count", role: "status" });
  const options = [["all", "Вся лекция"], ["slides", "Только слайды"]].map(([value, label]) =>
    h("label", {}, h("input", { type: "radio", name: "layer", value, checked: value === "all", onchange: () => set(value) }), h("span", {}, label)));
  function set(value) {
    graph.slidesOnly(value === "slides");
    text.textContent = value === "slides" ? `Слайды объясняют ${printed} из ${topics.length}`
      : `${topicsWord(topics.length)}, из них ${topics.length - printed} объяснили только вслух`;
  }
  set("all");
  return h("div", { class: "layers" }, h("div", { class: "switch", role: "radiogroup", "aria-label": "Слой карты" }, options), text);
}

const legend = () => h("p", { class: "legend" }, h("span", {}, h("i", { class: "dot" }), "есть на слайдах"), h("span", { class: "aloud" }, h("i", { class: "dot" }), "только вслух"));

export function lecture(data) {
  const topics = data.map.sections.flatMap((s) => s.topics);
  let progress = store.load(data);
  let current = null;
  const status = (t) => progress[t.id] || "none";
  const audio = player(data.audio_url, topics, data.map.duration);
  const graph = createGraph(data, select);
  const outline = createOutline(data, select, graph.light);
  audio.follow(graph.listen);
  const repaint = () => { graph.update(status); outline.update(status); };
  const summary = h("p", { class: "summary", role: "status" });
  const place = h("div", {}, audio.el); // the player moves into the lesson while it is open
  const action = h("button", { class: "button", type: "button", onclick: () => select(gaps()[0] || fresh()[0]) });
  const examButton = topics.some((t) => t.quiz?.length) && h("button", { class: "button quiet", type: "button", onclick: exam }, "Тест по лекции");
  const body = h("div", { class: "drawer-body" });
  const close = h("button", { type: "button", class: "close", "aria-label": "Закрыть", onclick: () => drawer.close() }, icon("cross"));
  const drawer = h("dialog", { class: "drawer", "aria-label": "Урок" }, close, body);

  const gaps = () => topics.filter((t) => ["red", "yellow"].includes(status(t)));
  const fresh = () => topics.filter((t) => status(t) === "none");
  function nextTopic() {
    const others = [gaps(), fresh()].map((list) => list.filter((t) => t !== current)).find((list) => list.length) || [];
    return others.find((t) => topics.indexOf(t) > topics.indexOf(current)) || others[0] || (current && status(current) !== "green" ? current : null);
  }

  function refresh() {
    const done = topics.filter((t) => status(t) === "green").length;
    summary.textContent = fresh().length < topics.length ? `Понято ${done} из ${topics.length}` : "Нажми на тему, чтобы открыть урок";
    action.textContent = gaps().length ? `Закрыть пробелы: ${gaps().length}` : fresh().length ? "Проверить себя" : "Все темы понятны";
    action.disabled = !gaps().length && !fresh().length;
    repaint();
  }

  const problem = h("p", { class: "note", role: "alert" });
  const save = store.saver(data, (text) => { problem.textContent = text && `Прогресс пока не сохранён. ${text}`; });
  function grade(values) { progress = { ...progress, ...values }; save(values, progress); refresh(); }

  const base = location.hash.split("/").slice(0, location.hash.startsWith("#/l/") ? 3 : 2).join("/");
  function openDrawer(label, topic) {
    history.replaceState(null, "", topic ? `${base}/${topic.id}` : base);
    drawer.setAttribute("aria-label", label);
    if (audio.play) drawer.append(audio.el);
    drawer.scrollTop = 0;
    if (!drawer.open) drawer.showModal();
  }

  // A wrong answer shows a gap. One right answer does not yet prove the topic is understood.
  function exam() {
    current = null;
    audio.watch(null);
    body.replaceChildren(runQuiz(examItems(topics, EXAM_QUESTIONS), {
      named: true,
      result(answers) {
        grade(Object.fromEntries(answers.filter((a) => !a.right).map(({ topic }) => [topic.id, status(topic) === "green" ? "yellow" : "red"])));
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
      lecture: data, topic, audio,
      onGrade: (value) => grade({ [topic.id]: value }),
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
      h("div", { class: "window" }, graph.el, data.map.has_slides && slideSwitch(topics, graph), data.map.has_slides && legend()),
      outline.el, data.credit && h("p", { class: "note" }, data.credit), place, drawer);
  return {
    leave() { audio.stop(); graph.stop(); },
    open(topicId) { select(topics.find((t) => t.id === topicId)); },
    el: view,
  };
}
