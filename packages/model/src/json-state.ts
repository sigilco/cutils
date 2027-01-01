// Helpers for models whose state is a structured value.
//
// The checker's state type is `string` (scriptc subset reasons: the
// transition table must be concretely typed). A model with structured state
// encodes it to JSON and decodes it at the edge, so the transition function
// stays a plain `(state: string) => string | null`.
//
// `JsonEdge` is a class rather than a record: house rules ban function
// values inside plain records.

import { Transition, TransitionGroup } from "./types.ts";
import type {
  StateId,
  Transition as TransitionType,
  TransitionGroup as TransitionGroupType,
} from "./types.ts";

// The edge function of a JSON edge. It receives the DECODED state and
// returns the next state (also a plain value), or null when the transition
// is not applicable.
export type JsonApplyFn = (state: unknown) => unknown;

// One edge over a decoded state.
export class JsonEdgeCore {
  // The transition's name.
  _name: string;
  // The edge function over the decoded state.
  _apply: JsonApplyFn;

  constructor(name: string, apply: JsonApplyFn) {
    this._name = name;
    this._apply = apply;
  }

  // The transition's name.
  name(): string {
    return this._name;
  }

  // The successor value, or null when the transition does not apply here.
  apply(state: unknown): unknown {
    return this._apply(state);
  }
}

// The public edge type. Phantom alias over the non-generic core.
export interface JsonEdge extends JsonEdgeCore {}

// The public constructor. `const X = XCore` keeps instances monomorphic.
export const JsonEdge = JsonEdgeCore;

// Builds a JSON-encoded transition from a plain-value edge function.
export function jsonTransition(name: string, apply: JsonApplyFn): JsonEdge {
  return new JsonEdge(name, apply);
}

// Encodes a plain value as a model state string.
export function encodeState(value: unknown): string {
  return JSON.stringify(value);
}

// Decodes a model state string back to a plain value.
export function decodeState(state: string): unknown {
  return JSON.parse(state);
}

// Builds a transition group whose edges operate on the decoded state.
// The group's transitions are `apply` over the raw value; the wrapper
// encodes the result.
export function jsonGroup(name: string, edges: JsonEdge[]): TransitionGroupType {
  const transitions: TransitionType[] = [];
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    transitions.push(
      new Transition(edge.name(), (s: StateId): StateId | null => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(s);
        } catch {
          return null;
        }
        const next = edge.apply(parsed);
        if (next === null) {
          return null;
        }
        return JSON.stringify(next);
      }),
    );
  }
  return new TransitionGroup(name, transitions);
}
