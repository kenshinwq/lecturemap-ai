// Accounts: talks to Amazon Cognito. The password goes only there and is never stored.
import { AUTH } from "./config.js";

const KEY = "lecturemap:account";
const EARLY_MS = 60_000; // renew the token a little before it expires
const ERRORS = {
  NotAuthorizedException: "Неверная почта или пароль.",
  UserNotFoundException: "Неверная почта или пароль.",
  UsernameExistsException: "Аккаунт с этой почтой уже есть. Войди в него.",
  CodeMismatchException: "Код не подошёл. Проверь цифры.",
  ExpiredCodeException: "Код устарел. Запроси новый.",
  InvalidPasswordException: "Пароль: от 8 символов, нужны строчная латинская буква и цифра.",
  LimitExceededException: "Слишком много попыток. Подожди немного.",
  TooManyRequestsException: "Слишком много попыток. Подожди немного.",
  TooManyFailedAttemptsException: "Слишком много попыток. Подожди немного.",
  InvalidParameterException: "Проверь почту и пароль.",
  CodeDeliveryFailureException: "Письмо не отправилось. Проверь почту.",
};

export const ready = Boolean(AUTH);

async function cognito(action, body) {
  let response, payload;
  try {
    response = await fetch(AUTH.url, {
      method: "POST", body: JSON.stringify({ ClientId: AUTH.client, ...body }),
      headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": `AWSCognitoIdentityProviderService.${action}` },
    });
    payload = await response.json().catch(() => ({})); // some successful replies are empty
  } catch {
    throw new Error("Нет связи с сервером. Проверь интернет и попробуй ещё раз.");
  }
  if (response.ok) return payload;
  const code = (payload.__type || "").split("#").pop();
  throw Object.assign(new Error(ERRORS[code] || "Вход сейчас недоступен. Попробуй ещё раз."), { code });
}

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}

let account = read();
let renewing = null;

function set(value) {
  const changed = account?.email !== value?.email;
  account = value;
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value)); else localStorage.removeItem(KEY);
  } catch { /* private window: the account lasts until the tab is closed */ }
  if (changed) dispatchEvent(new Event("account"));
}

addEventListener("storage", (e) => {
  if (e.key !== KEY && e.key !== null) return;
  const before = account?.email;
  account = read();
  if (account?.email !== before) dispatchEvent(new Event("account"));
});

const fresh = (email, refresh, r) => ({ email, refresh: r.RefreshToken || refresh, access: r.AccessToken, until: Date.now() + r.ExpiresIn * 1000 });

export const email = () => (ready && account?.email) || null;

export async function signIn(mail, password) {
  const { AuthenticationResult: result } = await cognito("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: { USERNAME: mail, PASSWORD: password },
  });
  if (!result) throw new Error("Вход сейчас недоступен. Попробуй ещё раз.");
  set(fresh(mail, null, result));
}

export const signUp = (mail, password) =>
  cognito("SignUp", { Username: mail, Password: password, UserAttributes: [{ Name: "email", Value: mail }] });
export const confirm = (mail, code) => cognito("ConfirmSignUp", { Username: mail, ConfirmationCode: code });
export const resend = (mail) => cognito("ResendConfirmationCode", { Username: mail });
export const forgot = (mail) => cognito("ForgotPassword", { Username: mail });
export const reset = (mail, code, password) =>
  cognito("ConfirmForgotPassword", { Username: mail, ConfirmationCode: code, Password: password });

export function signOut() {
  const token = account?.refresh;
  set(null);
  if (token) cognito("RevokeToken", { Token: token }).catch((e) => console.warn("The session was not revoked", e));
}

async function renew() {
  const { email: mail, refresh } = account;
  try {
    const { AuthenticationResult: result } = await cognito("InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH", AuthParameters: { REFRESH_TOKEN: refresh },
    });
    if (account?.refresh === refresh) set(fresh(mail, refresh, result)); // the student may have left meanwhile
  } catch (e) {
    if (e.code !== "NotAuthorizedException") throw e; // a network drop must not end the session
    set(null);
  }
}

export async function token() {
  if (account && account.until < Date.now() + EARLY_MS) {
    renewing ||= renew().finally(() => { renewing = null; });
    await renewing;
  }
  if (!account) throw new Error("Войди в аккаунт.");
  return account.access;
}
