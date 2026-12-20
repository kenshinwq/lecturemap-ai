// Questions that the student reported as wrong. The AI can make mistakes, so such a question is not asked again here.
const KEY = "lecturemap:flagged";
const MAX = 200;

function read() {
  try { const list = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(list) ? list : []; } catch { return []; }
}
export function flag({ question }) {
  try { localStorage.setItem(KEY, JSON.stringify([...read(), question].slice(-MAX))); }
  catch (error) { console.warn("The report is not saved", error); }
}
export function trusted(quiz) {
  const bad = new Set(read());
  return (quiz || []).filter((q) => !bad.has(q.question));
}
