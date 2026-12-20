import { about } from "./about.js";
import { accountPage } from "./account.js";
import * as api from "./api.js";
import * as auth from "./auth.js";
import { h } from "./dom.js";
import { home } from "./home.js";
import { lecture } from "./lecture.js";
import { mine } from "./mine.js";
import { courseMap } from "./course.js";
import { oral } from "./oral.js";
import { session } from "./session.js";
import { remember } from "./remember.js";
import { motionButton } from "./motion.js";
import { paintNav } from "./nav.js";
import { studyPage } from "./shell.js";
import { today } from "./today.js";
import { uploadSection } from "./upload.js";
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
  view.setAttribute("aria-busy", "false");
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
    if (!shown) { show(wait.el, wait.stop); shown = true; }
    wait.update(data);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

const REASONS = { upload: "Войди, чтобы загрузить лекцию.", l: "Войди, чтобы открыть эту лекцию.", me: "" };

const STUDY = { today, session, course: courseMap, memory: remember, exam: oral };
const TITLES = { today: "Сегодня", session: "Сессия", course: "Карта курса", memory: "Память", exam: "Устный экзамен", me: "Мои лекции", login: "Вход", upload: "Загрузить лекцию", data: "Твои данные" };

async function route() {
  const now = ++visit;
  const [, page, id, topicId] = location.hash.split("/");
  if (page === "login" && auth.email()) return location.replace("#/me"); // fires hashchange
  if (!page && auth.email()) return location.replace("#/today");
  document.title = TITLES[page] ? `${TITLES[page]} | LectureMap` : "LectureMap";
  paintNav(page);
  try {
    if (page === "demo") {
      const data = await api.demo();
      if (visit === now) showLecture(data, id);
    } else if (auth.ready && !auth.email() && (page === "login" || page in REASONS)) {
      const entry = accountPage(REASONS[page]);
      show(entry.el, entry.leave);
    }
    else if (page in STUDY) {
      const screen = studyPage(STUDY[page], id === "example", { all: page === "session", fixed: page === "exam" });
      show(screen.el, screen.leave);
    } else if (page === "me" && auth.ready) {
      const list = mine();
      show(list.el, list.leave);
    } else if (page === "l" && id) await open(id, now, topicId);
    else if (page === "upload") show(h("div", { class: "upload-page" }, uploadSection("h1")));
    else if (page === "data") show(about());
    else if (!page) {
      const start = home();
      show(start.el, start.leave);
    } else show(message("Такой страницы нет", "Ссылка устарела или в адресе опечатка."));
  } catch (e) {
    if (visit === now) show(message("Лекция не открылась", e.message));
  }
  if (visit === now) scrollTo(0, 0);
}

motionButton(document.getElementById("motion"));
document.querySelector(".skip").addEventListener("click", (e) => { e.preventDefault(); view.focus(); });
addEventListener("hashchange", route);
addEventListener("account", route);
route();
