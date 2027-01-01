// Arbitraries for @cutils/proptest.
//
// Every arbitrary is a non-generic class instance (`ArbitraryCore`) holding
// two concrete function-typed fields. That is the house-rule shape: function
// values are banned inside plain records, so the old `{ generate, shrink }`
// record had to go. The public surface is unchanged — `int(0, 10)` still
// returns something with `.generate(rng)` and `.shrink(value)`.
//
// Shrinking rules shared by every arbitrary:
//
//   - Shrinks never grow the value. Every candidate is closer to the
//     arbitrary's lower bound than the value itself.
//   - Shrinks are deterministic. The same value always yields the same
//     candidate list, so a failing case shrinks reproducibly from its seed.
//   - The first candidate that still fails the property wins, then the
//     shrinker runs again from the new value. That greedy descent is what
//     makes the final counterexample minimal with respect to the candidate
//     order.

import { Rng } from "./rng.ts";
import { ArbitraryCore } from "./types.ts";
import type { Arbitrary, ArbitraryMap, Value } from "./types.ts";

// ---------- integers ----------

// An integer in [min, max] inclusive.
//
// The shrinker never grows the value: every candidate is closer to the
// lower bound than the value itself. Candidates, in the order the runner
// tries them:
//   1. v - 1 — the linear step that finds the exact boundary of a
//      threshold property ("fails when v >= 500" shrinks to 500, not to 0)
//   2. min — the bound itself
//   3. 0 — zero, when it is inside the range
//   4. the range midpoint
//   5. the halfway point between v and min
//
// The runner's step budget bounds the linear descent; the halving
// candidates keep a large value from needing one step per unit.
export function int(min: number, max: number): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => rng.int(min, max),
    (value: Value): Value[] => {
      const v = Math.trunc(Number(value));
      const out: Value[] = [];
      if (v - 1 >= min) {
        out.push(v - 1);
      }
      if (v > min) {
        out.push(min);
      }
      if (v > 0 && 0 >= min && 0 <= max) {
        out.push(0);
      }
      const mid = Math.floor((min + max) / 2);
      if (v > mid && mid >= min) {
        out.push(mid);
      }
      const half = Math.floor((v + min) / 2);
      if (half !== v && half >= min) {
        out.push(half);
      }
      return out;
    },
  );
}

// An integer with no bounds (a "safe" 32-bit range by default).
export function integer(): Arbitrary {
  return int(-2147483648, 2147483647);
}

// ---------- floats ----------

// A float in [min, max]. The shrinker never grows the value.
export function float(min: number, max: number): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => min + rng.float() * (max - min),
    (value: Value): Value[] => {
      const v = Number(value);
      const out: Value[] = [];
      if (v > min) {
        out.push(min);
      }
      if (v > 0 && 0 >= min && 0 <= max) {
        out.push(0);
      }
      const mid = (min + max) / 2;
      if (v > mid && mid >= min) {
        out.push(mid);
      }
      const half = (v + min) / 2;
      if (half !== v && half >= min) {
        out.push(half);
      }
      return out;
    },
  );
}

// ---------- booleans ----------

export function boolean(): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => rng.bool(),
    (value: Value): Value[] => {
      // false is the minimal boolean; true shrinks to false.
      return value === true ? [false] : [];
    },
  );
}

// ---------- strings ----------

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// A string of random printable ASCII characters, at most `maxLength` long.
export function string(maxLength: number): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => {
      const len = rng.int(0, maxLength);
      let s = "";
      for (let i = 0; i < len; i++) {
        s += ALPHABET[rng.int(0, ALPHABET.length - 1)];
      }
      return s;
    },
    (value: Value): Value[] => {
      const s = String(value);
      const out: Value[] = [];
      if (s.length > 0) {
        out.push("");
      }
      // Halve the length.
      const half = Math.floor(s.length / 2);
      if (half !== s.length) {
        out.push(s.slice(0, half));
      }
      // Drop one character at a time, from the end first.
      for (let i = s.length - 1; i >= 0; i--) {
        out.push(s.slice(0, i) + s.slice(i + 1));
      }
      // Shrink the first character toward "a".
      if (s.length > 0 && s[0] !== "a") {
        out.push("a" + s.slice(1));
      }
      return out;
    },
  );
}

// ---------- choices ----------

