// Sign in, sign up, e-mail code and a forgotten password: one form that changes its fields.
import * as auth from "./auth.js";
import * as api from "./api.js";
import { h } from "./dom.js";
import { createGraph } from "./graph.js";

const PASSWORD_HINT = "От 8 символов, строчная латинская буква и цифра";

function input(name, label, props, hint) {
  const el = h("input", { name, required: true, ...props });
  return h("label", { class: "field" }, h("span", {}, label), el, hint && h("span", { class: "hint" }, hint));
}

const mailField = (value) => input("email", "Почта", { type: "email", autocomplete: "username", value });
const codeField = () => input("code", "Код из письма", { inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6}", maxlength: "6", title: "6 цифр" });
const passwordField = () => input("password", "Пароль", { type: "password", autocomplete: "current-password" });
const newPassword = () => input("password", "Новый пароль", { type: "password", autocomplete: "new-password", minlength: "8" }, PASSWORD_HINT);

export function accountPage(reason) {
  const root = h("section", { class: "account" });
  let mail = "";
  let secret = ""; // kept only until the e-mail is confirmed

  function screen({ title, lead, fields, button, submit, links = [] }, notice = "") {
    const status = h("p", { class: "status", role: "status" }, notice);
    const go = h("button", { class: "button wide", type: "submit" }, button);
    const attempt = async (work) => {
      go.disabled = true;
      status.textContent = "";
      try { await work(); }
      catch (e) { status.textContent = e.message; }
      go.disabled = false;
    };
    const form = h("form", {
      onsubmit: (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        attempt(() => submit({ ...data, email: data.email?.trim() }));
      },
    }, fields, go, status);
    const more = links.map(([text, action]) => h("button", { type: "button", class: "link", onclick: () => attempt(() => action(status)) }, text));
    root.replaceChildren(h("h1", {}, title), ...(lead ? [h("p", {}, lead)] : []), form, h("div", { class: "links" }, more));
    if (root.isConnected) form.querySelector("input:not([value])")?.focus();
  }

  const signIn = (notice) => screen({
    title: "Вход", lead: reason, fields: [mailField(mail), passwordField()], button: "Войти",
    async submit({ email, password }) {
      mail = email;
      try { await auth.signIn(email, password); }
      catch (e) {
        if (e.code !== "UserNotConfirmedException") throw e;
        secret = password;
        await auth.resend(email);
        confirm();
      }
    },
    links: [["Создать аккаунт", () => signUp()], ["Забыл пароль", () => forgot()]],
  }, notice);

  const signUp = () => screen({
    title: "Новый аккаунт", lead: "Лекции и прогресс будут с тобой на любом устройстве.",
    fields: [mailField(mail), newPassword()], button: "Создать аккаунт",
    async submit({ email, password }) {
      mail = email;
      await auth.signUp(email, password);
      secret = password;
      confirm();
    },
    links: [["У меня есть аккаунт", () => signIn()]],
  });

  const confirm = () => screen({
    title: "Проверь почту", lead: `Отправили код на ${mail}. Если письма нет, загляни в спам.`, fields: [codeField()], button: "Подтвердить",
    async submit({ code }) {
      await auth.confirm(mail, code);
      const password = secret;
      secret = "";
      try { await auth.signIn(mail, password); }
      catch { signIn("Почта подтверждена. Теперь войди."); }
    },
    links: [["Отправить код ещё раз", async (status) => { await auth.resend(mail); status.textContent = "Отправили новый код."; }], ["Другая почта", () => signUp()]],
  });

  const forgot = () => screen({
    title: "Новый пароль", lead: "Отправим код на почту аккаунта.", fields: [mailField(mail)], button: "Получить код",
    async submit({ email }) { mail = email; await auth.forgot(email); reset(); },
    links: [["Назад ко входу", () => signIn()]],
  });

  const reset = () => screen({
    title: "Новый пароль", lead: `Если аккаунт есть, код уже в письме на ${mail}.`, fields: [codeField(), newPassword()], button: "Сохранить пароль",
    async submit({ code, password }) {
      await auth.reset(mail, code, password);
      try { await auth.signIn(mail, password); }
      catch { signIn("Пароль изменён. Теперь войди."); }
    },
    links: [["Отправить код ещё раз", async (status) => { await auth.forgot(mail); status.textContent = "Отправили новый код."; }], ["Назад ко входу", () => signIn()]],
  });

  signIn();
  // The example lecture keeps the visitor company.
  const stage = h("div", { class: "window" });
  let graph = null;
  let gone = false;
  api.demo().then((data) => {
    if (gone) return;
    graph = createGraph(data, (topic) => { location.hash = `#/demo/${topic.id}`; });
    stage.append(graph.el);
  }).catch((error) => console.warn("The example did not load", error));
  return { el: h("div", { class: "entry" }, root, stage), leave() { gone = true; graph?.stop(); } };
}
