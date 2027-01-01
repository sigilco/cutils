// ELF smoke entry for @cutils/proptest — built by `scriptc build` in
// test/elf.test.sh. The binary runs a shrinking property check and
// asserts the shrunk counterexamples, then prints OK.

import { Rng, check, assert, int, string, arrayOf, record } from "../src/index.ts";
import type { Value } from "../src/index.ts";

// RNG determinism: the same seed produces the same first value.
const a = new Rng(42);
const b = new Rng(42);
if (a.next() !== b.next()) {
  throw new Error("rng is not deterministic");
}

// A property that fails above 50 and shrinks to the boundary 51.
const passRes = check(
  int(0, 100),
  (v: Value): string | null => (Number(v) <= 50 ? null : "too big"),
  { numRuns: 100, seed: 7 },
  null,
);
if (passRes.status !== "failed") {
  throw new Error("expected failure above 50");
}
if (Number(passRes.counterexample) !== 51) {
  throw new Error("expected shrunk boundary 51, got " + passRes.counterexample);
}

// A string property: fails on non-empty strings, minimal failing is "a".
const strRes = check(
  string(10),
  (s: Value): string | null => (String(s).length === 0 ? null : "not empty"),
  { numRuns: 50, seed: 99 },
  null,
);
if (strRes.status !== "failed") {
  throw new Error("expected string failure");
}
if (String(strRes.counterexample).length !== 1) {
  throw new Error("expected minimal failing string length 1");
}

// An array property: fails on arrays with length >= 3.
const arrRes = check(
  arrayOf(int(0, 10), 5),
  (xs: Value): string | null => ((xs as Value[]).length < 3 ? null : "too long"),
  { numRuns: 50, seed: 17 },
  null,
);
if (arrRes.status !== "failed") {
  throw new Error("expected array failure");
}
if ((arrRes.counterexample as Value[]).length !== 3) {
  throw new Error("expected minimal failing array length 3");
}

// A record property: fails when sum < 10.
const recRes = check(
  record({ a: int(0, 10), b: int(0, 10) }),
  (r: Value): string | null => {
    const rec = r as { a: number; b: number };
    return Number(rec.a) + Number(rec.b) >= 10 ? null : "sum too small";
  },
  { numRuns: 50, seed: 12 },
  null,
);
if (recRes.status !== "failed") {
  throw new Error("expected record failure");
}
const rec = recRes.counterexample as { a: number; b: number };
const recSum = Number(rec.a) + Number(rec.b);
if (recSum >= 10) {
  throw new Error("expected sum < 10, got " + recSum);
}

// assert throws on failure.
let caught = false;
try {
  assert(
    int(0, 100),
    (v: Value): string | null => (Number(v) < 5 ? null : "too big"),
    { numRuns: 10, seed: 3 },
    null,
  );
} catch (e) {
  caught = String(e).indexOf("property failed") >= 0 && String(e).indexOf("shrunk: 5") >= 0;
}
if (!caught) {
  throw new Error("assert should throw with the shrunk value");
}

console.log("OK");
