// ELF smoke entry for @cutils/model — built by `scriptc build` in
// test/elf.test.sh. The binary exhaustively explores a counter model,
// asserts the reachable state count and the shortest counterexample path,
// then prints OK.

import {
  Model,
  Transition,
  TransitionGroup,
  assertModel,
  checkModel,
  decodeState,
  encodeState,
  jsonGroup,
  jsonTransition,
} from "../src/index.ts";
import type { StateId } from "../src/index.ts";

// An exhaustively-explored finite model: states 0..5, every transition
// applicable, invariant satisfied everywhere. The exploration is finite
// because the model stops at maxDepth.
const model = new Model(
  "0",
  [
    new TransitionGroup("counter", [
      new Transition("inc", (s: StateId): StateId | null => String(Number(s) + 1)),
    ]),
  ],
  (s: StateId): boolean => Number(s) <= 5,
  100,
  5,
);

const res = checkModel(model);
if (res.stateCount !== 6) {
  throw new Error("expected 6 states, got " + res.stateCount);
}
if (res.maxDepth !== 5) {
  throw new Error("expected maxDepth 5, got " + res.maxDepth);
}
if (res.status !== "bound-reached") {
  throw new Error("expected bound-reached, got " + res.status);
}

// A violation: the invariant is broken at 3, and assertModel must throw
// with the path.
let caught = false;
try {
  assertModel(
    new Model(
      "0",
      [
        new TransitionGroup("counter", [
          new Transition("inc", (s: StateId): StateId | null => String(Number(s) + 1)),
        ]),
      ],
      (s: StateId): boolean => Number(s) < 3,
      100,
      10,
    ),
  );
} catch (e) {
  caught = String(e).indexOf("state: 3") >= 0 && String(e).indexOf("depth: 3") >= 0;
}
if (!caught) {
  throw new Error("assertModel should have thrown with the path to 3");
}

// The JSON-state helpers work inside the native binary.
const group = jsonGroup("math", [
  jsonTransition("inc", (s: unknown): unknown => ({ n: Number((s as { n: number }).n) + 1 })),
]);
const next = group.transitions()[0].apply(encodeState({ n: 41 }));
if (next === null) {
  throw new Error("json transition returned null");
}
const decoded = decodeState(next) as { n: number };
if (decoded.n !== 42) {
  throw new Error("expected 42, got " + decoded.n);
}

console.log("OK");
