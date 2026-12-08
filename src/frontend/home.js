import * as api from "./api.js";
import { h } from "./dom.js";
import { createGraph } from "./graph.js";
import { uploadSection } from "./upload.js";

export function home() {
  const stage = h("div", { class: "window" });
  let graph = null;
  let gone = false;
  api.demo().then((data) => {
    if (gone) return;
    graph = createGraph(data, (topic) => { location.hash = `#/demo/${topic.id}`; });
    stage.append(graph.el);
  }).catch((error) => { console.warn("The example did not load", error); stage.remove(); });

  return {
    leave() { gone = true; graph?.stop(); },
    el: h("div", { class: "home" },
      h("section", { class: "hero" },
        h("h1", {}, h("span", {}, "На слайдах этого нет. "), h("span", {}, "На экзамене есть.")),
        h("p", {}, "LectureMap слушает запись лекции, находит то, что сказали только вслух, и проверяет, понял ли ты."),
        h("div", { class: "actions" },
          h("a", { class: "button", href: "#/upload" }, "Загрузить лекцию"),
          h("a", { class: "button quiet", href: "#/demo" }, "Посмотреть пример"))),
      stage, uploadSection()),
  };
}
