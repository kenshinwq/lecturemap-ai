// The audio of the lecture, always at hand at the bottom of the page.
import { clock, h, icon } from "./dom.js";

export const spoken = (topic) => ["not_found", "mentioned"].includes(topic.slides.status);

function segments(topics, duration) {
  return topics.flatMap((t) => t.segments.map(([from, to]) => {
    const el = h("i", { class: spoken(t) ? "seg spoken" : "seg" });
    el.style.left = `${(from / duration) * 100}%`;
    el.style.width = `${Math.max(0.4, ((to - from) / duration) * 100)}%`;
    return el;
  }));
}

export function player(url, topics, duration) {
  if (!url) return { el: h("p", { class: "note" }, "Аудио хранится 30 дней и уже удалено. Карта и уроки остались."), play: null, stop() {}, watch() {}, follow() {} };
  const audio = new Audio(url);
  audio.preload = "metadata";
  let part = null;
  let watcher = null;
  let follower = null;
  const time = h("span", { class: "time" }, `${clock(0)} / ${clock(duration)}`);
  const button = h("button", { type: "button", class: "dock-play", onclick: () => toggle() });
  const seek = h("input", {
    type: "range", min: "0", max: String(duration), step: "1", "aria-label": "Место в записи",
    oninput: () => { part = null; audio.currentTime = Number(seek.value); paint(); },
  });
  seek.value = "0";
  const head = h("i", { class: "head" });

  function paint() {
    const now = audio.currentTime;
    button.replaceChildren(icon(audio.paused ? "play" : "pause"));
    button.setAttribute("aria-label", audio.paused ? "Слушать лекцию" : "Пауза");
    time.textContent = `${clock(now)} / ${clock(duration)}`;
    seek.value = String(Math.round(now));
    seek.setAttribute("aria-valuetext", clock(now));
    head.style.left = `${(now / duration) * 100}%`;
    follower?.(now, !audio.paused);
    watcher?.({ playing: !audio.paused, part, done: part ? Math.min(1, Math.max(0, (now - part[0]) / (part[1] - part[0]))) : 0 });
  }
  const start = () => audio.play().catch(() => {});
  function toggle() { if (audio.paused) start(); else audio.pause(); }
  function play(segment) {
    if (part === segment) return toggle();
    part = segment;
    audio.currentTime = segment[0];
    start();
  }
  audio.addEventListener("timeupdate", () => {
    if (part && audio.currentTime >= part[1]) { part = null; audio.pause(); }
    paint();
  });
  ["play", "pause", "seeked"].forEach((type) => audio.addEventListener(type, paint));
  paint();
  return {
    el: h("div", { class: "dock", role: "group", "aria-label": "Запись лекции" }, button,
      h("div", { class: "tape" }, segments(topics, duration), head, seek), time),
    play,
    watch(fn) { watcher = fn; if (fn) paint(); },
    follow(fn) { follower = fn; },
    stop() { watcher = follower = null; audio.pause(); audio.removeAttribute("src"); audio.load(); },
  };
}
