// The property runner: generate -> check -> shrink.
//
// A failing case shrinks deterministically toward a minimal counterexample
// by trying each candidate the arbitrary returns, in order, until none makes
// the property fail any more. This is the same shrinking model fast-check
// uses (the arbitrary owns the shrink candidates, the runner keeps the
// smallest failing one).
//
// The API avoids function-bearing records and `undefined` unions per the
// cutils house rules: `RunOptions` has explicit `| null` members, and the
// `onCase` callback is a separate positional parameter spelled `| null`
// rather than an optional property inside the options record.

import { Rng } from "./rng.ts";
import type { Arbitrary, Property, RunOptions, RunResult, Value } from "./types.ts";

// The callback invoked after every case.
export type CaseObserver = (index: number, value: Value) => void;

// The resolved options. The subset has no `??`, so the null checks are
// explicit and the resolved values are concrete numbers.
interface ResolvedOptions {
  numRuns: number;
  seed: number;
}

function mergeOptions(opts: RunOptions | null): ResolvedOptions {
  if (opts === null) {
    return { numRuns: 100, seed: 0x5eed };
  }
  let numRuns = 100;
  if (opts.numRuns !== null) {
    numRuns = opts.numRuns;
  }
  let seed = 0x5eed;
  if (opts.seed !== null) {
    seed = opts.seed;
  }
  return { numRuns: numRuns, seed: seed };
}

// Runs `property` against `numRuns` generated values, stopping at the first
// failure and shrinking it. Throws when the property throws; the thrown
// message becomes the failure message.
export function check(
  arb: Arbitrary,
  property: Property,
  opts: RunOptions | null,
  onCase: CaseObserver | null,
): RunResult {
  const merged = mergeOptions(opts);
  const rng = new Rng(merged.seed);
  let failures = 0;
  for (let i = 0; i < merged.numRuns; i++) {
    const value = arb.generate(rng);
    if (onCase !== null) {
      onCase(i, value);
    }
    let failureMessage = "";
    let failed = false;
    try {
      const msg = property(value);
      if (msg !== null) {
        failed = true;
        failureMessage = msg;
      }
    } catch (e) {
      failed = true;
      if (typeof e === "object" && e !== null) {
        const m = (e as { message?: unknown }).message;
        failureMessage = typeof m === "string" ? m : String(e);
      } else {
        failureMessage = String(e);
      }
    }
    if (failed) {
      failures += 1;
      const shrunk = shrinkValue(arb, value, property);
      return {
        status: "failed",
        numRuns: i + 1,
        numFails: failures,
        seed: merged.seed,
        failure: {
          seed: merged.seed,
          original: value,
          shrunk: shrunk.value,
          shrinkSteps: shrunk.steps,
          message: failureMessage,
        },
        counterexample: shrunk.value,
      };
    }
  }
  return {
    status: "passed",
    numRuns: merged.numRuns,
    numFails: 0,
    seed: merged.seed,
    failure: null,
    counterexample: null,
  };
}

interface ShrunkValue {
  value: Value;
  steps: number;
}

// Shrinks a failing value. A candidate replaces the current value only when
// it also fails the property (otherwise the shrink would lose the failure).
// The loop stops when no candidate fails, which guarantees termination
// because each candidate is structurally smaller than the previous value.
function shrinkValue(arb: Arbitrary, value: Value, property: Property): ShrunkValue {
  let current = value;
  let steps = 0;
  const maxSteps = 1000;
  for (;;) {
    if (steps >= maxSteps) {
      break;
    }
    const candidates = arb.shrink(current);
    let improved = false;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (sameValue(candidate, current)) {
        continue;
      }
      if (fails(property, candidate)) {
        current = candidate;
        improved = true;
        steps++;
        break;
      }
    }
    if (!improved) {
      break;
    }
  }
  return { value: current, steps: steps };
}

// Structural equality so a candidate that is the same value is not re-run.
// Objects and arrays compare by JSON, because the subset has no deep-equal
// helper and the generated shapes are JSON-representable.
function sameValue(a: Value, b: Value): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a === "object" && typeof b === "object" && a !== null && b !== null) {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

function fails(property: Property, value: Value): boolean {
  try {
    return property(value) !== null;
  } catch {
    return true;
  }
}

// A convenience wrapper that throws on a failing run, so `assert` can be
// used in place of a test's normal assertion.
export function assert(
  arb: Arbitrary,
  property: Property,
  opts: RunOptions | null,
  onCase: CaseObserver | null,
): RunResult {
  const res = check(arb, property, opts, onCase);
  if (res.status === "failed" && res.failure !== null) {
    const f = res.failure;
    throw new Error(
      "property failed\n" +
        "  seed: " +
        f.seed +
        "\n" +
        "  original: " +
        JSON.stringify(f.original) +
        "\n" +
        "  shrunk: " +
        JSON.stringify(f.shrunk) +
        "\n" +
        "  shrink steps: " +
        f.shrinkSteps +
        "\n" +
        "  message: " +
        f.message,
    );
  }
  return res;
}
