import assert from "node:assert/strict";
import { test } from "node:test";
import { colour, count, expected, fromBank, outcome, passChance, queue, stage } from "../../src/frontend/knowledge.js";

const quiz = (at, right, total) => ({ at, kind: "quiz", right, total });
const text = (at, right, total) => ({ at, kind: "text", right, total });

test("five right answers in a row or seven of eight pass, the second mistake ends the test", () => {
  assert.equal(outcome(3, 3, 10), null);
  assert.equal(outcome(5, 5, 10), "pass");
  assert.equal(outcome(5, 6, 10), null);
  assert.equal(outcome(7, 8, 10), "pass");
  assert.equal(outcome(0, 2, 10), "fail");
  assert.equal(outcome(4, 6, 10), "fail");
});

test("a topic with few questions cannot be passed by a test alone", () => {
  assert.equal(outcome(2, 2, 3), null);
  assert.equal(outcome(3, 3, 3), "few");
  assert.equal(outcome(2, 3, 3), "fail");
});

test("guessing almost never passes, knowledge usually does", () => {
  assert.ok(passChance(0.25) < 0.002);
  assert.ok(passChance(0.5) < 0.06);
  assert.ok(passChance(0.9) > 0.8);
  assert.ok(0.5 ** 3 > 2 * passChance(0.5)); // the old test: three of three
});

test("a repeated test starts with questions that were not asked", () => {
  const bank = ["a", "b", "c", "d", "e", "f", "g"];
  assert.deepEqual(fromBank(bank, [quiz(1, 5, 5), text(2, 1, 3)]).slice(0, 2), ["f", "g"]);
  assert.deepEqual(fromBank(bank, []), bank);
  assert.deepEqual(fromBank([], [quiz(1, 5, 5)]), []);
});

test("a topic is proven by an explanation or by a second test on another day", () => {
  assert.equal(stage([]), "new");
  assert.equal(stage([quiz(1, 1, 1)]), "started");
  assert.equal(stage([quiz(1, 5, 5)]), "passed");
  assert.equal(stage([quiz(1, 5, 5), quiz(1.01, 5, 5)]), "passed");
  assert.equal(stage([quiz(1, 5, 5), quiz(2, 7, 8)]), "proven");
  assert.equal(stage([text(1, 4, 5)]), "proven");
  assert.equal(stage([quiz(1, 5, 5), quiz(2, 5, 5), quiz(3, 0, 2)]), "gap");
  assert.equal(stage([text(1, 3, 3), quiz(2, 1, 1)]), "proven");
});

test("one slip does not turn a proven topic into a gap, and it must be confirmed again", () => {
  const slipped = [text(1, 3, 3), quiz(2, 0, 1)];
  assert.equal(stage(slipped), "passed");
  assert.equal(stage([...slipped, quiz(3, 0, 1)]), "gap");
  assert.equal(stage([...slipped, quiz(3, 5, 5)]), "proven");
});

test("the student's own mark proves nothing", () => {
  const self = (at, right, total) => ({ at, kind: "self", right, total });
  assert.equal(stage([self(1, 5, 5), self(3, 5, 5)]), "started");
  assert.equal(stage([quiz(1, 5, 5), self(3, 5, 5)]), "passed");
  assert.equal(stage([self(1, 1, 4)]), "gap");
});

test("the colour follows the stage", () => {
  assert.deepEqual([[], [quiz(1, 5, 5)], [quiz(1, 0, 2)], [quiz(1, 3, 5)], [text(1, 3, 3)]].map(colour), ["none", "yellow", "red", "yellow", "green"]);
  assert.deepEqual(count([{ reviews: [] }, { reviews: [quiz(1, 1, 1)] }, { reviews: [quiz(1, 5, 5)] }, { reviews: [text(1, 2, 2)] }]), { proven: 1, passed: 1, gap: 1, new: 1 });
});

test("the forecast of a mock exam is between guessing and knowing", () => {
  const known = { state: { at: 0, known: 1, halfLife: 10 } };
  assert.equal(expected([{ state: null }], 0).mean, 0.25);
  assert.equal(expected([known], 0).mean, 0.9);
  const wide = expected([known, { state: null }], 0);
  const narrow = expected(Array.from({ length: 20 }, (_, i) => (i % 2 ? known : { state: null })), 0);
  assert.ok(narrow.high - narrow.low < wide.high - wide.low && narrow.low < narrow.mean && narrow.mean < narrow.high);
});

test("failed topics go before passed ones that wait for the second proof", () => {
  const history = { a: [quiz(1, 5, 5)], b: [quiz(1, 3, 5)], c: [quiz(1, 0, 2)], d: [], e: [text(1, 3, 3)] };
  const { gaps, fresh, confirm } = queue(Object.keys(history), (t) => colour(history[t]), (t) => history[t]);
  assert.deepEqual([gaps, fresh, confirm], [["c", "b"], ["d"], ["a"]]);
});
