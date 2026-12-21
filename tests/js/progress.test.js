import assert from "node:assert/strict";
import { test } from "node:test";
import { byStage, compare, days, fold, inAnswers, standing, week } from "../../src/frontend/progress.js";
import { sample } from "../../src/frontend/sample.js";
import { build, schedule } from "../../src/frontend/study.js";

const NOW = new Date("2026-12-20T15:00").getTime();
const { courses } = build(sample(NOW), NOW);
const [course] = courses;

test("progress by days uses only answers given by that day and ends with today", () => {
  const all = days(course.topics, course.now);
  assert.equal(all.length, 14);
  assert.deepEqual([all[0].proven, all[0].passed], [0, 0]);
  assert.equal(all.at(-1).at, course.now);
  assert.equal(all.at(-1).proven, standing(course, schedule(course, 4)).counts.proven);
});

test("a week counts new proofs and checks, not single questions of an exam", () => {
  const r = (ago, right, total) => ({ at: 100 - ago, kind: "quiz", right, total });
  const topics = [{ reviews: [r(10, 5, 5), r(3, 5, 5)] }, { reviews: [r(12, 5, 5), r(9, 5, 5), r(1, 0, 1)] }, { reviews: [] }];
  assert.deepEqual(week(topics, 100), { gained: 1, lost: 1, checks: 1, answers: 6 });
});

test("the advice names the most important thing first", () => {
  const state = standing(course, schedule(course, 4));
  assert.equal(Object.values(state.counts).reduce((a, b) => a + b), state.total);
  assert.equal(state.advice, "gap");
  assert.equal(standing(course, { ...schedule(course, 4), days: [] }).advice, "late");
  const done = { ...course, topics: [{ ...course.topics[0] }] };
  assert.equal(standing(done, schedule(done, 4)).advice, "ready");
});

test("topics go from the best known to the unknown", () => {
  const order = byStage(course.topics).map((x) => x.stage);
  assert.equal(order[0], "proven");
  assert.equal(order.at(-1), "new");
});

test("the result of a mock exam is compared with the range", () => {
  const range = { low: 0.5, high: 0.7 };
  assert.deepEqual([8, 12, 18].map((right) => compare({ right, total: 20 }, range)), ["below", "inside", "above"]);
});

test("the verdict of a mock exam agrees with the numbers on the screen", () => {
  const range = { low: 0.42, high: 0.63 }; // shown as "from 8 to 13" of 20
  assert.deepEqual(inAnswers(range, 20), [8, 13]);
  assert.deepEqual([7, 8, 13, 14].map((right) => compare({ right, total: 20 }, range)), ["below", "inside", "inside", "above"]);
});

test("a long day shows a few dots and the number of the rest", () => {
  const colours = Array.from({ length: 23 }, () => "done");
  assert.deepEqual(fold(colours.slice(0, 8)), { shown: colours.slice(0, 8), hidden: 0 });
  assert.deepEqual(fold(colours), { shown: colours.slice(0, 7), hidden: 16 });
});

test("the example has mock exams for the session screen", () => {
  assert.deepEqual(courses.map((c) => c.mocks.length), [2, 1, 0]);
  assert.equal(course.mocks[1].forecast, 56);
});
