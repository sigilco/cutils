# @cutils/model

Exhaustive state-space model checking for TypeScript that compiles to a native ELF.

`@cutils/model` explores every reachable state of a transition system, checks an invariant in each one, and reports the shortest path to any state that violates it. It is written in the [scriptc](https://github.com/sigilco/scriptc) compilable subset, so a consumer's `scriptc build` lowers the package together with the app into a single static binary.

## Why it exists

The ecosystem research behind this package found no mature TypeScript equivalent of Rust's `stateright`:

| Package                  | Why not                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `@ts-model-checker/core` | about 705 monthly downloads, 12 stars, a TLA+-style AST input, uses `Map`/`Set`/spread |
| `everystate`             | WASM and native artifacts                                                              |
| `tla-ts`                 | a complete TLA+ interpreter, far beyond scope                                          |
| `@stateprove/core`       | depends on SMT and PDR machinery                                                       |
| `@anomaly/tear`          | sampled rather than exhaustive, bundles native platform binaries                       |

The npm package `modelcheck` is an unrelated abandoned utility.

## Install

```sh
pnpm add @cutils/model
```

## Usage

```ts
import { Model, Transition, TransitionGroup, checkModel } from "@cutils/model";

// A counter that increments until it hits 100.
const model = new Model(
  "0",
  [
    new TransitionGroup("counter", [
      new Transition("inc", (s) => (Number(s) < 100 ? String(Number(s) + 1) : null)),
    ]),
  ],
  (s) => Number(s) <= 100,
  null, // maxStates: null uses the default (10000)
  null, // maxDepth: null uses the default (200)
);

const result = checkModel(model);

if (result.status === "invariant-violated") {
  const ce = result.counterexample;
  console.error(`invariant violated at ${ce.state}`);
  console.error(`path: ${ce.path.join(" -> ")}`);
}
```

### Structured state

The checker's state type is `string`, so a model with structured state encodes it to JSON at the edge:

```ts
import { jsonGroup, jsonTransition, encodeState } from "@cutils/model";

const group = jsonGroup("math", [
  jsonTransition("inc", (s) => ({ n: s.n + 1 })),
  jsonTransition("dec", (s) => ({ n: s.n - 1 })),
]);

const next = group.transitions()[0].apply(encodeState({ n: 0 })); // '{"n":1}'
```

### Asserting

`assertModel` throws with the state, the path and the depth when the invariant is violated, so it drops straight into a test:

```ts
import { assertModel } from "@cutils/model";

assertModel(model); // throws "model invariant violated" with the counterexample path
```

### Guarded transitions

An edge that returns `null` is not applicable in the current state and is skipped. `makeTransition` turns a throw into the same thing, so a transition can be written as straight-line code:

```ts
import { makeTransition } from "@cutils/model";

const t = makeTransition("reset", (s) => {
  if (s !== "0") {
    throw new Error("not applicable");
  }
  return "0";
});
```

## Result shape

```ts
interface CheckResult {
  status: "ok" | "invariant-violated" | "bound-reached";
  reachable: ReachableState[]; // every state explored, in discovery order
  stateCount: number;
  transitionCount: number;
  maxDepth: number;
  counterexample: Counterexample | null; // set on a violation
  truncated: boolean; // set when a bound stopped the exploration
}
```

`"ok"` means the exploration finished and every reachable state satisfied the invariant. `"bound-reached"` means the state or depth bound stopped the exploration before the space was exhausted, so the result is not a proof.

## Why the classes instead of plain objects

The obvious shape (`{ name, apply }`, `{ initial, groups, invariant }`) holds function values, and the scriptc subset bans those inside plain records. Every one of those is a non-generic class with concrete function-typed fields, exposed through a type-level alias:

```ts
export class TransitionCore { /* ... */ }
export interface Transition extends TransitionCore {}
export const Transition = TransitionCore;
```

The same pattern `@cutils/cache` uses for `CacheCore`/`Cache`. Two reasons: a plain record holding a function cannot be instantiated in the compiled binary, and a generic class parameter degrades instances to methodless shells.

## Related

- [`stateright`](https://crates.io/crates/stateright) — the Rust crate this package's vocabulary follows.
- [`proptest-state-machine`](https://crates.io/crates/proptest-state-machine) — the Rust crate whose transition-system shape informed the API.
- [`@botiroff/pnueli`](https://github.com/BOTIROFF-D/pnueli) — a pure TypeScript explicit-state model checker; the closest existing package, and the reason this one exists: no mainstream TypeScript model checker ships an explicit bound-reached status alongside JSON-state helpers, so each of them leans on a wrapper to get one.

## License

Apache-2.0
