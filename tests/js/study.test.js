import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { RESULT } from "../../src/frontend/experiment-result.js";
import { sample } from "../../src/frontend/sample.js";
import { build, daysLeft, draw, first, level, reason, schedule } from "../../src/frontend/study.js";

const NOW = new Date("2026-12-20T15:00").getTime();
const { courses: [course], pace } = build(sample(NOW), NOW);

test("the exam date turns into whole days, whatever the time of day", () => {
  assert.equal(course.left, 9);
  assert.equal(daysLeft("2026-12-21", new Date("2026-12-20T23:59").getTime()), 1);
  assert.equal(daysLeft("2026-12-20", NOW), 0);
});

test("a past or missing exam gives a plan for two weeks", () => {
  const data = sample(NOW);
  const [late] = build({ courses: [{ ...data.courses[0], exam: "2026-12-01" }] }, NOW).courses;
  assert.equal(late.left, null);
  assert.equal(schedule(late, 4).days.length, 14);
});

test("topics know what they hold and how well they are remembered", () => {
  const key = course.topics.find((t) => t.title === "Первичный ключ");
  assert.equal(key.holds, 5);
  assert.match(reason(key, course.now), /^Помнишь на \d+%, на этой теме держится 5 тем$/);
  assert.equal(level(course.topics.find((t) => t.title === "Гонки"), course.now), "none");
  assert.ok(pace.enough);
});

test("topics repeated today use up the daily limit", () => {
  const topics = course.topics.map((t, i) => ({ ...t, doneToday: i < 3 }));
  const { days } = schedule({ ...course, topics }, 4);
  assert.deepEqual([days[0].chosen.length, days[1].chosen.length], [1, 4]);
});

test("the subject with the nearest exam opens first, an empty one never", () => {
  const other = { ...course, title: "x", exam: course.exam - 3 };
  assert.equal(first([course, other, { ...other, topics: [], exam: 0 }]), other);
  assert.equal(first([]), undefined);
});

test("a ticket is a weak topic and is not repeated", () => {
  const all = Array.from({ length: 200 }, (_, i) => draw(course.topics, course.now, course.topics[16], () => (i % 100) / 100));
  assert.ok(all.every((t) => t !== course.topics[16] && level(t, course.now) !== "green"));
  assert.equal(draw([course.topics[0]], course.now, course.topics[0]), course.topics[0]);
});

test("the text about the experiment matches its numbers", () => {
  const { cram, even, plan } = RESULT;
  assert.ok(cram.exam.mean > plan.exam.mean && plan.exam.mean > even.exam.mean);
  assert.ok(plan.later.mean > even.later.mean && even.later.mean > cram.later.mean);
});

test("prepared questions of the example point to real places of the lecture", async () => {
  const read = async (name) => JSON.parse(await readFile(new URL(`../../src/frontend/demo/${name}`, import.meta.url), "utf8"));
  const topics = (await read("lecture.json")).map.sections.flatMap((s) => s.topics);
  (await read("questions.json")).flatMap((q) => q.places).forEach((p) =>
    assert.ok(topics.find((t) => t.id === p.topic).segments.some(([a, b]) => a <= p.start && p.start <= b)));
});
