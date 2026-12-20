// A computer experiment: virtual students prepare for one exam in three ways, with the same number of repetitions.
// It shows how the model behaves. It is not evidence about real people.
import { outcome, TEST } from "./knowledge.js";
import { plan, recall, review, RULES, study } from "./memory.js";

export const SETUP = Object.freeze({ students: 1000, topics: 20, days: 30, perDay: 4, later: 14, spread: 0.35, difficulty: 0.7, familiar: 0.4, seed: 7 });
export const WAYS = ["cram", "even", "plan"];

/** Small seeded generator (mulberry32): the result is the same on every computer. */
export function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

function pick(way, day, topics, { days, perDay }) {
  if (way === "even") return Array.from({ length: perDay }, (_, i) => topics[(day * perDay + i) % topics.length]);
  if (way === "plan") { // a new plan every day; it does not know the student's real memory, only the answers
    const today = plan(topics, { now: day, exam: days, perDay }).days[0].chosen;
    return topics.filter((t) => today.includes(t.id));
  }
  // Everything in the last days: as many as possible, each topic at most once a day.
  const left = days * perDay - (days - 1 - day) * topics.length;
  return left > 0 ? topics.slice(0, Math.min(left, topics.length)) : [];
}

// The same test as on the site: it stops when the result is clear.
function quiz(real, at, rand) {
  let [right, total] = [0, 0];
  while (!total || !outcome(right, total, TEST.max)) {
    const remembers = rand() < recall(real, at);
    right += Number(rand() < (remembers ? 1 - RULES.slip : RULES.guess.quiz));
    total += 1;
  }
  return { at, right, total, kind: "quiz" };
}

// Every topic has its own difficulty and some are familiar from before. The student starts with one test of each topic.
function start(setup, rand) {
  const talent = Math.exp(normal(rand) * setup.spread);
  return Array.from({ length: setup.topics }, (_, id) => {
    const pace = talent * Math.exp(normal(rand) * setup.difficulty);
    const real = rand() < setup.familiar ? { at: 0, known: 0.9, halfLife: 14 * pace } : null;
    return { id, weight: 1, pace, real, state: review(null, quiz(real, 0, rand)) };
  });
}

// A short test first, then the lesson: so the answers show what was really forgotten.
function repeat(topic, day, rand) {
  const answer = quiz(topic.real, day, rand);
  return { ...topic, state: study(review(topic.state, answer), day), real: study(review(topic.real, answer, topic.pace), day, topic.pace) };
}

function student(way, setup, rand) {
  let topics = start(setup, rand);
  for (let day = 0; day < setup.days; day += 1) {
    const chosen = new Set(pick(way, day, topics, setup).map((t) => t.id));
    topics = topics.map((t) => (chosen.has(t.id) ? repeat(t, day, rand) : t));
  }
  const score = (at) => topics.reduce((sum, t) => sum + recall(t.real, at), 0) / topics.length;
  return [score(setup.days), score(setup.days + setup.later)];
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { mean: values.reduce((a, b) => a + b, 0) / values.length, low: quantile(sorted, 0.1), high: quantile(sorted, 0.9) };
}

export function experiment(options = {}) {
  const setup = { ...SETUP, ...options };
  return Object.fromEntries(WAYS.map((way) => {
    const rand = random(setup.seed); // every way gets the same students
    const results = Array.from({ length: setup.students }, () => student(way, setup, rand));
    return [way, { exam: summary(results.map((r) => r[0])), later: summary(results.map((r) => r[1])) }];
  }));
}
