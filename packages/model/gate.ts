// scriptc coverage gate — exercises the full @cutils/model public surface.
// scripts/scriptc-gate.sh requires `compile statically (100%)` here.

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
  makeTransition,
} from "./src/index.ts";
import type { CheckResult, Counterexample, ReachableState, StateId } from "./src/index.ts";

// A model over string states.
const model = new Model(
  "0",
  [
    new TransitionGroup("counter", [
      new Transition("inc", (s: StateId): StateId | null => String(Number(s) + 1)),
      new Transition("reset", (s: StateId): StateId | null => (s === "0" ? "0" : null)),
    ]),
  ],
  (s: StateId): boolean => Number(s) <= 3,
  100,
  5,
);
const res: CheckResult = checkModel(model);
if (res.status !== "bound-reached") {
  throw new Error("gate: expected bound-reached, got " + res.status);
}
const first: ReachableState = res.reachable[0];
if (first.state !== "0" || first.depth !== 0) {
  throw new Error("gate: unexpected first state");
}
const ce: Counterexample | null = res.counterexample;
if (ce !== null) {
  throw new Error("gate: unexpected counterexample");
}

// The violation path.
const bad = new Model(
  "0",
  [
    new TransitionGroup("counter", [
      new Transition("inc", (s: StateId): StateId | null => String(Number(s) + 1)),
    ]),
  ],
  (s: StateId): boolean => Number(s) < 2,
  100,
  10,
);
const badRes: CheckResult = checkModel(bad);
if (badRes.status !== "invariant-violated" || badRes.counterexample === null) {
  throw new Error("gate: expected a violation");
}
if (badRes.counterexample.state !== "2") {
  throw new Error("gate: unexpected counterexample state");
}

// assertModel throws on a violation.
let caught = "";
try {
  assertModel(bad);
} catch (e) {
  caught = String(e);
}
if (caught.indexOf("invariant violated") < 0) {
  throw new Error("gate: assertModel should throw");
}

// assertModel returns the result when nothing is violated.
const okRes: CheckResult = assertModel(model);
if (okRes.stateCount !== 4) {
  throw new Error("gate: unexpected state count " + okRes.stateCount);
}

// makeTransition turns a throw into "no edge".
const guarded = makeTransition("guarded", (s: StateId): StateId => {
  if (s !== "0") {
    throw new Error("not applicable");
  }
  return "1";
});
if (guarded.apply("0") !== "1" || guarded.apply("x") !== null) {
  throw new Error("gate: makeTransition");
}

// Null bounds fall back to the defaults.
const defaultBounded = new Model(
  "0",
  [
    new TransitionGroup("counter", [
      new Transition("inc", (s: StateId): StateId | null => String(Number(s) + 1)),
    ]),
  ],
  (s: StateId): boolean => Number(s) <= 10,
  null,
  null,
);
if (checkModel(defaultBounded).maxDepth !== 200) {
  throw new Error("gate: default maxDepth");
}

// The JSON-state helpers.
const group = jsonGroup("math", [
  jsonTransition("inc", (s: unknown): unknown => ({ n: Number((s as { n: number }).n) + 1 })),
  jsonTransition("none", (): unknown => null),
]);
const enc: string = encodeState({ n: 1 });
const next: StateId | null = group.transitions()[0].apply(enc);
if (next === null) {
  throw new Error("gate: json transition returned null");
}
const decoded: unknown = decodeState(next);
if ((decoded as { n: number }).n !== 2) {
  throw new Error("gate: json roundtrip");
}
if (group.transitions()[0].apply("{not json") !== null) {
  throw new Error("gate: json transition on invalid state");
}
if (group.transitions()[1].apply(enc) !== null) {
  throw new Error("gate: json null edge");
}
