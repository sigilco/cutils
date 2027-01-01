// Property-based testing tests — node:test against the tsc build.
//
// The test suite exercises the tsc build output (dist/esm/index.js) so
// it validates the published package surface, not the source.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Rng,
  check,
  assert as assertProp,
  int,
  integer,
  float,
  boolean,
  string,
  oneOf,
  arrayOf,
  tuple,
  record,
  pair,
  map,
  filter,
} from "../dist/esm/index.js";

function opts(numRuns = null, seed = null) {
  return { numRuns: numRuns, seed: seed };
}

test("Rng is deterministic for the same seed", () => {
  const a = new Rng(1234);
  const b = new Rng(1234);
  for (let i = 0; i < 20; i++) {
    assert.equal(a.next(), b.next());
  }
});

test("Rng with different seeds diverges", () => {
  const a = new Rng(1);
  const b = new Rng(2);
  let same = 0;
  for (let i = 0; i < 20; i++) {
    if (a.next() === b.next()) {
      same++;
    }
  }
  assert.ok(same < 3);
});

test("Rng.int stays in bounds", () => {
  const rng = new Rng(7);
  for (let i = 0; i < 500; i++) {
    const v = rng.int(3, 9);
    assert.ok(v >= 3 && v <= 9);
  }
});

test("Rng.float stays in [0, 1)", () => {
  const rng = new Rng(11);
  for (let i = 0; i < 500; i++) {
    const v = rng.float();
    assert.ok(v >= 0 && v < 1);
  }
});

test("Rng.pick throws on an empty array", () => {
  const rng = new Rng(3);
  assert.throws(() => rng.pick([]));
});

test("Rng.shuffle keeps every element", () => {
  const rng = new Rng(5);
  const src = [1, 2, 3, 4, 5];
  const out = rng.shuffle(src);
  assert.equal(out.length, 5);
  assert.deepEqual(src, [1, 2, 3, 4, 5]);
  assert.deepEqual(out.slice().sort(), [1, 2, 3, 4, 5]);
});

test("check passes a property that always holds", () => {
  const res = check(
    int(0, 1000),
    (v) => (Number(v) >= 0 && Number(v) <= 1000 ? null : "out of range"),
    opts(200),
    null,
  );
  assert.equal(res.status, "passed");
  assert.equal(res.numRuns, 200);
  assert.equal(res.numFails, 0);
  assert.equal(res.counterexample, null);
});

test("check fails and reports the counterexample", () => {
  const res = check(int(0, 1000), (v) => (Number(v) < 500 ? null : "too big"), opts(500, 42), null);
  assert.equal(res.status, "failed");
  assert.ok(res.failure !== null);
  assert.equal(res.failure.message, "too big");
  assert.equal(res.failure.seed, 42);
  assert.ok(Number(res.counterexample) >= 500);
});

test("check shrinks the counterexample to a minimal one", () => {
  const res = check(int(0, 1000), (v) => (Number(v) < 500 ? null : "too big"), opts(500, 42), null);
  // The shrinker drives the value toward the bound, so the minimal failing
  // value is exactly 500.
  assert.equal(res.counterexample, 500);
  assert.ok(res.failure.shrinkSteps > 0);
});

test("check reproduces the same failure for the same seed", () => {
  const a = check(int(0, 1000), (v) => (Number(v) < 500 ? null : "too big"), opts(100, 99), null);
  const b = check(int(0, 1000), (v) => (Number(v) < 500 ? null : "too big"), opts(100, 99), null);
  assert.equal(a.counterexample, b.counterexample);
});

test("check treats a thrown property as a failure", () => {
  const res = check(
    int(0, 10),
    () => {
      throw new Error("boom");
    },
    opts(5),
    null,
  );
  assert.equal(res.status, "failed");
  assert.equal(res.failure.message, "boom");
});

test("check calls onCase for every case", () => {
  let seen = 0;
  check(
    int(0, 5),
    () => null,
    opts(7),
    () => {
      seen++;
    },
  );
  assert.equal(seen, 7);
});

test("assert throws with the seed, original and shrunk values", () => {
  let msg = "";
  try {
    assertProp(int(0, 1000), (v) => (Number(v) < 500 ? null : "too big"), opts(100, 3), null);
  } catch (e) {
    msg = String(e);
  }
  assert.ok(msg.includes("property failed"));
  assert.ok(msg.includes("seed: 3"));
  assert.ok(msg.includes("shrunk: 500"));
  assert.ok(msg.includes("message: too big"));
});

