import * as auth from "./auth.js";
import { API } from "./config.js";

export const ready = Boolean(API);

async function call(path, { method = "GET", body, keepalive } = {}) {
  const headers = { authorization: `Bearer ${await auth.token()}`, ...(body && { "content-type": "application/json" }) };
  let response, payload;
  try {
    response = await fetch(API + path, { method, headers, keepalive, body: body && JSON.stringify(body) });
    payload = await response.json();
  } catch {
    throw new Error("Нет связи с сервером. Проверь интернет и попробуй ещё раз.");
  }
  if (response.status === 401) { auth.signOut(); throw new Error("Войди в аккаунт ещё раз."); }
  if (!response.ok || !payload.success) throw new Error(payload.error || payload.message || "Сервер не ответил.");
  return payload.data;
}

export const mine = () => call("/lectures");
export const create = (body) => call("/lectures", { method: "POST", body });
export const get = (id) => call(`/lectures/${encodeURIComponent(id)}`);
export const answer = (id, topic, text) =>
  call(`/lectures/${encodeURIComponent(id)}/topics/${encodeURIComponent(topic)}/answer`, { method: "POST", body: { answer: text } });
export const saveProgress = (id, topics) =>
  call(`/lectures/${encodeURIComponent(id)}/progress`, { method: "PUT", body: { topics }, keepalive: true });

export async function demo() {
  const response = await fetch("demo/lecture.json");
  return response.json();
}

export function upload(target, file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    Object.entries(target.fields).forEach(([k, v]) => form.append(k, v));
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", target.url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Файл «${file.name}» не загрузился.`)));
    xhr.onerror = () => reject(new Error(`Файл «${file.name}» не загрузился. Проверь интернет.`));
    xhr.send(form);
  });
}
