import * as api from "./api.js";
import { clock, h, icon } from "./dom.js";
import { trusted } from "./flags.js";
import { stage, sureness } from "./knowledge.js";
import { reviewsOf, runQuiz, score, scoreText, topicTest } from "./quiz.js";

const percent = (x) => `${(x * 100).toLocaleString("ru", { maximumFractionDigits: 1 })}%`;
const SOON = "Завтра пройди тест с другими вопросами или объясни тему своими словами сейчас.";
const TESTED = {
  pass: ["green", "Тест пройден"],
  fail: ["red", "Здесь пробел"],
  few: ["yellow", "Вопросов не хватило"],
};
/** What the result of a test means and what to do next. */
function meaning(kind, answers, now) {
  if (kind === "fail") return "После второй ошибки тест останавливается: сначала лучше вернуться к уроку.";
  if (kind === "few") return "Все ответы верные, но в этой лекции мало вопросов по теме. Объясни её своими словами, это надёжнее.";
  const sure = `Сайт уверен на ${percent(sureness(score(answers), answers.filter((a) => !a.flagged).length))}, что ты знаешь тему.`;
  return now === "proven" ? `${sure} Тема подтверждена.` : `${sure} Чтобы подтвердить её, нужно второе доказательство. ${SOON}`;
}

const RESULT = { green: "Всё главное названо", yellow: "Названо не всё", red: "Здесь пробел" };

function slideNote({ status, page, quote }) {
  if (status === "mentioned") return h("p", { class: "source spoken" }, icon("voice"), h("span", {}, `На слайде ${page} только «${quote}». Объяснили вслух`));
  if (status === "not_found") return h("p", { class: "source spoken" }, icon("voice"), h("span", {}, "На слайдах этого нет. Сказали только вслух"));
  if (status !== "found") return null;
  return h("p", { class: "source" }, icon("page"), h("span", {}, quote ? `Слайд ${page}: «${quote.slice(0, 160)}»` : `Слайд ${page}`));
}

function listenButtons(topic, audio) {
  if (!audio.play) return null;
  const buttons = topic.segments.map((segment) => {
    const face = h("span", { class: "face" });
    const bar = h("span", { class: "fill" });
    const text = h("span", {}, "");
    const el = h("button", { type: "button", class: "button quiet listen", onclick: () => audio.play(segment) }, bar, face, text);
    return { el, segment, face, bar, text, playing: null };
  });
  audio.watch(({ playing, part, done }) => buttons.forEach((b) => {
    const on = playing && part === b.segment;
    b.bar.style.transform = `scaleX(${part === b.segment ? done : 0})`;
    if (b.playing === on) return;
    b.playing = on;
    b.face.replaceChildren(icon(on ? "pause" : "play"));
    b.text.textContent = on ? "Пауза" : `Послушать с ${clock(b.segment[0])}`;
  }));
  return h("div", { class: "actions" }, buttons.map((b) => b.el));
}

// Used in the demo and whenever the AI is unavailable.
function selfCheck(topic, onDone, reason) {
  const boxes = topic.key_points.map((text) => ({ text, input: h("input", { type: "checkbox" }) }));
  return h("div", { class: "self" }, reason && h("p", { class: "note" }, reason),
    h("h3", {}, "Отметь, что было в твоём ответе"),
    boxes.map(({ text, input }) => h("label", {}, input, h("span", {}, text))),
    h("button", {
      type: "button", class: "button",
      onclick: () => {
        const points = boxes.map(({ text, input }) => ({ text, covered: input.checked }));
        const n = points.filter((p) => p.covered).length;
        onDone({ points, self: true, feedback: "", status: n === points.length ? "green" : n ? "yellow" : "red" });
      },
    }, "Оценить ответ"));
}

function verdictPoints(points) {
  let delay = 180;
  let gap = 110;
  return h("ul", { class: "points" }, points.map((p) => {
    const li = h("li", { class: p.covered ? "yes" : "no" }, icon(p.covered ? "check" : "cross"),
      h("span", {}, h("span", { class: "sr" }, p.covered ? "Есть: " : "Упущено: "), p.text));
    li.style.animationDelay = `${delay}ms`;
    delay += gap;
    gap = Math.max(40, gap - 25); // a wave, not a metronome
    return li;
  }));
}

