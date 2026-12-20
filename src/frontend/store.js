// Progress in the example stays in this browser. Progress in the student's own lectures goes to the server.
import * as api from "./api.js";
import { colour } from "./knowledge.js";
import { MS_PER_DAY } from "./memory.js";

const BATCH = 50; // the server takes no more at once
const key = (id) => `lecturemap:${id}`;

const toReview = ([at, kind, right, total]) => ({ at: (at * 1000) / MS_PER_DAY, kind, right, total });

/** { colours: topic -> colour, reviews: topic -> history of answers }. */
export function load({ demo, lecture_id: id, progress, reviews }) {
  const rows = Object.entries(reviews || {}).map(([topic, list]) => [topic, list.map(toReview)]);
  if (!demo) {
    // The colour always follows the history; the saved one is for topics without it.
    const fresh = Object.fromEntries(rows.filter(([, list]) => list.length).map(([topic, list]) => [topic, colour(list)]));
    return { colours: { ...progress, ...fresh }, reviews: Object.fromEntries(rows) };
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key(id)));
    return saved?.colours && saved.reviews ? saved : { colours: {}, reviews: {} };
  } catch { return { colours: {}, reviews: {} }; }
}

export function saver({ demo, lecture_id: id }, onProblem) {
  let unsaved = {};
  let reviews = []; // every answer with its result: the memory model is computed from them
  let busy = false;
  async function flush() {
    if (busy || (!Object.keys(unsaved).length && !reviews.length)) return;
    const [sending, answers] = [unsaved, reviews.slice(0, BATCH)];
    unsaved = {};
    reviews = reviews.slice(BATCH);
    busy = true;
    let failed = false;
    try { await api.saveProgress(id, sending, answers); }
    catch (e) {
      failed = true;
      unsaved = { ...sending, ...unsaved }; // goes along with the next answer
      reviews = [...answers, ...reviews];
      onProblem(e.message);
    }
    busy = false;
    if (failed) return;
    onProblem("");
    flush();
  }
  return (changes, all, answers = []) => {
    if (demo) {
      try { localStorage.setItem(key(id), JSON.stringify(all)); } catch { /* private window */ }
      return;
    }
    unsaved = { ...unsaved, ...changes };
    reviews = [...reviews, ...answers];
    flush();
  };
}
