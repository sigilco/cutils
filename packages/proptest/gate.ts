// scriptc coverage gate — exercises the full @cutils/proptest public surface.
// scripts/scriptc-gate.sh requires `compile statically (100%)` here.

import {
  Arbitrary,
  Rng,
  arrayOf,
  assert,
  boolean,
  check,
  filter,
  float,
  int,
  integer,
  map,
  oneOf,
  pair,
  record,
  string,
  tuple,
} from "./src/index.ts";
import type { Failure, RunOptions, RunResult, RunStatus, Value } from "./src/index.ts";

// The RNG.
const rng: Rng = new Rng(1234);
const next: number = rng.next();
const seed: number = rng.seed();
const f: number = rng.float();
const i: number = rng.int(0, 10);
const b: boolean = rng.bool();
const picked: string = rng.pick(["a", "b"]);
const shuffled: string[] = rng.shuffle(["a", "b", "c"]);

// A passing property.
const passOpts: RunOptions = { numRuns: 50, seed: 7 };
const passRes: RunResult = check(
  int(0, 100),
  (v: Value): string | null => {
    return Number(v) >= 0 && Number(v) <= 100 ? null : "out of range";
  },
  passOpts,
  null,
);
const passStatus: RunStatus = passRes.status;
if (passStatus !== "passed" || passRes.counterexample !== null) {
  throw new Error("gate: expected a passing run");
}

// A failing property that shrinks to the boundary.
const failOpts: RunOptions = { numRuns: 200, seed: 42 };
const failRes: RunResult = check(
  int(0, 1000),
  (v: Value): string | null => {
    return Number(v) < 500 ? null : "too big";
  },
  failOpts,
  null,
);
if (failRes.status !== "failed") {
  throw new Error("gate: expected a failing run");
}
const failure: Failure | null = failRes.failure;
if (failure === null || failure.message !== "too big") {
  throw new Error("gate: unexpected failure");
}
if (Number(failRes.counterexample) !== 500) {
  throw new Error("gate: expected the shrunk boundary");
}

// The onCase observer.
let seen = 0;
check(
  int(0, 5),
  (): string | null => null,
  { numRuns: 7, seed: null },
  (): void => {
    seen++;
  },
);
if (seen !== 7) {
  throw new Error("gate: onCase should fire once per case");
}

// assert throws on a failing run.
let caught = "";
try {
  assert(
    int(0, 100),
    (v: Value): string | null => {
      return Number(v) < 10 ? null : "too big";
    },
    { numRuns: 100, seed: 3 },
    null,
  );
} catch (e) {
  caught = String(e);
}
if (caught.indexOf("property failed") < 0) {
  throw new Error("gate: assert should throw");
}

// assert returns the result on a passing run.
const okRes: RunResult = assert(
  int(0, 10),
  (): string | null => null,
  { numRuns: 10, seed: null },
  null,
);
if (okRes.status !== "passed") {
  throw new Error("gate: assert should pass");
}

// Every arbitrary.
const intArb = int(0, 10);
const integerArb = integer();
const floatArb = float(-1, 1);
const boolArb = boolean();
const stringArb = string(5);
const oneOfArb = oneOf(["a", "b"]);
const arrayArb = arrayOf(int(0, 10), 4);
const tupleArb = tuple([int(0, 10), string(3)]);
const pairArb = pair(int(0, 10), boolean());
const recordArb = record({ a: int(0, 10), b: boolean() });
const mappedArb = map(int(0, 10), (v: Value): Value => Number(v) * 2, null);
const mappedWithShrinkArb = map(
  int(0, 10),
  (v: Value): Value => Number(v) * 2,
  (v: Value): Value[] => (Number(v) > 0 ? [Number(v) - 2] : []),
);
const filteredArb = filter(int(0, 100), (v: Value): boolean => Number(v) % 2 === 0);

const arbitraries = [
  intArb,
  integerArb,
  floatArb,
  boolArb,
  stringArb,
  oneOfArb,
  arrayArb,
  tupleArb,
  pairArb,
  recordArb,
  mappedArb,
  mappedWithShrinkArb,
  filteredArb,
];
for (let a = 0; a < arbitraries.length; a++) {
  const arb: Arbitrary = arbitraries[a];
  const generated: Value = arb.generate(rng);
  const shrinks: Value[] = arb.shrink(generated);
  if (shrinks.length < 0) {
    throw new Error("gate: unreachable");
  }
}

// oneOf with an empty list throws.
let emptyErr = "";
try {
  oneOf([]);
} catch (e) {
  emptyErr = String(e);
}
if (emptyErr === "") {
  throw new Error("gate: oneOf should throw on an empty list");
}

// Keep the RNG results observable so the gate cannot drop them.
if (next < 0 || seed < 0 || f < 0 || i < 0 || !b || picked === "" || shuffled.length !== 3) {
  throw new Error("gate: unexpected rng output");
}
