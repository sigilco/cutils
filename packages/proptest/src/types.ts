// Public types for @cutils/proptest — property-based testing with shrinking.
//
// The shape follows the fast-check concept (arbitrary -> generate -> shrink)
// reimplemented in the cutils subset. Two house rules shape the design:
//
//   - No function values inside plain records. An arbitrary is therefore a
//     non-generic class (`ArbitraryCore`) with one concrete function-typed
//     field per behaviour, following the `CacheCore`/`Cache` pattern: a
//     type-level `interface Arbitrary extends ArbitraryCore {}` plus a
//     `const Arbitrary = ArbitraryCore` alias gives the public name without
//     a generic class parameter (which degrades to a methodless shell).
//   - `| null` unions only, never `undefined`. Optional inputs are explicit
//     `| null` parameters or properties.
//
// `unknown` appears in parameters, returns, locals and plain-record members,
// never in a class field. The class fields that hold a generator or a
// shrinker are function-typed, which is legal: function values are banned
// in *records*, not in class fields.

import type { Rng } from "./rng.ts";

// A value the property can be run against. The package ships `int`,
// `integer`, `string`, `boolean`, `float`, `arrayOf`, `oneOf`, `tuple` and
// `record` arbitraries.
export type Value = unknown;

// A generator draws one value from the RNG.
export type Generator = (rng: Rng) => Value;

// A shrinker proposes smaller candidates for a failing value. It must be
// deterministic and terminate: it returns the candidate shrinks of a value,
// most-promising-last.
export type Shrinker = (value: Value) => Value[];

// The property under test. Returning a string means "failed with this
// message"; returning null means "passed". Throwing also counts as a
// failure (the thrown message becomes the failure reason).
export type Property = (value: Value) => string | null;

// The core arbitrary. Non-generic on purpose: a generic class parameter
// degrades instances to methodless shells under scriptc.
export class ArbitraryCore {
  // Draws a value from the generator.
  _generate: Generator;
  // Proposes smaller candidates for a failing value.
  _shrink: Shrinker;

  constructor(generate: Generator, shrink: Shrinker) {
    this._generate = generate;
    this._shrink = shrink;
  }

  // Generates a value from the generator.
  generate(rng: Rng): Value {
    return this._generate(rng);
  }

  // Returns the candidate shrinks of a value, or an empty array when the
  // value is already minimal.
  shrink(value: Value): Value[] {
    return this._shrink(value);
  }
}

// The public arbitrary type. Phantom alias over the non-generic core.
export interface Arbitrary extends ArbitraryCore {}

// The public constructor. `const X = XCore` keeps the call sites
// monomorphic: a `new Arbitrary(...)` construct signature with a type
// parameter would degrade the instance's methods.
export const Arbitrary = ArbitraryCore;

// A record of arbitraries, one per field.
//
// This is a plain record whose members are class instances, not function
// values, so it stays inside the house rules. The index signature is the
// only way to type "one arbitrary per named field".
export interface ArbitraryMap {
  [k: string]: Arbitrary;
}

// The outcome of a property run.
export type RunStatus = "passed" | "failed";

// A failing case, with the shrunk counterexample.
export interface Failure {
  // The seed that reproduces the run.
  seed: number;
  // The original (unshrunk) counterexample.
  original: Value;
  // The shrunk counterexample.
  shrunk: Value;
  // The number of shrink attempts spent.
  shrinkSteps: number;
  // The property's failure message.
  message: string;
}

// The result of a property run.
export interface RunResult {
  status: RunStatus;
  // The number of successful cases before the failure (or the whole run).
  numRuns: number;
  // The number of failing cases encountered (a failing case ends the run).
  numFails: number;
  // The seed the run started from.
  seed: number;
  // The failure, when status is "failed".
  failure: Failure | null;
  // The shrunk counterexample, when there was a failure.
  counterexample: Value | null;
}

// The callback invoked after every case, with the case index and the
// generated value.
//
// The callback is a separate positional parameter of `check`/`assert`, not
// a member of `RunOptions`: house rules ban function values inside plain
// records.
export type CaseObserver = (index: number, value: Value) => void;

// Options for a run.
//
// Every optional input is an explicit `| null` member: the subset bans
// `undefined` unions, so "not provided" is spelled `null`.
export interface RunOptions {
  // The number of cases to run. Default 100.
  numRuns: number | null;
  // The seed. Default 0x5eed. The same seed reproduces the same run.
  seed: number | null;
}
