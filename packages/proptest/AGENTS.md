# proptest AGENTS.md

`@cutils/proptest` — property-based testing with shrinking (seeded generation, property checking, deterministic shrinking toward a minimal counterexample), in the scriptc compilable subset. Same subset rules as the root AGENTS.md, plus the constraints discovered while authoring this package:

- **An arbitrary is a non-generic class, not a `{ generate, shrink }` record.** The fast-check-style shape holds function values, which the root AGENTS.md bans in records. `ArbitraryCore` holds two concrete function-typed fields (`_generate`, `_shrink`), exposed as `interface Arbitrary extends ArbitraryCore {}` plus `const Arbitrary = ArbitraryCore`. Every factory (`int`, `integer`, `float`, `boolean`, `string`, `oneOf`, `arrayOf`, `tuple`, `record`, `pair`, `map`, `filter`) returns `new ArbitraryCore(generate, shrink)`.
- **Function values are legal in class fields.** `_generate` and `_shrink` are function-typed class fields, which is fine. The ban is on function values in _records_.
- **`onCase` is a positional `| null` parameter of `check`/`assert`, never a member of `RunOptions`.** A callback inside the options record would be a function value in a record. The call signature is `check(arb, property, opts, onCase)`.
- **Every optional input is `| null`, never `undefined` or `?`.** `RunOptions.numRuns` and `.seed` take `null` to mean the default (100 runs, `0x5eed`).
- **`map`'s shrinker is a positional `| null` parameter.** `map(arb, fn, null)` means "no shrinker for the mapped value".
- **`ArbitraryMap` is a plain record whose members are class instances**, not function values, so it is legal. The index signature is the only way to type "one arbitrary per named field" for `record`.
- **Shrinks never grow the value.** Every candidate is closer to the arbitrary's lower bound. The runner keeps the first candidate that still fails the property, so the final counterexample is minimal with respect to the candidate order.
- **Shrinking is greedy per field, not globally minimal.** For a record property on `a + b >= 100`, shrinking `a` then `b` can undershoot the threshold; the guarantee is that each field is as small as the property allows, not that the sum lands exactly on the boundary. Write tests against the per-field guarantee, not an exact sum.
- **A candidate that passes the property is discarded.** The boolean test is the example: `true` shrinks toward `false`, but `false` passes a property that fails on `true`, so the minimal failing value stays `true`.
- **`Rng` is xorshift128+ with SplitMix32 seeding**, four 32-bit halves held as numbers. No `BigInt`, no dependency whose internals we cannot gate. The same seed reproduces the same sequence, which is what makes a failure reproducible.
- **`sameValue` compares objects by JSON.** The subset has no deep-equal helper and the generated shapes are JSON-representable.
- **`scriptc coverage packages/proptest/gate.ts` must stay at 100%** (via `scripts/scriptc-gate.sh`), and `test/elf.test.sh` must keep passing — the ELF is the real gate.
- `scriptc` reports ANY program type error as `SC2013 cannot compile npm package '<pkg>' statically`, blaming an npm import even when the package is fine. Run `tsc --noEmit` first.

## Consumer compile contract (`--npm-static`)

- `"./elf": "./dist/esm/index.js"` is the consumer entry (mirrors `@cutils/cache` and `@cutils/postgres`).
- Consumers import `@cutils/proptest/elf`; the bare `@cutils/proptest` import stays workspace-only.
- Keep every class field concretely initialized and every parameter concretely typed, or the consumer smoke will fail.

## fast-check divergences (keep the README table in sync)

| fast-check                                             | @cutils/proptest                                                   | Why                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| `Arbitrary` is a record with `generate`/`shrink`       | non-generic `ArbitraryCore` class with a phantom `Arbitrary` alias | the subset bans function values in records and generic classes |
| `fc.property(arb, (v) => ...)` returns a runnable prop | `check(arb, property, opts, onCase)` returns a plain `RunResult`   | plain records are legal when they hold no function values      |
| `fc.assert` throws a `PropertyFailedError`             | `assert` throws an `Error` with seed, original, shrunk, message    | keeps the error a plain `Error` in the subset                  |
| `fc.commands` / `fc.modelRun` / `fc.asyncModelRun`     | not shipped                                                        | model-based testing lives in `@cutils/model`                   |
| `fc.check` takes an options record with a callback     | `onCase` is a positional `\| null` parameter                       | no function values in records                                  |
| shrinking is a lazy stream                             | shrinking is a plain array of candidates, greedily consumed        | no generators/`Symbol`/`Iterator` in the subset                |
| seeded by `Math.random` with a `seed` option           | seeded by an explicit xorshift128+ `Rng`                           | the same seed must reproduce the same run, with no `BigInt`    |
