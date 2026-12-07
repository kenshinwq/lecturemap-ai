import * as api from "./api.js";
import { h } from "./dom.js";

const TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", pdf: "application/pdf" };
const MB = 1024 * 1024;

const describe = (file) => ({ type: TYPES[file.name.split(".").pop().toLowerCase()] || "", size: file.size });

const field = (label, control, hint) => h("label", { class: "field" }, h("span", {}, label), control, hint && h("small", {}, hint));

const select = (name, options) =>
  h("select", { name }, Object.entries(options).map(([value, text]) => h("option", { value }, text)));

async function send(form, status) {
  const data = new FormData(form);
  const [audio, slides] = [data.get("audio"), data.get("slides")];
  const withSlides = slides.size > 0;
  if (audio.size > 200 * MB) throw new Error("Аудио больше 200 МБ. Сожми запись и выбери её снова.");
  status("Готовим загрузку");
  const { lecture_id: id, uploads } = await api.create({
    title: data.get("title"), lecture_language: data.get("from"), output_language: data.get("to"),
    audio: describe(audio), slides: withSlides ? describe(slides) : null,
  }, data.get("code"));
  // Slides go first: the arrival of the audio starts processing.
  if (withSlides) await api.upload(uploads.slides, slides, (p) => status(`Загружаем слайды: ${Math.round(p * 100)}%`));
  await api.upload(uploads.audio, audio, (p) => status(`Загружаем аудио: ${Math.round(p * 100)}%`));
  location.hash = `#/l/${id}`;
}

function uploadForm() {
  const status = h("p", { class: "status", role: "status" });
  const button = h("button", { class: "button", type: "submit" }, "Разобрать лекцию");
  const form = h("form", {
    class: "upload",
    onsubmit: async (e) => {
      e.preventDefault();
      button.disabled = true;
      try { await send(form, (text) => { status.textContent = text; }); }
      catch (error) { status.textContent = error.message; }
      button.disabled = false;
    },
  },
  h("h2", {}, "Загрузи лекцию"),
  field("Название", h("input", { name: "title", required: true, maxlength: "120" })),
  field("Запись лекции", h("input", { name: "audio", type: "file", required: true, accept: ".mp3,.m4a,.wav,.ogg" }), "MP3, M4A, WAV или OGG до 200 МБ"),
  field("Слайды, если есть", h("input", { name: "slides", type: "file", accept: ".pdf" }), "PDF до 20 МБ. Покажем, чего на них нет"),
  h("div", { class: "pair" },
    field("Язык лекции", select("from", { ru: "Русский", kk: "Қазақша", en: "English" })),
    field("Язык объяснений", select("to", { ru: "Русский", kk: "Қазақша", en: "English" }))),
  field("Код доступа", h("input", { name: "code", type: "password", required: true, autocomplete: "off" })),
  button, status);
  return form;
}

const notReady = () => h("section", { class: "upload" }, h("h2", {}, "Загрузка появится после запуска в AWS"),
  h("p", {}, "Пока можно посмотреть, как выглядит разобранная лекция."));

export function home() {
  return h("div", { class: "home" },
    h("section", { class: "intro" },
      h("h1", {}, "Преподаватель сказал это один раз. На слайдах этого нет. На экзамене есть."),
      h("p", {}, "LectureMap превращает запись лекции в карту тем, находит сказанное только вслух и проверяет, что ты понял на самом деле."),
      h("a", { class: "button quiet", href: "#/demo" }, "Открыть пример лекции")),
    api.ready ? uploadForm() : notReady());
}
