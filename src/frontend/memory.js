// The memory model. Pure functions: no DOM, no network, time is measured in days.
//
// 1. Forgetting: P(recall) = known * 2^(-t / halfLife), the half-life regression of Settles and Meeder (2016).
// 2. Known or guessed: Bayes' rule with slips and guesses, as in knowledge tracing (Corbett and Anderson, 1994).
// 3. Spacing: a review makes the half-life longer, and the more was forgotten before it, the longer (Cepeda et al., 2008).
// The starting numbers are assumptions based on those papers, not measurements of our own students.

export const RULES = Object.freeze({
  prior: 0.2, // Bayes starts here: the student was at the lecture
  slip: 0.1, // knows, but answers wrong
  guess: { quiz: 0.25, text: 0.05, oral: 0.05, self: 0.5 }, // four options; an explanation is hard to guess; own marks are kind
  learn: 0.2, // learned from the explanation shown after an answer
  study: 0.85, // learned from repeating the whole lesson
  firstHalfLife: [1, 3], // days: after a failed and after a perfect first test
  growth: 2.4,
  shrink: 0.75, // a failed review shortens the half-life: the lesson is read again, so not to zero
  limits: [0.5, 180],
  after: 0.5, // how much the plan cares about memory after the exam
  afterDays: 14,
  nearly: 0.9, // gains within 10% of the best count as equal
});
export const MS_PER_DAY = 86_400_000;

const clamp = (v, [min, max]) => Math.max(min, Math.min(max, v));

export const retention = (days, halfLife) => 2 ** (-Math.max(0, days) / halfLife);

/** Chance that the student can answer at this moment. A topic that was never checked counts as zero. */
export const recall = (state, at) => (state ? state.known * retention(at - state.at, state.halfLife) : 0);

/** Bayes' rule: how sure we are that the topic is known, after `right` correct answers out of `total`. */
export function bayes(before, { right, total, kind = "quiz" }) {
  const guess = RULES.guess[kind];
  const ifKnown = (1 - RULES.slip) ** right * RULES.slip ** (total - right);
  const ifNot = guess ** right * (1 - guess) ** (total - right);
  return (before * ifKnown) / (before * ifKnown + (1 - before) * ifNot);
}

function nextHalfLife(state, at, good, pace) {
  if (!state) return (RULES.firstHalfLife[0] + good * (RULES.firstHalfLife[1] - RULES.firstHalfLife[0])) * pace;
  const forgotten = 1 - retention(at - state.at, state.halfLife);
  return clamp(state.halfLife * (1 + RULES.growth * good * forgotten) * RULES.shrink ** (1 - good), RULES.limits);
}

/**
 * The share of right answers. A test stops at the second mistake, and that makes a plain share too low.
 * Without the answer that ended the test the estimate has no such bias (Haldane, 1945).
 */
export const share = ({ right, total, kind }) => (kind === "quiz" && total - right === 2 ? right / (total - 1) : right / total);

/** State after a test. `pace` is personal: above 1 the student forgets slower than average. */
export function review(state, { at, right, total, kind }, pace = 1) {
  const sure = bayes(Math.max(RULES.prior, recall(state, at)), { right, total, kind });
  return { at, known: sure + (1 - sure) * RULES.learn, halfLife: nextHalfLife(state, at, share({ right, total, kind }), pace) };
}

/** Expected state after repeating the lesson, before the result is known. Used for planning. */
export function study(state, at, pace = 1) {
  const before = recall(state, at);
  const known = before + (1 - before) * RULES.study;
  return { at, known, halfLife: nextHalfLife(state, at, known, pace) };
}

export const replay = (reviews, pace = 1) => reviews.reduce((state, r) => review(state, r, pace), null);

/** Personal pace: the value under which the student's real answers are most likely (maximum a posteriori). */
export function fitPace(histories, minimum = 5) {
  const repeated = histories.reduce((n, reviews) => n + Math.max(0, reviews.length - 1), 0);
  if (repeated < minimum) return { pace: 1, based: repeated, enough: false };
  const score = (pace) => {
    let sum = -(Math.log(pace) ** 2) / (2 * 0.5 ** 2); // most people are near 1
    histories.forEach((reviews) => {
      let state = null;
      reviews.forEach((r) => {
        if (state) {
          const p = recall(state, r.at);
          const answer = clamp(p * (1 - RULES.slip) + (1 - p) * RULES.guess[r.kind], [0.01, 0.99]);
          sum += r.right * Math.log(answer) + (r.total - r.right) * Math.log(1 - answer);
        }
        state = review(state, r, pace);
      });
    });
    return sum;
  };
  const grid = Array.from({ length: 41 }, (_, i) => 2 ** (-2 + i * 0.1)); // from 0.25 to 4
  return { pace: grid.reduce((best, p) => (score(p) > score(best) ? p : best)), based: repeated, enough: true };
}

