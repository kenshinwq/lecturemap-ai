import assert from "node:assert/strict";
import { test } from "node:test";
import { experiment } from "../../src/frontend/experiment.js";
import { average, bayes, course, fitPace, influence, plan, recall, replay, retention, review, RULES, study, weigh } from "../../src/frontend/memory.js";

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const perfect = (at) => ({ at, right: 3, total: 3, kind: "quiz" });

test("after one half-life half is left, after two a quarter", () => {
  near(retention(3, 3), 0.5);
  near(retention(6, 3), 0.25);
  near(retention(-1, 3), 1);
  near(recall(null, 5), 0);
});

test("Bayes: a right answer out of four options raises 50% to 78%, not to 100%", () => {
  near(bayes(0.5, { right: 1, total: 1 }), 0.45 / 0.575);
  assert.ok(bayes(0.5, { right: 0, total: 1 }) < 0.15);
  assert.ok(bayes(0.5, { right: 1, total: 1, kind: "oral" }) > bayes(0.5, { right: 1, total: 1 }));
});

test("a spaced repetition lengthens the half-life, an immediate one does not", () => {
  const first = review(null, perfect(0));
  near(first.halfLife, 3);
  near(review(first, perfect(0)).halfLife, 3);
  assert.ok(review(first, perfect(3)).halfLife > review(first, perfect(1)).halfLife);
  assert.ok(review(first, { ...perfect(3), right: 0 }).halfLife < 3);
});

test("values stay in range whatever the answers are", () => {
  let state = null;
  for (let at = 0; at < 400; at += 7) {
    state = review(state, { at, right: at % 4, total: 3, kind: "quiz" });
    assert.ok(state.known > 0 && state.known <= 1 && state.halfLife >= 0.5 && state.halfLife <= 180);
  }
});

test("personal pace is found from the answers, and only when there are enough", () => {
  assert.deepEqual(fitPace([[perfect(0), perfect(2)]]), { pace: 1, based: 1, enough: false });
  const good = Array.from({ length: 12 }, () => [perfect(0), perfect(6), perfect(20)]);
  const bad = Array.from({ length: 12 }, () => [perfect(0), { ...perfect(2), right: 0 }, { ...perfect(3), right: 0 }]);
  assert.ok(fitPace(good).pace > 1.2);
  assert.ok(fitPace(bad).pace < 0.8);
});

test("influence counts direct and indirect dependents and survives a cycle", () => {
  const links = [["fk", "pk"], ["join", "fk"], ["left", "join"], ["x", "unknown"]];
  const got = influence(["pk", "fk", "join", "left"], links);
  assert.deepEqual([...got.values()], [3, 2, 1, 0]);
  assert.equal(influence(["a", "b"], [["a", "b"], ["b", "a"]]).get("a"), 1);
  near(weigh(3, 4), 2);
});

test("of two equal gaps the planner takes the one that holds more topics", () => {
  const topics = [{ id: "alias", weight: 1, state: null }, { id: "key", weight: 1.6, state: null }];
  assert.equal(plan(topics, { now: 0, exam: 1, perDay: 1 }).days[0].chosen[0], "key");
});

test("the plan keeps the daily limit and raises the forecast; skipped days lower it", () => {
  const topics = Array.from({ length: 12 }, (_, id) => ({ id, weight: 1, state: id % 2 ? replay([perfect(0)]) : null }));
  const options = { now: 1, exam: 10, perDay: 3 };
  const full = plan(topics, options);
  assert.equal(full.days.length, 9);
  assert.ok(full.days.every((d) => d.chosen.length <= 3));
  assert.ok(average(full.topics, 10) > average(topics, 10) + 0.2);
  const late = plan(topics, { ...options, skip: 3 });
  assert.ok(late.days.slice(0, 3).every((d) => !d.chosen.length));
  assert.ok(average(late.topics, 10) < average(full.topics, 10));
  const line = course(topics, full.days, 1, 10);
  near(line.at(-1)[1], average(full.topics, 10));
  assert.deepEqual(plan(topics, { now: 10, exam: 10, perDay: 3 }).days, []);
});

test("planning does not change its input", () => {
  const topics = Object.freeze([Object.freeze({ id: 1, weight: 1, state: Object.freeze(study(null, 0)) })]);
  plan(topics, { now: 1, exam: 5, perDay: 1 });
});

test("the experiment is repeatable and uses probabilities", () => {
  const [a, b] = [experiment({ students: 40 }), experiment({ students: 40 })];
  assert.deepEqual(a, b);
  assert.ok(a.plan.exam.mean > a.even.exam.mean && a.plan.later.mean > a.cram.later.mean);
  Object.values(a).forEach(({ exam, later }) => assert.ok(exam.low <= exam.mean && exam.mean <= 1 && later.mean < exam.mean));
});
