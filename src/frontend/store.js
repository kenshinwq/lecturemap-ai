// Progress in the example stays in this browser. Progress in the student's own lectures goes to the server.
import * as api from "./api.js";

const key = (id) => `lecturemap:${id}`;

export function load({ demo, lecture_id: id, progress }) {
  if (!demo) return progress || {};
  try { return JSON.parse(localStorage.getItem(key(id))) || {}; } catch { return {}; }
}

export function saver({ demo, lecture_id: id }, onProblem) {
  let unsaved = {};
  let busy = false;
  async function flush() {
    if (busy || !Object.keys(unsaved).length) return;
    const sending = unsaved;
    unsaved = {};
    busy = true;
    let failed = false;
    try { await api.saveProgress(id, sending); }
    catch (e) {
      failed = true;
      unsaved = { ...sending, ...unsaved }; // goes along with the next answer
      onProblem(e.message);
    }
    busy = false;
    if (failed) return;
    onProblem("");
    flush();
  }
  return (changes, all) => {
    if (demo) {
      try { localStorage.setItem(key(id), JSON.stringify(all)); } catch { /* private window */ }
      return;
    }
    unsaved = { ...unsaved, ...changes };
    flush();
  };
}
