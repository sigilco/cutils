// Model checker tests — node:test against the tsc build.
//
// The test suite exercises the tsc build output (dist/esm/index.js) so it
// validates the published package surface, not the source.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Model,
  Transition,
  TransitionGroup,
  checkModel,
  assertModel,
  makeTransition,
  jsonTransition,
  jsonGroup,
  encodeState,
  decodeState,
} from "../dist/esm/index.js";

// Builds a model from plain parts, so the test bodies stay readable.
function model(initial, groups, invariant, maxStates, maxDepth) {
  return new Model(initial, groups, invariant, maxStates, maxDepth);
}

function group(name, transitions) {
  return new TransitionGroup(name, transitions);
}

function transition(name, apply) {
  return new Transition(name, apply);
}

test("checkModel: simple counter that hits invariant violation", () => {
  const m = model(
    "0",
    [group("counter", [transition("inc", (s) => String(Number(s) + 1))])],
    (s) => Number(s) < 3,
    100,
    10,
  );
  const res = checkModel(m);
  assert.equal(res.status, "invariant-violated");
  assert.equal(res.counterexample.state, "3");
  assert.equal(res.counterexample.path.join(" -> "), "counter.inc -> counter.inc -> counter.inc");
  assert.equal(res.counterexample.depth, 3);
});

test("checkModel: counter that satisfies invariant within bound", () => {
  const m = model(
    "0",
    [group("counter", [transition("inc", (s) => String(Number(s) + 1))])],
    (s) => Number(s) <= 10,
    100,
    10,
  );
  const res = checkModel(m);
  assert.equal(res.status, "bound-reached");
  assert.equal(res.stateCount, 11); // 0 through 10
  assert.equal(res.maxDepth, 10);
  assert.equal(res.truncated, true);
});

test("checkModel: depth bound truncates", () => {
  const m = model(
    "0",
    [group("counter", [transition("inc", (s) => String(Number(s) + 1))])],
    (s) => Number(s) < 100,
    1000,
    3,
  );
  const res = checkModel(m);
  assert.equal(res.status, "bound-reached");
  assert.equal(res.maxDepth, 3);
  assert.equal(res.truncated, true);
});

test("checkModel: state bound truncates", () => {
  const m = model(
    "0",
    [group("counter", [transition("inc", (s) => String(Number(s) + 1))])],
    (s) => Number(s) < 1000,
    5,
    100,
  );
  const res = checkModel(m);
  assert.equal(res.status, "bound-reached");
  assert.equal(res.stateCount, 5);
  assert.equal(res.truncated, true);
});

test("checkModel: null bounds fall back to the defaults", () => {
  const m = model(
    "0",
    [group("counter", [transition("inc", (s) => String(Number(s) + 1))])],
    () => true,
    null,
    null,
  );
  const res = checkModel(m);
  // The default depth bound is 200, so the counter stops there.
  assert.equal(res.status, "bound-reached");
  assert.equal(res.maxDepth, 200);
  assert.equal(res.stateCount, 201);
});

test("checkModel: dead-end transitions stop exploring that path", () => {
  const m = model(
    "a",
    [
      group("main", [transition("to-b", (s) => (s === "a" ? "b" : null))]),
      group("side", [transition("grow", (s) => (s === "b" ? "bb" : null))]),
    ],
    (s) => s.length < 10,
    100,
    10,
  );
  const res = checkModel(m);
  // "a" -> "b" (main.to-b), "b" -> "bb" (side.grow); "a" has no side.grow
  // edge and "b" has no main.to-b edge, so the space is finite.
  assert.equal(res.status, "ok");
  assert.equal(res.stateCount, 3);
  assert.equal(res.maxDepth, 2);
});

test("assertModel throws on invariant violation with path", () => {
  const m = model(
    "0",
    [group("counter", [transition("inc", (s) => String(Number(s) + 1))])],
    (s) => Number(s) < 1,
    100,
    10,
  );
  let threw = false;
  let msg = "";
  try {
    assertModel(m);
  } catch (e) {
    threw = true;
    msg = String(e);
  }
  assert.ok(threw);
  assert.ok(msg.includes("invariant violated"));
  assert.ok(msg.includes("state: 1"));
  assert.ok(msg.includes("path: counter.inc"));
  assert.ok(msg.includes("depth: 1"));
});

test("makeTransition catches throws and returns null", () => {
  const t = makeTransition("bad", () => {
    throw new Error("not applicable");
  });
  assert.equal(t.apply("x"), null);
  const t2 = makeTransition("good", () => "ok");
  assert.equal(t2.apply("x"), "ok");
});

test("json-state: encode/decode roundtrip", () => {
  const val = { a: 1, b: [2, 3], c: { d: "x" } };
  const enc = encodeState(val);
  const dec = decodeState(enc);
  assert.deepEqual(dec, val);
});

test("jsonGroup and jsonTransition build working transitions", () => {
  const g = jsonGroup("math", [
    jsonTransition("inc", (s) => ({ n: s.n + 1 })),
    jsonTransition("dec", (s) => ({ n: s.n - 1 })),
  ]);
  assert.equal(g.name(), "math");
  assert.equal(g.transitions().length, 2);

  const s0 = encodeState({ n: 0 });
  const s1 = g.transitions()[0].apply(s0);
  assert.ok(s1 !== null);
  assert.deepEqual(decodeState(s1), { n: 1 });

  const sM1 = g.transitions()[1].apply(s0);
  assert.ok(sM1 !== null);
  assert.deepEqual(decodeState(sM1), { n: -1 });

  // invalid JSON returns null
  assert.equal(g.transitions()[0].apply("{bad"), null);
});

test("jsonGroup: an edge that returns null means no edge", () => {
  const g = jsonGroup("math", [jsonTransition("none", () => null)]);
  assert.equal(g.transitions()[0].apply(encodeState({ n: 0 })), null);
});

test("checkModel: branching transitions with deduplication", () => {
  const m = model(
    "0",
    [
      group("branch", [
        transition("to-a", (s) => (s === "0" ? "a" : null)),
        transition("to-b", (s) => (s === "0" ? "b" : null)),
      ]),
      group("loop", [
        transition("loop-a", (s) => (s === "a" ? "a" : null)),
        transition("loop-b", (s) => (s === "b" ? "b" : null)),
      ]),
    ],
    () => true,
    100,
    10,
  );
  const res = checkModel(m);
  // Should reach "a" and "b" only, deduplicated
  assert.equal(res.status, "ok");
  assert.equal(res.stateCount, 3); // 0, a, b
});

test("checkModel: transition count includes all explored edges", () => {
  const m = model(
    "0",
    [
      group("counter", [transition("inc", (s) => String(Number(s) + 1))]),
      group("also", [transition("dup", (s) => String(Number(s) + 1))]),
    ],
    (s) => Number(s) < 3,
    100,
    10,
  );
  const res = checkModel(m);
  // States 0, 1, 2 -> 3 states, each with 2 transitions explored = 6
  assert.equal(res.transitionCount, 6);
});

test("checkModel: the initial state is checked against the invariant", () => {
  const m = model("0", [group("g", [])], (s) => s !== "0", 100, 10);
  const res = checkModel(m);
  assert.equal(res.status, "invariant-violated");
  assert.equal(res.counterexample.state, "0");
  assert.deepEqual(res.counterexample.path, []);
  assert.equal(res.counterexample.depth, 0);
});
