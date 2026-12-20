import * as api from "./api.js";
import * as auth from "./auth.js";
import { h, icon } from "./dom.js";

const TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", pdf: "application/pdf" };
const MB = 1024 * 1024;
const LANGUAGES = { ru: "Русский", kk: "Қазақша", en: "English" };

const extension = (file) => file.name.split(".").pop().toLowerCase();
const describe = (file) => ({ type: TYPES[extension(file)] || "", size: file.size });
const size = (file) => (file.size < MB ? "меньше 1 МБ" : `${Math.round(file.size / MB)} МБ`);

const field = (label, control) => h("label", { class: "field" }, h("span", {}, label), control);
const select = (name) => h("select", { name }, Object.entries(LANGUAGES).map(([value, text]) => h("option", { value }, text)));

// A file field the size of a hand: click it or drop a file on it.
function slot({ name, title, hint, types, limit, required, mark, onFile }) {
  const input = h("input", { type: "file", name, required, accept: types.map((t) => `.${t}`).join(",") });
  const label = h("b", {}, title);
  const note = h("span", { class: "hint" }, hint);
  const el = h("label", { class: "slot" }, input, icon(mark), h("span", { class: "slot-text" }, label, note));

  function accept() {
    const file = input.files[0];
    const problem = file && !types.includes(extension(file)) ? `Нужен ${types.join(", ").toUpperCase()}`
      : file && file.size > limit * MB ? `Файл больше ${limit} МБ` : "";
    input.setCustomValidity(problem);
    label.textContent = file ? file.name : title;
    note.textContent = problem || (file ? size(file) : hint);
    el.classList.toggle("full", Boolean(file) && !problem);
    el.classList.toggle("bad", Boolean(problem));
    if (file && !problem) onFile?.(file);
  }
  input.addEventListener("change", accept);
  ["dragenter", "dragover"].forEach((type) => el.addEventListener(type, (e) => { e.preventDefault(); el.classList.add("over"); }));
  ["dragleave", "drop"].forEach((type) => el.addEventListener(type, () => el.classList.remove("over")));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    if (input.disabled || !e.dataTransfer.files.length) return;
    input.files = e.dataTransfer.files;
    accept();
  });
  return el;
}

async function send(form, report) {
  const data = new FormData(form);
  const [audio, slides] = [data.get("audio"), data.get("slides")];
  const withSlides = slides.size > 0;
  report("Готовим загрузку", 0);
  const { lecture_id: id, uploads } = await api.create({
    title: data.get("title"), course: data.get("course").trim() || null, lecture_language: data.get("from"), output_language: data.get("to"),
    audio: describe(audio), slides: withSlides ? describe(slides) : null,
  });
  // Slides go first: the arrival of the audio starts processing.
  if (withSlides) await api.upload(uploads.slides, slides, (p) => report("Загружаем слайды", p));
  await api.upload(uploads.audio, audio, (p) => report("Загружаем запись", p));
  if (form.isConnected) location.hash = `#/l/${id}`;
}

function uploadForm() {
  const status = h("p", { class: "status", role: "status" });
  const fill = h("span", { class: "fill" });
  const text = h("span", {}, "Разобрать лекцию");
  const button = h("button", { class: "button wide", type: "submit" }, fill, text);
  const title = h("input", { name: "title", required: true, maxlength: "120", autocomplete: "off" });
  const course = h("input", { name: "course", maxlength: "80", autocomplete: "off", list: "subjects", placeholder: "Например, Базы данных" });
  const known = h("datalist", { id: "subjects" });
  api.mine().then(({ lectures }) => known.append(...[...new Set(lectures.map((l) => l.course).filter(Boolean))].map((value) => h("option", { value }))))
    .catch((e) => console.warn("The subjects did not load", e)); // the field works without the hints
  const report = (what, part) => {
    text.textContent = part ? `${what}: ${Math.round(part * 100)}%` : what;
    fill.style.transform = `scaleX(${part})`;
  };
  const form = h("form", {
    class: "upload",
    onsubmit: async (e) => {
      e.preventDefault();
      button.disabled = true;
      status.textContent = "";
      try { await send(form, report); }
      catch (error) { status.textContent = error.message; }
      button.disabled = false;
      report("Разобрать лекцию", 0);
    },
  },
  h("div", { class: "slots" },
    slot({
      name: "audio", title: "Запись лекции", hint: "MP3, M4A, WAV или OGG, до 200 МБ", mark: "voice", required: true,
      types: ["mp3", "m4a", "wav", "ogg"], limit: 200,
      onFile: (f) => { if (!title.value) title.value = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 120); },
    }),
    slot({ name: "slides", title: "Слайды, если есть", hint: "PDF до 20 МБ", mark: "page", types: ["pdf"], limit: 20 })),
  field("Название", title),
  field("Предмет", course), known,
  h("div", { class: "pair" }, field("Язык лекции", select("from")), field("Язык объяснений", select("to"))),
  button, status,
  h("p", { class: "note" }, "Речь распознаёт внешний сервис Groq. Запись удалим через 30 дней, карту и ответы через 180. ", h("a", { href: "#/data" }, "Подробнее о данных")));
  return form;
}

export function uploadSection(heading = "h2") {
  return h("section", { class: "start", id: "upload" },
    h("div", {}, h(heading, {}, "Загрузи лекцию"),
      h("p", {}, "Два часа записи разбираются примерно за пять минут. Со слайдами увидишь, чего на них не хватает.")),
    auth.email() ? uploadForm() : api.ready ? h("div", { class: "start-account" }, h("p", {}, "Нужен бесплатный аккаунт: лекции и прогресс сохранятся в нём."), h("a", { class: "button", href: "#/upload" }, "Войти и загрузить"))
      : h("p", { class: "note" }, "Загрузка работает на сайте в AWS. Здесь можно открыть пример."));
}
