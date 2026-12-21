// What the session screen shows about one subject or all of them. Pure functions: no DOM, no network.
import { STAGES, count, stage } from "./knowledge.js";
import { average, MS_PER_DAY } from "./memory.js";

const WEEK = 7;
const endOfDay = (day) => new Date(day * MS_PER_DAY).setHours(23, 59, 59, 999) / MS_PER_DAY;
const before = (topic, at) => ({ ...topic, reviews: topic.reviews.filter((r) => r.at <= at) });

/** How many topics were proven and passed at the end of each of the last days. Only answers given by then count. */
export function days(topics, now, length = 14) {
  return Array.from({ length }, (_, i) => {
    const at = Math.min(now, endOfDay(now - (length - 1 - i)));
    const { proven, passed } = count(topics.map((t) => before(t, at)));
    return { at, proven, passed };
  });
}

/** What changed in a week: topics that became proven, topics that fell back, checks made and questions answered. */
export function week(topics, now) {
  const then = now - WEEK;
  const was = topics.map((t) => stage(before(t, then).reviews) === "proven");
  const is = topics.map((t) => stage(t.reviews) === "proven");
  const recent = topics.flatMap((t) => t.reviews).filter((r) => r.at > then);
  return {
    gained: is.filter((yes, i) => yes && !was[i]).length,
    lost: was.filter((yes, i) => yes && !is[i]).length,
    checks: recent.filter((r) => r.kind !== "quiz" || r.total > 1).length,
    answers: recent.reduce((n, r) => n + r.total, 0),
  };
}

const ORDER = new Map([...STAGES, "started"].map((name, i) => [name, i]));
export const byStage = (topics) => topics.map((t) => ({ topic: t, stage: stage(t.reviews) })).sort((a, b) => ORDER.get(a.stage) - ORDER.get(b.stage));

/** The state of one subject and the one thing that matters most now. */
export function standing(course, plan) {
  const planned = new Set(plan.days.flatMap((d) => d.chosen));
  const counts = count(course.topics);
  const late = course.topics.filter((t) => !t.state && !planned.has(t.id)).length;
  const advice = late ? "late" : counts.gap ? "gap" : counts.new ? "new" : counts.passed ? "passed" : "ready";
  return { counts, late, advice, total: course.topics.length, now: average(course.topics, course.now), exam: average(plan.topics, course.exam), today: plan.days[0]?.chosen.length || 0 };
}

/** The range of a forecast in whole answers, as the student sees it. */
export const inAnswers = ({ low, high }, total) => [low, high].map((p) => Math.round(p * total));

/** Was the forecast right? The range covers 80% of attempts, so a result inside it is normal. */
export function compare({ right, total }, range) {
  const [from, to] = inAnswers(range, total);
  return right < from ? "below" : right > to ? "above" : "inside";
}

const MOST_DOTS = 8;
/** The dots of one day. A long day keeps a few of them and the number of the rest. */
export const fold = (dots) => (dots.length > MOST_DOTS
  ? { shown: dots.slice(0, MOST_DOTS - 1), hidden: dots.length - MOST_DOTS + 1 } : { shown: dots, hidden: 0 });