export function lesson({ lecture, topic, audio, history, onGrade, onNext, hasNext, onClose }) {
  const root = h("article", { class: "lesson" });
  const heading = () => h("h2", { tabindex: "-1" }, topic.title);
  const show = (...nodes) => {
    root.replaceChildren(...nodes.flat().filter(Boolean));
    if (root.isConnected) { root.querySelector("h2").focus({ preventScroll: true }); root.closest("dialog")?.scrollTo(0, 0); }
  };
  const listen = () => listenButtons(topic, audio);

  function read() {
    show(heading(), slideNote(topic.slides), listen(),
      !topic.parts && h("p", { class: "explain" }, topic.explanation),
      topic.parts?.map((p) => h("section", { class: "part" }, p.heading && h("h3", {}, p.heading), h("p", {}, p.text))),
      !topic.parts && topic.example && h("section", { class: "example" }, h("h3", {}, "Пример из лекции"), h("p", {}, topic.example)),
      topic.common_mistake && h("section", { class: "mistake" }, h("h3", {}, "Не перепутай"), h("p", {}, topic.common_mistake)),
      h("div", { class: "foot actions" },
        trusted(topic.quiz).length > 0 && h("button", { type: "button", class: "button", onclick: test }, "Пройти тест"),
        h("button", { type: "button", class: trusted(topic.quiz).length ? "button quiet" : "button", onclick: check }, "Объяснить своими словами")));
  }

  function result(grade) {
    const right = grade.points.filter((p) => p.covered).length;
    onGrade({ kind: grade.self ? "self" : "text", right, total: grade.points.length });
    const again = h("button", { type: "button", class: "button", onclick: read }, "Повторить тему");
    const toMap = h("button", { type: "button", class: "button quiet", onclick: onClose }, "К карте");
    const next = hasNext() && h("button", { type: "button", class: grade.status === "green" ? "button" : "button quiet", onclick: onNext }, "Следующая тема");
    show(heading(), h("p", { class: `verdict ${grade.status}`, role: "status" }, h("span", {}, RESULT[grade.status])),
      grade.feedback && h("p", { class: "feedback" }, grade.feedback),
      grade.self && grade.status === "green" && h("p", { class: "feedback" }, "Ты оценил себя сам, поэтому тема пока не подтверждена. Завтра пройди тест с другими вопросами."), verdictPoints(grade.points),
      grade.status !== "green" && listen(),
      h("div", { class: "foot actions" }, grade.status !== "green" && again, next, toMap));
  }

  function test() {
    audio.watch(null);
    const source = topicTest(topic, history());
    root.replaceChildren(runQuiz(source, {
      result(answers) {
        const kind = source.result(answers) || "few";
        const [level, title] = TESTED[kind];
        const [review] = reviewsOf(answers);
        if (review) onGrade({ kind: review.kind, right: review.right, total: review.total });
        const now = stage(history());
        const explain = h("button", { type: "button", class: "button", onclick: check }, "Объяснить своими словами");
        const again = h("button", { type: "button", class: "button", onclick: read }, "Повторить тему");
        const next = hasNext() && h("button", { type: "button", class: "button quiet", onclick: onNext }, "Следующая тема");
        return h("div", { class: "lesson" }, heading(),
          h("p", { class: `verdict ${level}`, role: "status" }, h("span", {}, now === "proven" && kind === "pass" ? "Подтверждено" : title)),
          h("p", { class: "feedback" }, `${scoreText(answers)}. ${meaning(kind, answers, now)}`),
          h("div", { class: "foot actions" }, kind === "fail" ? again : now === "proven" ? null : explain, next, h("button", { type: "button", class: "button quiet", onclick: onClose }, "К карте")));
      },
    }));
    root.querySelector("h2").focus({ preventScroll: true });
    root.closest("dialog")?.scrollTo(0, 0);
  }

  function check() {
    const text = h("textarea", { rows: 7, maxlength: "1500", oninput: () => { hint.textContent = ""; }, "aria-label": "Твоё объяснение" });
    const hint = h("p", { class: "status", role: "alert" });
    const submit = h("button", { type: "submit", class: "button" }, "Проверить ответ");
    const back = h("button", { type: "button", class: "button quiet", onclick: read }, "Назад к уроку");
    const actions = h("div", { class: "actions" }, submit, back);
    const form = h("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        if (!text.value.trim()) { hint.textContent = "Напиши хотя бы одно предложение"; return text.focus(); }
        if (lecture.demo) return selfMode("В примере нет AI-проверки, сверь ответ сам.");
        submit.disabled = back.disabled = text.readOnly = true;
        submit.textContent = "Читаю ответ";
        form.classList.add("reading");
        let grade;
        try { grade = await api.answer(lecture.lecture_id, topic.id, text.value); }
        catch (error) { return selfMode(error.message); }
        result(grade);
      },
    }, h("p", { class: "explain" }, "Объясни другу, который пропустил лекцию. Хватит двух-трёх предложений."),
    h("div", { class: "paper" }, text), hint, actions);
    const selfMode = (reason) => {
      form.classList.remove("reading");
      text.readOnly = true;
      actions.remove();
      form.append(selfCheck(topic, result, reason));
    };
    audio.watch(null);
    show(heading(), form);
    text.focus();
  }

  read();
  return root;
}