/** How many topics stand on each one, directly or through others. `links` are [topic, what it needs]. */
export function influence(ids, links) {
  const above = new Map(ids.map((id) => [id, []]));
  links.forEach(([topic, needs]) => above.get(needs)?.push(topic));
  const reach = (id, seen = new Set()) => {
    above.get(id).forEach((next) => { if (!seen.has(next) && above.has(next)) { seen.add(next); reach(next, seen); } });
    return seen;
  };
  return new Map(ids.map((id) => [id, [...reach(id)].filter((other) => other !== id).length]));
}

export const weigh = (dependents, count) => 1 + dependents / Math.max(1, count - 1);

/** What the plan maximises: recall at the exam, and half as much recall two weeks after it. */
export const value = (state, exam) => recall(state, exam) + RULES.after * recall(state, exam + RULES.afterDays);

/**
 * Spends all repetitions until the exam where they help most. At every step it adds the one
 * (topic, day) pair with the largest gain, then looks again. A greedy solution: good, not always the best.
 * `skip` days are left empty; `done` repetitions were already made today.
 */
export function plan(topics, { now, exam, perDay, pace = 1, skip = 0, done = 0 }) {
  const count = Math.max(0, Math.ceil(exam - now));
  const load = Array.from({ length: count }, (_, i) => (i < skip ? perDay : i ? 0 : Math.min(done, perDay)));
  const follow = (state, days) => days.reduce((s, day) => study(s, now + day, pace), state);
  const options = (topic, days) => {
    const base = value(follow(topic.state, days), exam);
    return load.map((_, day) => (days.includes(day) ? 0
      : topic.weight * (value(follow(topic.state, [...days, day].sort((a, b) => a - b)), exam) - base)));
  };
  const need = topics.map((t) => t.weight * (1 - recall(t.state, now)));
  let rows = topics.map((topic) => ({ topic, days: [], gains: options(topic, []) }));
  for (let left = load.reduce((n, used) => n + perDay - used, 0); left > 0; left -= 1) {
    const free = rows.flatMap((row, i) => row.gains.map((gain, day) => ({ gain, i, day }))).filter((x) => load[x.day] < perDay);
    const top = free.reduce((max, x) => Math.max(max, x.gain), 0);
    if (top < 0.001) break;
    // Among almost equal choices the weakest topic goes first, on the earliest day.
    const best = free.filter((x) => x.gain >= top * RULES.nearly).reduce((a, b) => (need[b.i] - need[a.i] || a.day - b.day) > 0 ? b : a);
    load[best.day] += 1; // a local counter
    rows = rows.map((row, i) => {
      if (i !== best.i) return row;
      const days = [...row.days, best.day].sort((a, b) => a - b);
      return { ...row, days, gains: options(row.topic, days) };
    });
  }
  const upTo = (day) => rows.map(({ topic, days }) => ({ ...topic, state: follow(topic.state, days.filter((d) => d <= day)) }));
  return {
    days: load.map((_, day) => ({ at: now + day, chosen: rows.filter((r) => r.days.includes(day)).map((r) => r.topic.id), topics: upTo(day) })),
    topics: upTo(count),
  };
}

export const average = (topics, at) => topics.reduce((sum, t) => sum + recall(t.state, at), 0) / Math.max(1, topics.length);

/** Average recall over time when the plan is followed. Returns [time, value] points. */
export function course(topics, days, now, exam, steps = 4) {
  const at = (time) => days.filter((d) => d.at <= time + 1e-9).at(-1)?.topics || topics;
  const count = Math.max(1, Math.ceil((exam - now) * steps));
  return Array.from({ length: count + 1 }, (_, i) => {
    const time = Math.min(exam, now + i / steps);
    return [time, average(at(time), time)];
  });
}