// One of the given values.
export function oneOf<T>(values: T[]): Arbitrary {
  if (values.length === 0) {
    throw new Error("proptest: oneOf needs at least one value");
  }
  const first = values[0];
  return new ArbitraryCore(
    (rng: Rng): Value => rng.pick(values),
    (value: Value): Value[] => {
      // Shrink toward the first value in the list.
      const out: Value[] = [];
      if (values.length > 1 && value !== first) {
        out.push(first);
      }
      return out;
    },
  );
}

// ---------- arrays ----------

// An array of `arb` values, with a length between 0 and maxLength.
export function arrayOf(arb: Arbitrary, maxLength: number): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => {
      const len = rng.int(0, maxLength);
      const out: Value[] = [];
      for (let i = 0; i < len; i++) {
        out.push(arb.generate(rng));
      }
      return out;
    },
    (value: Value): Value[] => {
      const arr = value as Value[];
      const out: Value[] = [];
      // Drop one element at a time (from the end first), then shrink the
      // remaining elements in place.
      for (let i = arr.length - 1; i >= 0; i--) {
        const shorter = arr.slice();
        shorter.splice(i, 1);
        out.push(shorter);
      }
      for (let i = 0; i < arr.length; i++) {
        const shrinks = arb.shrink(arr[i]);
        for (let s = 0; s < shrinks.length; s++) {
          const smaller = arr.slice();
          smaller[i] = shrinks[s];
          out.push(smaller);
        }
      }
      return out;
    },
  );
}

// ---------- tuples ----------

// A fixed-length tuple of arbitraries.
export function tuple(arbs: Arbitrary[]): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => {
      const out: Value[] = [];
      for (let i = 0; i < arbs.length; i++) {
        out.push(arbs[i].generate(rng));
      }
      return out;
    },
    (value: Value): Value[] => {
      const arr = value as Value[];
      const out: Value[] = [];
      for (let i = 0; i < arbs.length; i++) {
        const shrinks = arbs[i].shrink(arr[i]);
        for (let s = 0; s < shrinks.length; s++) {
          const smaller = arr.slice();
          smaller[i] = shrinks[s];
          out.push(smaller);
        }
      }
      return out;
    },
  );
}

// ---------- records ----------

// A record with one field per arbitraries entry.
export function record(fields: ArbitraryMap): Arbitrary {
  const keys = Object.keys(fields);
  return new ArbitraryCore(
    (rng: Rng): Value => {
      const out: { [k: string]: Value } = {};
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        out[k] = fields[k].generate(rng);
      }
      return out;
    },
    (value: Value): Value[] => {
      const rec = value as { [k: string]: Value };
      const out: Value[] = [];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const shrinks = fields[k].shrink(rec[k]);
        for (let s = 0; s < shrinks.length; s++) {
          const smaller: { [key: string]: Value } = {};
          for (let j = 0; j < keys.length; j++) {
            smaller[keys[j]] = rec[keys[j]];
          }
          smaller[k] = shrinks[s];
          out.push(smaller);
        }
      }
      return out;
    },
  );
}

// ---------- combinators ----------

// Two arbitraries paired into a tuple.
export function pair(a: Arbitrary, b: Arbitrary): Arbitrary {
  return tuple([a, b]);
}

// An arbitrary mapped through a function, with an optional shrinker for the
// mapped value.
//
// The shrinker is a positional parameter spelled `| null`: the subset bans
// `undefined` unions, so "no shrinker" is an explicit null.
export function map(
  arb: Arbitrary,
  fn: (value: Value) => Value,
  shrinkFn: ((value: Value) => Value[]) | null,
): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => fn(arb.generate(rng)),
    (value: Value): Value[] => {
      if (shrinkFn !== null) {
        return shrinkFn(value);
      }
      // Without a shrinker, no shrinking: the mapped shape is opaque.
      return [];
    },
  );
}

// An arbitrary filtered by a predicate. Generation retries a bounded number
// of times, then falls back to the unfiltered value.
export function filter(arb: Arbitrary, pred: (value: Value) => boolean): Arbitrary {
  return new ArbitraryCore(
    (rng: Rng): Value => {
      let last = arb.generate(rng);
      for (let i = 0; i < 100; i++) {
        last = arb.generate(rng);
        if (pred(last)) {
          return last;
        }
      }
      return last;
    },
    (value: Value): Value[] => arb.shrink(value),
  );
}
