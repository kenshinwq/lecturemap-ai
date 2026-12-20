import * as api from "./api.js";
import { drawMap } from "./course.js";
import { curves, lines } from "./curves.js";
import { calm, clock, h, reveal } from "./dom.js";
import { allowMotion, undecided } from "./motion.js";
import { createGraph } from "./graph.js";
import { legend, slideSwitch } from "./layers.js";
import { sample } from "./sample.js";
import { build, schedule } from "./study.js";
import { uploadSection } from "./upload.js";
import { voiceStar } from "./voice.js";

const SLIDES_MS = 1900; // how long the visitor sees only what the slides explain
const SPEECH_MS = 4200;
const CHAIN = "JOIN"; // the topic whose chain crosses three lectures
const STEPS = [
  ["Загрузи запись", "Аудио и, если есть, слайды. Два часа разбираются минут за пять."],
  ["Открой карту", "Темы с местом в записи. Видно, что сказали только вслух."],
  ["Проверь себя", "Тест, свои слова и пробный экзамен. Один удачный тест ещё не считается."],
  ["Повторяй по плану", "Каждый день сайт выбирает темы, которые ты вот-вот забудешь."],
];

/** First only the topics from the slides, then everything that was said aloud. */
function hero(stage) {
  let graph = null;
  let timer = 0;
  let gone = false;
  api.demo().then((data) => {
    if (gone) return;
    const topics = data.map.sections.flatMap((s) => s.topics);
    graph = createGraph(data, (topic) => { location.hash = `#/demo/${topic.id}`; });
    const layers = slideSwitch(topics, graph, { start: calm() ? "all" : "slides", onTouch: () => clearTimeout(timer) });
    stage.append(graph.el, layers.el, legend());
    if (!calm()) reveal(stage, () => { timer = setTimeout(() => layers.set("all"), SLIDES_MS); }, 0.3);
  }).catch((error) => { console.warn("The example did not load", error); stage.remove(); });
  return () => { gone = true; clearTimeout(timer); graph?.stop(); };
}

function ask() {
  const answer = h("div", { class: "answer", "aria-live": "polite" });
  const tries = h("div", { class: "tries", role: "group", "aria-label": "Вопросы" });
  function show(list, item) {
    [...tries.children].forEach((b, i) => b.setAttribute("aria-pressed", String(list[i] === item)));
    answer.replaceChildren(...(item.found ? item.answer : ["В этой лекции об этом не говорили."]).map((t) => h("p", {}, t)),
      item.found ? h("div", { class: "places" }, item.places.map((p) => h("a", { class: "button", href: `#/demo/${p.topic}` }, `Слушать с ${clock(p.start)}`)))
        : h("p", { class: "note" }, "AI не придумывает ответ, если его нет в записи."));
  }
  const el = h("section", { class: "tell tell-ask" },
    h("div", {}, h("h2", {}, "Спроси, и\u00a0лекция ответит"), h("p", {}, "Ответ только из записи, с минутой, где это прозвучало."), tries), answer);
  api.demoQuestions().then((list) => {
    tries.append(...list.map((item) => h("button", { type: "button", onclick: () => show(list, item) }, item.question)));
    show(list, list[0]);
  }).catch((error) => { console.warn("The questions did not load", error); el.remove(); });
  return el;
}

function memory(course) {
  const chart = curves(course, { wait: true });
  chart.update({ model: lines(course, schedule(course, 4)), chosen: null });
  return { stop: chart.stop, play: chart.play, el: h("section", { class: "tell tell-memory" },
    h("div", {}, h("h2", {}, "Сайт знает, когда ты забудешь"),
      h("p", {}, "У каждой темы своя кривая забывания. Она считается по твоим ответам, и по ней строится план до экзамена."),
      h("a", { class: "button", href: "#/memory/example" }, "Посмотреть расчёт")),
    h("div", { class: "window memory" }, chart.el)) };
}

