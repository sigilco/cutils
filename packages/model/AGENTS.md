# model AGENTS.md

`@cutils/model` — exhaustive state-space model checking (BFS over transition systems with invariant checking and shortest counterexample paths), in the scriptc compilable subset. Same subset rules as the root AGENTS.md, plus the constraints discovered while authoring this package:

- **Transitions, groups and models are non-generic core classes, not plain records.** The obvious shape (`{ name, apply }`, `{ name, transitions }`, `{ initial, groups, invariant }`) holds function values, which the root AGENTS.md bans in records. Each is a `*Core` class with concrete function-typed fields, exposed as `interface X extends XCore {}` plus `const X = XCore` (the `CacheCore`/`Cache` pattern). Do NOT make the class generic: generic class parameters degrade instances to methodless shells.
- **Function values are legal in class fields.** `TransitionCore._apply` and `ModelCore._invariant` are function-typed class fields, which is fine. The ban is on function values in _records_, not in class fields.
- **Bounds are `number | null` members, never `undefined` or `?`.** `ModelCore._maxStates` and `_maxDepth` take `null` to mean "use the default" (10000 states, 200 depth). Null bounds fall back to the defaults.
- **State is always `string`.** The BFS dedup record is `{ [k: string]: boolean }` indexed by the state string. Structured state goes through `encodeState`/`decodeState` and the `jsonGroup`/`jsonTransition` helpers.
- **Deduplication is a plain record probed with `Object.prototype.hasOwnProperty.call`.** No `Map`/`Set` unless a probe lifts the ban for this package (none has been run). The BFS frontier is a plain array consumed by index.
- **`JsonEdge` is a class for the same reason `Transition` is.** `jsonTransition` returns a `JsonEdgeCore` instance; `jsonGroup` wraps each edge in a real `TransitionCore`.
- **`makeTransition` turns a throw into "no edge".** A transition that throws is skipped (null return), not a model failure.
- **`checkModel` explores in BFS order**, so the counterexample path is the shortest path to any violating state. `assertModel` throws with the state, path and depth.
- **A null return from an edge means "no edge here"**, not an error. This is the guarded-transition idiom.
- **`scriptc coverage packages/model/gate.ts` must stay at 100%** (via `scripts/scriptc-gate.sh`), and `test/elf.test.sh` must keep passing — the ELF is the real gate.
- `scriptc` reports ANY program type error as `SC2013 cannot compile npm package '<pkg>' statically`, blaming an npm import even when the package is fine. Run `tsc --noEmit` first.

## Consumer compile contract (`--npm-static`)

- `"./elf": "./dist/esm/index.js"` is the consumer entry (mirrors `@cutils/cache` and `@cutils/postgres`).
- Consumers import `@cutils/model/elf`; the bare `@cutils/model` import stays workspace-only.
- Keep every class field concretely initialized and every parameter concretely typed, or the consumer smoke will fail.

## fast-check / stateright divergences (keep the README in sync)

| Reference                                         | @cutils/model                                                      | Why                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| stateright `Model` is a trait                     | `Model` is a non-generic class with `initial`/`groups`/`invariant` | the subset bans function-bearing records and generic classes       |
| stateright `check` returns a `Checker`            | `checkModel` returns a plain `CheckResult` record                  | plain records are legal when they hold no function values          |
| stateright explores with a frontier + visited set | plain array frontier + `{ [k: string]: boolean }` dedup record     | no `Map`/`Set` in the subset                                       |
| `@ts-model-checker/core` takes a TLA+-style AST   | takes a plain TypeScript transition function                       | an AST interpreter would be far beyond scope                       |
| `@anomaly/tear` is sampled model-based testing    | exhaustive BFS with deduplication                                  | sampled property testing is `fast-check`'s job, not this package's |
| `Map<string, ReachableState>` for the frontier    | `ReachableState[]` array consumed by index                         | no `Map` in the subset                                             |
