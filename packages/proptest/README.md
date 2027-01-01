# @cutils/proptest

Property-based testing with shrinking for TypeScript that compiles to a native ELF.

`@cutils/proptest` generates values from a seeded RNG, runs a property against them, and shrinks a failure to a minimal counterexample. It is written in the [scriptc](https://github.com/sigilco/scriptc) compilable subset, so a consumer's `scriptc build` lowers the package together with the app into a single static binary.

## Why it exists

[`fast-check`](https://www.npmjs.com/package/fast-check) is the strongest property-testing implementation on npm (about 291 million monthly downloads), but it cannot be vendored into the scriptc ecosystem: its bundle contains `for...in`, extensive spread use, `Map`, `Set`, `Object.defineProperty`, `Object.create`, generators, `Symbol`, `Iterator.from`, `Reflect` and `instanceof`, all of which the subset bans. `jsverify` is effectively unmaintained and depends on generator-based packages.

So this is a from-scratch implementation with a deliberately small surface, in the subset.

## Install

```sh
pnpm add @cutils/proptest
```

## Usage

```ts
import { check, int } from "@cutils/proptest";

// A property that must hold for every integer in [0, 1000].
const result = check(
  int(0, 1000),
  (v) => (Number(v) < 500 ? null : "too big"),
  { numRuns: 500, seed: 42 }, // null means "use the default"
  null, // onCase observer
);

if (result.status === "failed") {
  console.error(`failed at ${result.counterexample}`); // 500, the minimal failing value
  console.error(`seed: ${result.failure.seed}`); // replay with the same seed
}
```

`check` stops at the first failure and shrinks it. The shrunk value is the counterexample worth reporting.

### Throwing instead of returning

```ts
import { assert, int } from "@cutils/proptest";

assert(
  int(0, 1000),
  (v) => (Number(v) < 500 ? null : "too big"),
  { numRuns: 500, seed: 42 },
  null,
); // throws with the seed, the original value, the shrunk value and the message
```

### Observing every case

The `onCase` callback is a positional parameter, not a member of the options record:

```ts
check(int(0, 100), () => null, { numRuns: 10, seed: null }, (index, value) => {
  console.log(index, value);
});
```

### Arbitraries

```ts
import {
  arrayOf,
  boolean,
  float,
  int,
  integer,
  oneOf,
  pair,
  record,
  string,
  tuple,
  map,
  filter,
} from "@cutils/proptest";

int(0, 100); // integer in [0, 100]
integer(); // 32-bit integer
float(-1, 1); // float in [-1, 1]
boolean(); // true or false
string(20); // printable ASCII, at most 20 characters
oneOf(["a", "b", "c"]); // one of the given values
arrayOf(int(0, 10), 5); // array of up to 5 integers
tuple([int(0, 10), string(3)]); // fixed-length tuple
pair(int(0, 10), boolean()); // two-element tuple
record({ a: int(0, 10), b: boolean() }); // one field per arbitrary
map(int(0, 10), (v) => Number(v) * 2, null); // mapped value, optional shrinker
filter(int(0, 100), (v) => Number(v) % 2 === 0); // filtered value
```

### Composing your own

An arbitrary is a class with two function-typed fields, so a custom one is a `new ArbitraryCore(generate, shrink)`:

```ts
import { Arbitrary } from "@cutils/proptest";

// Even numbers only.
const even = new Arbitrary(
  (rng) => rng.int(0, 50) * 2,
  (v) => (Number(v) > 0 ? [Number(v) - 2] : []),
);
```

## Shrinking

Shrinking is greedy and deterministic:

1. The arbitrary returns candidate shrinks, smallest first. Shrinks never grow the value.
2. The runner keeps the first candidate that still fails the property.
3. The shrinker runs again from the new value.

The result is a counterexample that is minimal with respect to the candidate order. The guarantee is per field, not global: for a property on `a + b >= 100`, shrinking `a` then `b` can land on a sum below 100, because each field is as small as the property allows. A candidate that _passes_ the property is discarded, so a property that fails on `true` and passes on `false` keeps `true` as its minimal failure.

## Reproducibility

Every run is seeded. The same seed reproduces the same sequence of generated values and the same shrunk counterexample, which is what makes a failure actionable: paste the seed into a rerun and get the same case.

The RNG is xorshift128+ with SplitMix32 seeding, four 32-bit halves held as numbers. No `BigInt`, no dependency.

## Why the classes instead of plain objects

`fast-check`'s arbitrary is a record `{ generate, shrink }`, and the scriptc subset bans function values inside plain records. Here an arbitrary is a non-generic class with concrete function-typed fields, exposed through a type-level alias:

```ts
export class ArbitraryCore { /* ... */ }
export interface Arbitrary extends ArbitraryCore {}
export const Arbitrary = ArbitraryCore;
```

The same pattern `@cutils/cache` uses for `CacheCore`/`Cache`. Two reasons: a plain record holding a function cannot be instantiated in the compiled binary, and a generic class parameter degrades instances to methodless shells.

## Differences from fast-check

| fast-check                                             | @cutils/proptest                                                   | Why                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------ | --------------------------------------------------------- |
| `Arbitrary` is a record with `generate`/`shrink`       | non-generic `ArbitraryCore` class with a phantom `Arbitrary` alias | the subset bans function values in records                |
| `fc.property(arb, (v) => ...)` returns a runnable prop | `check(arb, property, opts, onCase)` returns a plain `RunResult`   | plain records are legal when they hold no function values |
| `fc.assert` throws a `PropertyFailedError`             | `assert` throws a plain `Error`                                    | keeps the error a plain `Error` in the subset             |
| `fc.commands` / `fc.modelRun` / `fc.asyncModelRun`     | not shipped                                                        | model-based testing lives in [`@cutils/model`](../model)  |
| `fc.check` takes an options record with a callback     | `onCase` is a positional `\| null` parameter                       | no function values in records                             |
| shrinking is a lazy stream                             | shrinking is a plain array of candidates, greedily consumed        | no generators/`Symbol`/`Iterator` in the subset           |

## Related

- [`@cutils/model`](../model) — exhaustive state-space model checking, for invariants a property test cannot reach.
- [`fast-check`](https://www.npmjs.com/package/fast-check) — the JavaScript reference this package's model follows.

## License

Apache-2.0