function map(course) {
  const box = h("div", { class: "scroll" });
  const picture = h("div", { class: "window course" }, box);
  let drawn = null;
  let width = 0;
  let seen = false;
  const pick = (id) => drawn.show(id);
  const start = course.topics.find((t) => t.title === CHAIN);
  function draw(fresh) {
    drawn = drawMap(course, pick, width, false);
    drawn.svg.classList.toggle("draws", fresh);
    box.replaceChildren(drawn.svg);
    pick(start.id);
    const spot = drawn.svg.querySelector(".node.main")?.getBoundingClientRect();
    if (spot) box.scrollLeft = spot.right - box.getBoundingClientRect().left - width + 24; // a phone sees the topic, the chain leads left
  }
  const resize = new ResizeObserver(() => requestAnimationFrame(() => {
    if (!box.clientWidth || box.clientWidth === width) return;
    width = box.clientWidth;
    if (seen) draw(false);
  }));
  resize.observe(box);
  return { stop: () => resize.disconnect(), play() { seen = true; if (width) draw(true); }, picture, el: h("section", { class: "tell" },
    h("div", { class: "tell-top" }, h("h2", {}, "Весь предмет на одной карте"), h("p", {}, "Не понимаешь JOIN? Карта покажет, что он держится на ключах из второй лекции. Нажми на любую тему.")), picture) };
}

function exam() {
  const star = voiceStar();
  star.run(false);
  let stopAt = 0;
  star.follow(() => { // a few seconds of "speech", then silence
    const t = performance.now();
    return t < stopAt ? 0.45 + 0.5 * Math.abs(Math.sin(t / 480) * Math.sin(t / 190)) : 0;
  });
  const sight = new IntersectionObserver(([e]) => star.run(e.isIntersecting));
  const el = h("section", { class: "tell-exam" }, h("div", {}, h("h2", {}, "Ответь вслух до экзамена"),
    h("p", {}, "Тяни билет и говори в микрофон. AI задаст один уточняющий вопрос и покажет, что упущено."),
    h("a", { class: "button white", href: "#/exam/example" }, "Вытянуть билет")), star.el);
  sight.observe(el);
  return { el, play() { if (!calm()) stopAt = performance.now() + SPEECH_MS; }, stop() { sight.disconnect(); star.stop(); } };
}

const steps = () => h("section", { class: "tell" }, h("h2", {}, "От записи до экзамена"),
  h("ol", { class: "steps" }, STEPS.map(([title, text]) => h("li", {}, h("h3", {}, title), h("p", {}, text)))));

/** Shown only when the system switched animations off: the reader may not know that the site can move. */
const still = () => undecided() && h("p", { class: "still" }, "На этом устройстве выключены анимации. ",
  h("button", { type: "button", class: "link", onclick: () => { allowMotion(true); dispatchEvent(new Event("hashchange")); } }, "Включить на этом сайте"));

export function home() {
  const stage = h("div", { class: "window" });
  const [course] = build(sample()).courses;
  const [chart, atlas, oral, path] = [memory(course), map(course), exam(), steps()];
  const stopHero = hero(stage);
  const watched = [reveal(chart.el, chart.play), reveal(atlas.picture, atlas.play), reveal(oral.el, oral.play), reveal(path, () => path.classList.add("seen"))];

  return {
    leave() { stopHero(); watched.forEach((stop) => stop()); [chart, atlas, oral].forEach((x) => x.stop()); },
    el: h("div", { class: "home" },
      h("section", { class: "hero" },
        h("h1", {}, h("span", {}, "На слайдах этого нет. "), h("span", {}, "На экзамене есть.")),
        h("p", {}, "LectureMap слушает запись лекции, находит то, что сказали только вслух, и готовит тебя к экзамену."),
        h("div", { class: "actions" },
          h("a", { class: "button", href: "#/upload" }, "Загрузить лекцию"),
          h("a", { class: "button quiet", href: "#/demo" }, "Посмотреть пример"))),
      stage, still(), ask(), chart.el, atlas.el, oral.el, path, uploadSection()),
  };
}
