// Progress lives in this browser only; the app has no accounts.
const key = (id) => `lecturemap:${id}`;

export function load(id) {
  try { return JSON.parse(localStorage.getItem(key(id))) || {}; } catch { return {}; }
}

export function save(id, progress) {
  try { localStorage.setItem(key(id), JSON.stringify(progress)); } catch { /* private window */ }
}
