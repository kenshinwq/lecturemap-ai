import { clock, h } from "./dom.js";
import { lesson } from "./lesson.js";
import { drawMap } from "./map.js";
import * as store from "./store.js";

export const LABELS = { green: "понято", yellow: "понято частично", red: "пробел", none: "не проверено" };

const plural = (n, one, few, many) => {
  const [d, dd] = [n % 10, n % 100];
  return d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
};

function player(url) {
  if (!url) return { el: h("p", { class: "note" }, "Аудио хранится 7 дней и уже удалено. Карта и уроки остались."), play: null };
  let stopAt = Infinity;
  const el = h("audio", { controls: true, preload: "metadata", src: url });
  el.addEventListener("timeupdate", () => { if (el.currentTime >= stopAt) { stopAt = Infinity; el.pause(); } });
  // A manual seek means the student wants to listen freely.
  el.addEventListener("seeking", () => { if (el.currentTime > stopAt) stopAt = Infinity; });
  const play = ([start, end]) => { stopAt = end; el.currentTime = start; el.play().catch(() => {}); };
  return { el, play };
}

export function lecture(data) {
  const topics = data.map.sections.flatMap((s) => s.topics);
  const id = data.lecture_id;
  let progress = store.load(id);
  let current = null;
  const status = (t) => progress[t.id] || "none";
  const audio = player(data.audio_url);
  const summary = h("p", { class: "summary", role: "status" });
  const action = h("button", { class: "button", type: "button", onclick: () => select(nextTopic()) });
  const strip = h("div", { class: "strip" });
  const map = h("div", { class: "map" });
  const sheet = h("aside", { class: "sheet", "aria-label": "Урок", tabindex: "-1" });

  const gaps = () => topics.filter((t) => ["red", "yellow"].includes(status(t)));
  const fresh = () => topics.filter((t) => status(t) === "none");
  const nextTopic = () => {
    const queue = gaps().length ? gaps() : fresh();
    return queue.find((t) => topics.indexOf(t) > topics.indexOf(current)) || queue[0] || null;
  };

  function refresh() {
    const done = topics.filter((t) => status(t) === "green").length;
    const hidden = topics.filter((t) => ["not_found", "mentioned"].includes(t.slides.status)).length;
    summary.textContent = `Понято ${done} из ${topics.length}.` +
      (data.map.has_slides ? ` ${hidden} ${plural(hidden, "тему", "темы", "тем")} слайды не объясняют.` : "");
    action.textContent = gaps().length ? `Закрыть пробелы: ${gaps().length}` : fresh().length ? "Проверить себя" : "Все темы понятны";
    action.disabled = !nextTopic();
    strip.replaceChildren(...topics.flatMap((t) => t.segments.map(([from, to]) => {
      const b = h("button", {
        type: "button", class: `slot ${status(t)}`, title: `${clock(from)} ${t.title}`,
        "aria-label": `${t.title}, ${clock(from)}`, onclick: () => select(t),
      });
      b.style.left = `${(from / data.map.duration) * 100}%`;
      b.style.width = `${Math.max(0.6, ((to - from) / data.map.duration) * 100)}%`;
      return b;
    })));
    drawMap(map, data, status, current, select);
  }

  function select(topic) {
    if (!topic) return;
    current = topic;
    sheet.replaceChildren(lesson({
      lecture: data, topic, play: audio.play,
      onGrade: (value) => { progress = { ...progress, [topic.id]: value }; store.save(id, progress); refresh(); },
      onNext: () => select(nextTopic()), hasNext: () => Boolean(nextTopic()),
    }));
    refresh();
    sheet.focus({ preventScroll: true });
    if (matchMedia("(max-width: 900px)").matches) sheet.scrollIntoView();
  }

  sheet.append(h("p", { class: "hint" }, "Выбери тему на карте, чтобы открыть урок."));
  refresh();
  return h("div", { class: "lecture" },
    h("div", { class: "board" },
      h("h1", {}, data.title), summary, h("div", { class: "actions" }, action),
      h("div", { class: "tape" }, strip, h("div", { class: "ends" }, h("span", {}, clock(0)), h("span", {}, clock(data.map.duration)))),
      audio.el, map, data.credit && h("p", { class: "note" }, data.credit)),
    sheet);
}
