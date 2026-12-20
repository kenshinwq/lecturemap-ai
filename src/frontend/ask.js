// A question to the lecture. The answer comes only from the recording and always shows where to listen.
import * as api from "./api.js";
import { clock, h, icon } from "./dom.js";

const LISTEN = 90; // seconds to play when the place is outside every topic

/** Plays from the moment of the answer to the end of that part of the lecture. */
function listen(place, topics, audio, onTopic) {
  const topic = topics.find((t) => t.id === place.topic);
  const part = topic?.segments.find(([a, b]) => a <= place.start && place.start <= b);
  const segment = [place.start, part ? part[1] : place.start + LISTEN];
  const label = `${topic ? `${topic.title}, с` : "С"} ${clock(place.start)}`;
  return h("div", { class: "place" },
    audio.play && h("button", { type: "button", class: "button", onclick: () => audio.play(segment) }, icon("play"), h("span", {}, label)),
    topic && h("button", { type: "button", class: audio.play ? "link" : "button quiet", onclick: () => onTopic(topic) }, audio.play ? "Открыть урок" : label));
}

export function askLecture(data, topics, { audio, graph, onTopic }) {
  const input = h("input", { "aria-label": "Вопрос по лекции", placeholder: "О чём спросить лекцию?", maxlength: "300", autocomplete: "off" });
  const button = h("button", { class: "button" }, "Спросить");
  const answer = h("div", { class: "answer", "aria-live": "polite" });
  const tries = h("div", { class: "tries" });
  let ready = [];
  let turn = 0;

  async function reply(question) {
    if (!data.demo) return api.ask(data.lecture_id, question);
    return ready.find((r) => r.question === question) || { only: true };
  }
  async function send(question) {
    const now = ++turn;
    input.value = question;
    button.disabled = true;
    button.textContent = "Ищу в лекции";
    graph.found([]);
    try {
      const got = await reply(question);
      if (now !== turn) return;
      show(question, got);
    } catch (e) {
      if (now === turn) answer.replaceChildren(h("p", { class: "status", role: "alert" }, e.message));
    } finally {
      if (now === turn) { button.disabled = false; button.textContent = "Спросить"; }
    }
  }
  function show(question, got) {
    if (got.only) { answer.replaceChildren(h("p", {}, "В примере ответы готовы только для вопросов выше. В своей лекции можно спросить о чём угодно.")); return; }
    if (!got.found) { answer.replaceChildren(h("h2", {}, question), h("p", {}, "В этой лекции об этом не говорили. Спроси иначе или посмотри список тем ниже.")); return; }
    graph.found(got.places.map((p) => p.topic).filter(Boolean));
    answer.replaceChildren(h("h2", {}, question), ...got.answer.map((t) => h("p", {}, t)), h("div", { class: "places" }, got.places.map((p) => listen(p, topics, audio, onTopic))));
  }
  if (data.demo) {
    api.demoQuestions().then((list) => {
      ready = list;
      tries.replaceChildren(...list.map((r) => h("button", { type: "button", onclick: () => send(r.question) }, r.question)));
    }).catch((e) => console.warn("The prepared questions did not load", e));
  }
  return h("section", { class: "ask" }, h("h2", {}, "Спроси лекцию"),
    h("form", { class: "askbar", onsubmit: (e) => { e.preventDefault(); if (input.value.trim() && !button.disabled) send(input.value.trim()); } }, input, button), tries, answer);
}
