// @cutils/model — exhaustive state-space model checking in the scriptc
// compilable subset.

export { Model, Transition, TransitionGroup } from "./types.ts";
export type {
  StateId,
  ApplyFn,
  Invariant,
  ModelCore,
  TransitionCore,
  TransitionGroupCore,
  CheckStatus,
  ReachableState,
  Counterexample,
  CheckResult,
} from "./types.ts";
export { checkModel, assertModel, makeTransition } from "./check.ts";
export { JsonEdge, jsonTransition, jsonGroup, encodeState, decodeState } from "./json-state.ts";
export type { JsonApplyFn, JsonEdgeCore } from "./json-state.ts";