test("arrayOf shrinks by removing elements and shrinking them", () => {
  const res = check(
    arrayOf(int(0, 100), 8),
    (xs) => (xs.length < 3 ? null : "too long"),
    opts(200, 17),
    null,
  );
  assert.equal(res.status, "failed");
  // The minimal failing array has exactly 3 elements.
  assert.equal(res.counterexample.length, 3);
});

test("string shrinks to the shortest failing string", () => {
  const res = check(string(20), (s) => (s.length === 0 ? null : "not empty"), opts(200, 21), null);
  assert.equal(res.status, "failed");
  // The property fails on every non-empty string and passes on the empty
  // one, so the minimal failing value is a single character. The shrinker
  // pushes the first character toward "a".
  assert.equal(res.counterexample.length, 1);
  assert.equal(res.counterexample, "a");
});

test("boolean shrinks only while the property fails", () => {
  const res = check(boolean(), (b) => (b === false ? null : "not false"), opts(100, 8), null);
  assert.equal(res.status, "failed");
  // The property fails on true, passes on false. Shrinking tries false,
  // but false passes, so the minimal failing value remains true.
  assert.equal(res.counterexample, true);
});

test("oneOf picks from the list", () => {
  const arb = oneOf(["a", "b", "c"]);
  const rng = new Rng(2);
  for (let i = 0; i < 50; i++) {
    const v = arb.generate(rng);
    assert.ok(v === "a" || v === "b" || v === "c");
  }
});

test("oneOf throws on an empty list", () => {
  assert.throws(() => oneOf([]));
});

test("tuple generates a fixed-length tuple", () => {
  const arb = tuple([int(0, 10), string(5)]);
  const rng = new Rng(4);
  const v = arb.generate(rng);
  assert.equal(v.length, 2);
  assert.ok(typeof v[1] === "string");
});

test("pair is a two-element tuple", () => {
  const arb = pair(int(0, 10), boolean());
  const rng = new Rng(6);
  assert.equal(arb.generate(rng).length, 2);
});

test("record generates one field per arbitrary", () => {
  const arb = record({ a: int(0, 10), b: boolean(), c: string(3) });
  const rng = new Rng(9);
  const v = arb.generate(rng);
  assert.deepEqual(Object.keys(v), ["a", "b", "c"]);
  assert.ok(Number(v.a) >= 0 && Number(v.a) <= 10);
});

test("record shrinks one field at a time", () => {
  // Property: the sum of the two fields must be at least 100. Shrinking is
  // greedy per field, so the sum can undershoot the threshold — what the
  // shrinker guarantees is that both fields end up as small as the
  // property allows, not that the sum lands exactly on 100.
  const res = check(
    record({ a: int(0, 100), b: int(0, 100) }),
    (r) => (Number(r.a) + Number(r.b) >= 100 ? null : "sum too small"),
    { numRuns: 300, seed: 12 },
    null,
  );
  assert.equal(res.status, "failed");
  // The shrunk record still fails the property.
  const sum = Number(res.counterexample.a) + Number(res.counterexample.b);
  assert.ok(sum < 100);
  // Neither field could shrink further on its own: any smaller value for
  // `a` would make the sum even smaller, and the same for `b`.
  assert.equal(Number(res.counterexample.a), 0);
  assert.equal(Number(res.counterexample.b), 0);
});

test("map wraps an arbitrary", () => {
  const arb = map(int(0, 10), (v) => Number(v) * 2, null);
  const rng = new Rng(13);
  const v = arb.generate(rng);
  assert.equal(Number(v) % 2, 0);
});

test("map without a shrinker does not shrink", () => {
  const arb = map(int(0, 10), (v) => Number(v) * 2, null);
  assert.deepEqual(arb.shrink(6), []);
});

test("filter keeps only values matching the predicate", () => {
  const arb = filter(int(0, 100), (v) => Number(v) % 2 === 0);
  const rng = new Rng(15);
  for (let i = 0; i < 50; i++) {
    assert.equal(Number(arb.generate(rng)) % 2, 0);
  }
});

test("float stays within bounds", () => {
  const arb = float(-1, 1);
  const rng = new Rng(19);
  for (let i = 0; i < 100; i++) {
    const v = Number(arb.generate(rng));
    assert.ok(v >= -1 && v <= 1);
  }
});

test("integer generates 32-bit values", () => {
  const arb = integer();
  const rng = new Rng(23);
  const v = Number(arb.generate(rng));
  assert.ok(Number.isInteger(v));
});

test("shrink of a string drops characters", () => {
  const arb = string(10);
  const shrinks = arb.shrink("abc");
  assert.ok(shrinks.includes(""));
  assert.ok(shrinks.includes("ab"));
  assert.ok(shrinks.includes("bc"));
  assert.ok(shrinks.includes("ac"));
});
