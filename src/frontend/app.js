import * as api from "./api.js";
import { h } from "./dom.js";
import { home } from "./home.js";
import { lecture } from "./lecture.js";

const view = document.getElementById("view");
const POLL_MS = 5000;
let visit = 0;

function show(...nodes) { view.replaceChildren(...nodes); }

const message = (title, text) =>
  h("section", { class: "message" }, h("h1", {}, title), h("p", {}, text), h("a", { class: "button", href: "#/" }, "На главную"));

async function open(id, mine) {
  show(h("section", { class: "message", role: "status" }, h("h1", {}, "Разбираем лекцию"),
    h("p", {}, "Распознаём речь и ищем темы. Обычно это несколько минут. Страницу можно закрыть и вернуться по этой же ссылке.")));
  while (visit === mine) {
    const data = await api.get(id);
    if (visit !== mine) return;
    if (data.status === "COMPLETED") return show(lecture(data));
    if (data.status === "FAILED") return show(message("Не удалось разобрать лекцию", "Проверь, что в записи слышна речь и язык выбран верно, затем загрузи её снова."));
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

async function route() {
  const mine = ++visit;
  document.querySelectorAll("audio").forEach((a) => a.pause());
  const [, page, id] = location.hash.split("/");
  try {
    if (page === "demo") {
      const data = await api.demo();
      if (visit === mine) show(lecture(data));
    } else if (page === "l" && id) await open(id, mine);
    else show(home());
  } catch (e) {
    if (visit === mine) show(message("Лекция не открылась", e.message));
  }
  if (visit === mine) scrollTo(0, 0);
}

addEventListener("hashchange", route);
route();
