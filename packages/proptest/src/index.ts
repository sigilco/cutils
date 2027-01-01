// @cutils/proptest — property-based testing with shrinking in the scriptc
// compilable subset.

export { Rng } from "./rng.ts";
export { Arbitrary } from "./types.ts";
export type {
  Value,
  Generator,
  Shrinker,
  Property,
  CaseObserver,
  ArbitraryCore,
  ArbitraryMap,
  RunStatus,
  Failure,
  RunResult,
  RunOptions,
} from "./types.ts";
export {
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
} from "./arbitraries.ts";
export { check, assert } from "./check.ts";
