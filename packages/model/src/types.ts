// Public types for @cutils/model — exhaustive state-space model checking.
//
// The model is a transition system: a state type, a set of named transitions
// that map a state to a state, and an invariant that must hold in every
// reachable state. The checker explores the reachable state space exhaustively
// (breadth-first), reports the first reachable state that violates the
// invariant with the path that reaches it, and stops at a state bound so a
// non-terminating system cannot hang the suite.
//
// House-rule shape (see the root AGENTS.md):
//   - No function values inside plain records. A transition is therefore a
//     non-generic class (`TransitionCore`) with one concrete function-typed
//     field, exposed as `interface Transition extends TransitionCore {}`
//     plus `const Transition = TransitionCore`. The same pattern applies to
//     `TransitionGroup` and `Model`.
//   - `| null` unions only, never `undefined`. Optional bounds are explicit
//     `| null` members; "no bound" is spelled null.
//   - `unknown` appears in parameters, returns, locals and plain-record
//     members, never in a class field.

export type StateId = string;

// The edge function of a transition. Returns the successor state, or null
// when the transition is not applicable in the current state (a guarded
// edge). A null return means "no edge here", not "the model failed".
export type ApplyFn = (state: StateId) => StateId | null;

// The invariant: true means the state is acceptable. A false return is a
// violated invariant, and the checker reports the state and the path to it.
export type Invariant = (state: StateId) => boolean;

// One transition: a named edge from the current state to the next one.
export class TransitionCore {
  // The transition's name. Used in the counterexample path.
  _name: string;
  // The edge function.
  _apply: ApplyFn;

  constructor(name: string, apply: ApplyFn) {
    this._name = name;
    this._apply = apply;
  }

  // The transition's name.
  name(): string {
    return this._name;
  }

  // The successor state, or null when the transition does not apply here.
  apply(state: StateId): StateId | null {
    return this._apply(state);
  }
}

// The public transition type. Phantom alias over the non-generic core.
export interface Transition extends TransitionCore {}

// The public constructor. `const X = XCore` keeps instances monomorphic.
export const Transition = TransitionCore;

// A named group of transitions, so a model can talk about "the queue
// transitions" rather than one flat list.
export class TransitionGroupCore {
  // The group's name. It prefixes every transition name in a path.
  _name: string;
  // The group's transitions.
  _transitions: Transition[];

  constructor(name: string, transitions: Transition[]) {
    this._name = name;
    this._transitions = transitions;
  }

  // The group's name.
  name(): string {
    return this._name;
  }

  // The group's transitions.
  transitions(): Transition[] {
    return this._transitions;
  }
}

// The public group type. Phantom alias over the non-generic core.
export interface TransitionGroup extends TransitionGroupCore {}

// The public constructor. `const X = XCore` keeps instances monomorphic.
export const TransitionGroup = TransitionGroupCore;

// The model definition.
export class ModelCore {
  // The initial state.
  _initial: StateId;
  // The transition groups explored from every state.
  _groups: TransitionGroup[];
  // The invariant checked in every reachable state.
  _invariant: Invariant;
  // Maximum number of reachable states to explore before the checker stops
  // and reports "bound reached". Null means the default (10000).
  _maxStates: number | null;
  // Maximum path length explored from the initial state. Null means the
  // default (200).
  _maxDepth: number | null;

  constructor(
    initial: StateId,
    groups: TransitionGroup[],
    invariant: Invariant,
    maxStates: number | null,
    maxDepth: number | null,
  ) {
    this._initial = initial;
    this._groups = groups;
    this._invariant = invariant;
    this._maxStates = maxStates;
    this._maxDepth = maxDepth;
  }

  // The initial state.
  initial(): StateId {
    return this._initial;
  }

  // The transition groups explored from every state.
  groups(): TransitionGroup[] {
    return this._groups;
  }

  // The invariant checked in every reachable state.
  invariant(): Invariant {
    return this._invariant;
  }

  // The state bound, or null when the default applies.
  maxStates(): number | null {
    return this._maxStates;
  }

  // The depth bound, or null when the default applies.
  maxDepth(): number | null {
    return this._maxDepth;
  }
}

// The public model type. Phantom alias over the non-generic core.
export interface Model extends ModelCore {}

// The public constructor. `const X = XCore` keeps instances monomorphic.
export const Model = ModelCore;

// The verdict of a check.
export type CheckStatus = "ok" | "invariant-violated" | "bound-reached";

// A reachable state with the path that reaches it.
export interface ReachableState {
  state: StateId;
  // The transition names taken from the initial state to reach it.
  path: string[];
  // How many transitions from the initial state.
  depth: number;
}

// A counterexample: a reachable state that violates the invariant.
export interface Counterexample {
  state: StateId;
  path: string[];
  depth: number;
}

// The result of a model check.
export interface CheckResult {
  status: CheckStatus;
  // Every reachable state explored (deduplicated), in discovery order.
  reachable: ReachableState[];
  // The number of reachable states.
  stateCount: number;
  // The number of transitions explored.
  transitionCount: number;
  // The depth of the deepest path explored.
  maxDepth: number;
  // Set when status is "invariant-violated".
  counterexample: Counterexample | null;
  // Set when the exploration stopped at the state or depth bound.
  truncated: boolean;
}
