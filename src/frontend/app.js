import * as api from "./api.js";
import { h } from "./dom.js";
import { home } from "./home.js";
import { lecture } from "./lecture.js";
import { waiting } from "./waiting.js";

const view = document.getElementById("view");
const POLL_MS = 3000;
const MAX_FAILURES = 10;
let visit = 0;
let leave = null;

function show(node, onLeave = null) {
  leave?.();
  leave = onLeave;
  view.replaceChildren(node);
}

function showLecture(data, topicId) {
  const page = lecture(data);
  show(page.el, page.leave);
  document.title = `${data.title} | LectureMap`;
  if (topicId) page.open(topicId);
}

const message = (title, text) =>
  h("section", { class: "message" }, h("h1", {}, title), h("p", {}, text), h("a", { class: "button", href: "#/" }, "На главную"));

async function open(id, mine, topicId) {
  const wait = waiting();
  let shown = false;
  let failures = 0;
  while (visit === mine) {
    let data;
    try { data = await api.get(id); failures = 0; }
    catch (e) {
      if (!shown || ++failures > MAX_FAILURES) throw e; // a short network drop must not end the wait
      await new Promise((r) => setTimeout(r, POLL_MS));
      continue;
    }
    if (visit !== mine) return;
    if (data.status === "COMPLETED") return showLecture(data, topicId);
    if (data.status === "FAILED") return show(message("Не удалось разобрать лекцию", "Проверь, что в записи слышна речь и язык выбран верно, затем загрузи её снова."));
    if (!shown) { show(wait.el); shown = true; }
    wait.update(data);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

async function route() {
  const mine = ++visit;
  const [, page, id, topicId] = location.hash.split("/");
  document.title = "LectureMap";
  try {
    if (page === "demo") {
      const data = await api.demo();
      if (visit === mine) showLecture(data, id);
    } else if (page === "l" && id) await open(id, mine, topicId);
    else {
      const start = home();
      show(start.el, start.leave);
      const form = page === "upload" && document.getElementById("upload");
      if (form) return form.scrollIntoView();
    }
  } catch (e) {
    if (visit === mine) show(message("Лекция не открылась", e.message));
  }
  if (visit === mine) scrollTo(0, 0);
}

document.querySelector(".skip").addEventListener("click", (e) => { e.preventDefault(); view.focus(); });
addEventListener("hashchange", route);
route();
