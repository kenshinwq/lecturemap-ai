// Turns the answer of GET /study into courses that the plan, the map and the memory screen can use. No DOM.
import { fitPace, influence, MS_PER_DAY, plan, recall, replay, weigh } from "./memory.js";

export const WITHOUT_EXAM = 14; // days the plan looks ahead when there is no exam date
export const SHARP = 0.7;
export const FADING = 0.4;
const EXAM_HOUR = 9;

const startOfDay = (ms) => new Date(ms).setHours(0, 0, 0, 0);
export const sameDay = (a, b) => startOfDay(a) === startOfDay(b);
export const examTime = (date) => new Date(`${date}T0${EXAM_HOUR}:00`).getTime();
export const daysLeft = (date, now) => Math.round((startOfDay(examTime(date)) - startOfDay(now)) / MS_PER_DAY);

const toReview = ([at, kind, right, total]) => ({ at: (at * 1000) / MS_PER_DAY, kind, right, total });

/** "green", "yellow", "red" by what the student remembers now, "none" when it was never checked. */
export function level(topic, at) {
  if (!topic.state) return "none";
  const now = recall(topic.state, at);
  return now >= SHARP ? "green" : now >= FADING ? "yellow" : "red";
}

export function build({ courses }, now = Date.now()) {
  const histories = courses.flatMap((c) => c.lectures.flatMap((l) => l.topics.map((t) => t.reviews.map(toReview))));
  const pace = fitPace(histories);
  return { pace, courses: courses.map((course) => {
    const lectures = course.lectures.map((l, i) => ({ ...l, n: i + 1 }));
    const raw = lectures.flatMap((l) => l.topics.map((t) => ({ ...t, ref: `${l.lecture_id}/${t.id}`, lecture: l })));
    const known = new Set(raw.map((t) => t.ref));
    const links = Object.values(course.links).flat().map((x) => x.split(">")).filter(([a, b]) => known.has(a) && known.has(b));
    const holds = influence(raw.map((t) => t.ref), links);
    const topics = raw.map((t) => {
      const reviews = t.reviews.map(toReview);
      return { ...t, id: t.ref, topicId: t.id, reviews, state: replay(reviews, pace.pace), holds: holds.get(t.ref), weight: weigh(holds.get(t.ref), raw.length),
        doneToday: reviews.some((r) => (r.kind !== "quiz" || r.total > 1) && sameDay(r.at * MS_PER_DAY, now)) }; // one question of a big test is not a repetition
    });
    const future = course.exam && examTime(course.exam) > now;
    const at = now / MS_PER_DAY;
    return { title: course.title, lectures, topics, links, linked: Object.keys(course.links), mocks: (course.mocks || []).map(([time, right, total, forecast]) => ({ at: (time * 1000) / MS_PER_DAY, right, total, forecast })), pace: pace.pace, now: at, date: future ? course.exam : null,
      exam: future ? examTime(course.exam) / MS_PER_DAY : at + WITHOUT_EXAM, left: future ? daysLeft(course.exam, now) : null };
  }) };
}

export function schedule(course, perDay, skip = 0) {
  return plan(course.topics, { now: course.now, exam: course.exam, perDay, pace: course.pace, skip, done: course.topics.filter((t) => t.doneToday).length });
}

/** The course to open first: the nearest exam, then the newest lecture. */
export const first = (courses) => [...courses].filter((c) => c.topics.length)
  .sort((a, b) => Number(!a.date) - Number(!b.date) || a.exam - b.exam || (b.lectures.at(-1)?.created_at || 0) - (a.lectures.at(-1)?.created_at || 0))[0];

const word = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
export const percent = (x) => `${Math.round(x * 100)}%`;

export function reason(topic, at) {
  const held = topic.holds ? `, на этой теме ${word(topic.holds, "держится", "держатся", "держится")} ${topic.holds} ${word(topic.holds, "тема", "темы", "тем")}` : "";
  return topic.state ? `Помнишь на ${percent(recall(topic.state, at))}${held}` : `Ещё не проверял${held}`;
}

const CHOICE = 6; // a ticket is drawn from this many weakest topics

/** Weak topics come first, and the same one is not asked twice in a row. */
export function draw(topics, now, previous, rand = Math.random) {
  const others = topics.filter((t) => t !== previous);
  const weak = [...(others.length ? others : topics)].sort((a, b) => b.weight * (1 - recall(b.state, now)) - a.weight * (1 - recall(a.state, now))).slice(0, CHOICE);
  return weak[Math.floor(rand() * weak.length)];
}
