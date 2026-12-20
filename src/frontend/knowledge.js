// What counts as "knows the topic". Pure functions: no DOM, no network.
//
// The test is sequential (the idea of Wald, 1945): after every answer Bayes' rule says how sure we are,
// and the test stops as soon as the result is clear or a pass is out of reach.
// One passed test is not a proof yet: multiple choice checks recognition, and only for today.
import { bayes, recall, RULES } from "./memory.js";

export const TEST = Object.freeze({ min: 5, max: 8, sure: 0.99 });
const EXPLAINED = 0.8; // share of key points that a good explanation holds
const ANOTHER_DAY = 0.5; // days between two tests, so that the second one is not from short-term memory
const ENOUGH_SPREAD = 1.28; // 80% of results of a normal distribution

/** Always from the same start: a test must prove the topic by itself, not with the help of old results. */
export const sureness = (right, total) => bayes(RULES.prior, { right, total, kind: "quiz" });
const passes = (right, total) => total >= TEST.min && sureness(right, total) >= TEST.sure;

/** null while the next question is useful, then "pass", "fail" or "few" when the topic has too few questions. */
export function outcome(right, total, bank) {
  if (passes(right, total)) return "pass";
  const most = Math.min(TEST.max, bank);
  const best = Array.from({ length: most - total }, (_, i) => i + 1).some((more) => passes(right + more, total + more));
  if (best) return null;
  return right < total ? "fail" : total < most ? null : "few";
}

/** The chance to pass for a student who answers one question right with probability p. Exact, not simulated. */
export function passChance(p, bank = TEST.max) {
  const walk = (right, total) => {
    const end = total ? outcome(right, total, bank) : null;
    if (end) return Number(end === "pass");
    return p * walk(right + 1, total + 1) + (1 - p) * walk(right, total + 1);
  };
  return walk(0, 0);
}

/** Every repetition starts where the last one stopped, so the same questions come back as late as possible. */
export function fromBank(quiz, reviews) {
  if (!quiz.length) return [];
  const asked = reviews.filter((r) => r.kind === "quiz").reduce((n, r) => n + r.total, 0) % quiz.length;
  return [...quiz.slice(asked), ...quiz.slice(0, asked)];
}

const PROOF = {
  quiz: (r) => passes(r.right, r.total),
  text: (r) => r.right / r.total >= EXPLAINED,
  oral: (r) => r.right / r.total >= EXPLAINED,
  self: () => false, // the student's own mark helps the plan, but it proves nothing
};

function next({ now, since }, r) {
  if (PROOF[r.kind](r)) {
    const firm = r.kind !== "quiz" || now === "proven" || (now === "passed" && r.at - since >= ANOTHER_DAY);
    return { now: firm ? "proven" : "passed", since: now === "passed" ? since : r.at };
  }
  const wrong = r.total - r.right;
  if (!wrong) return now === "new" ? { now: "started", since: r.at } : { now, since };
  // One mistake can be a slip: a proven topic has to be confirmed again, but it is not a gap yet.
  return now === "proven" && wrong === 1 ? { now: "passed", since } : { now: "gap", since: r.at };
}

/** "new", "gap", "started" (too few answers), "passed" (one test) or "proven". `reviews` are in order of time. */
export const stage = (reviews) => reviews.reduce(next, { now: "new", since: 0 }).now;

/** The colour of a topic on the map of a lecture. */
export function colour(reviews) {
  const now = stage(reviews);
  if (now === "new") return "none";
  if (now === "proven") return "green";
  const last = reviews.at(-1);
  return now === "gap" && last.right * 2 < last.total ? "red" : "yellow";
}

/**
 * What to do next in a lecture: real gaps (the worst first), then topics never checked,
 * then passed ones that only wait for the second proof. `status` and `historyOf` describe one topic.
 */
export function queue(topics, status, historyOf) {
  const waits = (t) => status(t) === "yellow" && stage(historyOf(t)) === "passed";
  const only = (colour) => topics.filter((t) => status(t) === colour && !waits(t));
  return { gaps: [...only("red"), ...only("yellow")], fresh: only("none"), confirm: topics.filter(waits) };
}

export const STAGES = ["proven", "passed", "gap", "new"];
/** How many topics are at each stage. Topics with too few answers are counted with the gaps: they need work. */
export function count(topics) {
  const all = topics.map((t) => stage(t.reviews));
  return { proven: all.filter((x) => x === "proven").length, passed: all.filter((x) => x === "passed").length,
    gap: all.filter((x) => x === "gap" || x === "started").length, new: all.filter((x) => x === "new").length };
}

/** What the model expects from a mock exam: the mean share of right answers and the range for 80% of attempts. */
export function expected(topics, now) {
  const chances = topics.map((t) => { const p = recall(t.state, now); return p * (1 - RULES.slip) + (1 - p) * RULES.guess.quiz; });
  const n = Math.max(1, chances.length);
  const mean = chances.reduce((a, b) => a + b, 0) / n;
  const spread = (ENOUGH_SPREAD * Math.sqrt(chances.reduce((a, p) => a + p * (1 - p), 0))) / n;
  return { mean, low: Math.max(0, mean - spread), high: Math.min(1, mean + spread) };
}
