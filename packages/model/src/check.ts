// Exhaustive state-space checker for @cutils/model.
//
// Breadth-first exploration from the model's initial state, applying every
// transition in every group to every reachable state. Duplicate states are
// deduplicated by their string representation (the model's state type is
// `string` for scriptc subset reasons — complex state can be JSON-stringified
// with `encodeState`).
//
// Plain records replace `Map` for the subset. The repo's precedent allows
// `for...in` over a plain record; a plain record's `in` operator and
// `hasOwnProperty` are the scriptc-compliant probes.

import { Transition } from "./types.ts";
import type {
  CheckResult,
  CheckStatus,
  Counterexample,
  Model as ModelType,
  ReachableState,
  StateId,
  Transition as TransitionType,
  TransitionGroup,
} from "./types.ts";

const DEFAULT_MAX_STATES = 10000;
const DEFAULT_MAX_DEPTH = 200;

function hasOwn(obj: { [k: string]: boolean }, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, k);
}

// Runs the exhaustive check over a model.
//
// The exploration is bounded in two ways so a non-terminating system cannot
// hang the suite: `maxStates` caps the number of reachable states, and
// `maxDepth` caps the path length. Hitting either bound yields the
// "bound-reached" status with `truncated` set.
export function checkModel(model: ModelType): CheckResult {
  const stateBound = model.maxStates();
  const maxStates = stateBound === null ? DEFAULT_MAX_STATES : stateBound;
  const depthBound = model.maxDepth();
  const maxDepth = depthBound === null ? DEFAULT_MAX_DEPTH : depthBound;

  const initialState = model.initial();
  const initial: ReachableState = {
    state: initialState,
    path: [],
    depth: 0,
  };

  // BFS queue and dedup record.
  const queue: ReachableState[] = [initial];
  const seen: { [k: string]: boolean } = {};
  seen[initialState] = true;

  const groups: TransitionGroup[] = model.groups();
  const invariant = model.invariant();

  const reachable: ReachableState[] = [];
  let transitionCount = 0;
  let maxDepthReached = 0;
  let counterexample: Counterexample | null = null;
  let truncated = false;

  for (let qi = 0; qi < queue.length; qi++) {
    const current = queue[qi];
    reachable.push(current);

    if (current.depth > maxDepthReached) {
      maxDepthReached = current.depth;
    }

    // Check the invariant.
    if (!invariant(current.state)) {
      counterexample = {
        state: current.state,
        path: current.path,
        depth: current.depth,
      };
      return {
        status: "invariant-violated",
        reachable: reachable,
        stateCount: reachable.length,
        transitionCount: transitionCount,
        maxDepth: maxDepthReached,
        counterexample: counterexample,
        truncated: false,
      };
    }

    // Respect the depth bound.
    if (current.depth >= maxDepth) {
      truncated = true;
      continue;
    }

    // Respect the state bound.
    if (reachable.length >= maxStates) {
      truncated = true;
      break;
    }

    // Explore all transitions.
    for (let gi = 0; gi < groups.length; gi++) {
      const group = groups[gi];
      const transitions = group.transitions();
      for (let ti = 0; ti < transitions.length; ti++) {
        const t = transitions[ti];
        transitionCount++;
        const next = t.apply(current.state);
        if (next === null) {
          continue;
        }
        if (hasOwn(seen, next)) {
          continue;
        }
        seen[next] = true;
        const nextPath: string[] = [];
        for (let pi = 0; pi < current.path.length; pi++) {
          nextPath.push(current.path[pi]);
        }
        nextPath.push(group.name() + "." + t.name());
        queue.push({ state: next, path: nextPath, depth: current.depth + 1 });
      }
    }
  }

  const status: CheckStatus =
    counterexample === null ? (truncated ? "bound-reached" : "ok") : "invariant-violated";
  return {
    status: status,
    reachable: reachable,
    stateCount: reachable.length,
    transitionCount: transitionCount,
    maxDepth: maxDepthReached,
    counterexample: counterexample,
    truncated: truncated,
  };
}

// Helper: runs `checkModel` and throws a detailed error if an invariant is
// violated. Returns the full CheckResult on ok/bound-reached.
export function assertModel(model: ModelType): CheckResult {
  const res = checkModel(model);
  if (res.status === "invariant-violated") {
    const ce = res.counterexample;
    if (ce !== null) {
      const pathStr = ce.path.length === 0 ? "(initial)" : ce.path.join(" -> ");
      throw new Error(
        "model invariant violated\n" +
          "  state: " +
          ce.state +
          "\n" +
          "  path: " +
          pathStr +
          "\n" +
          "  depth: " +
          ce.depth,
      );
    }
  }
  return res;
}

// Transition constructor for the common case: a function that returns a
// successor state or throws on inapplicable input. A throw means "no edge
// here", so the transition is skipped rather than failing the model.
export function makeTransition(name: string, fn: (state: StateId) => StateId): TransitionType {
  return new Transition(name, (state: StateId): StateId | null => {
    try {
      return fn(state);
    } catch {
      return null;
    }
  });
}
