// @cutils/cli — declarative CLI builder in the scriptc compilable subset.
// Single-responsibility: argv tokenize → flag-vs-value → effective value →
// the Standard Schema `validate` boundary → {opts, args} → dispatch. All
// value semantics (coercion, constraints, literal unions, morphs) belong to
// the schema — we transport raw argv strings, validators interpret them.
// `opts` typing derives entirely from Standard Schema's `types.output`
// phantom channel; no schema → the option is a string (the argv truth).
//
// The program IS a command node: ProgramSpec carries the same
// args/options/schema/handler/commands fields as every CommandDef, so one
// descent loop (`runNode`/`runNodeAsync`) handles root, flat commands, and
// subcommand trees alike.
//
// Subset notes (see AGENTS.md for the full rulebook):
//   - No dynamic record READS (obj[key] is SC1090). All lookups walk
//     Object.entries() with indexed loops. Dynamic record WRITES (the
//     `values[name] = v` below) are fine. `process.env[name]` reads are
//     exempt — process.env is not a user record.
//   - `| null` unions only; absent optional record members read as
//     `undefined` and are tested with `=== undefined`.
//   - No classes, no `?.`/`??`, no spread, no shorthand methods.
//   - The handler crosses a dispatch boundary typed
//     `(opts: unknown, args: unknown[]) => unknown`; the precise shapes
//     live only in the user-facing command()/run() generics.
//   - `handler` returns `unknown`, not `void | Promise<void>` — the union
//     adds dynamic slots; unknown accepts both sync and async handlers and
//     lets the runtime discriminate via `instanceof Promise`.
//   - The Standard Schema seam accepts a bare validator, the "~standard"
//     props object, a whole schema object (arktype Type, zod schema), or a
//     bare `(v) => result` function; command() unwraps to the callable
//     validator. OptsFromOptions/ArgsFromSpec read `types.output` so schema
//     libraries drive inference through the spec's own type channel.

// ---------------------------------------------------------------- public types

// Structural Standard-Schema seam. `issues` absent/null = success.
export interface ValidationIssue {
  message: string;
}

export interface StandardResult {
  value?: unknown;
  issues?: readonly ValidationIssue[] | null;
}

// A bare validator object — the shape hand-rolled and foreign validators
// share. `types` is Standard Schema's phantom input/output channel: it is
// never read at runtime, but OptsFromOptions maps `output` into `opts`, so
// declaring it on a custom validator types the option with zero machinery.
export interface StandardValidator {
  validate(value: unknown): StandardResult | Promise<StandardResult>;
  types?: { input?: unknown; output?: unknown };
}

// The props object at schema["~standard"] — what Standard Schema consumers
// call.
export interface StandardValidatorProps {
  validate(value: unknown): StandardResult | Promise<StandardResult>;
  types?: { input?: unknown; output?: unknown };
}

// A bare `(v) => result` function — the minimal validation boundary. It has
// no type channel, so the option's `opts` member is `unknown`.
export type ValidateFn = (value: unknown) => StandardResult | Promise<StandardResult>;

// What OptionSpec.schema / CommandSpec.schema accept: a bare validator, the
// "~standard" props object, a whole schema object carrying one (an arktype
// Type, a zod schema), or a bare function. All members optional so every
// object shape fits; command() throws E_BAD_OPTION when no validate path
// exists.
export interface StandardSchemaInput {
  validate?(value: unknown): StandardResult | Promise<StandardResult>;
  "~standard"?: StandardValidatorProps;
  types?: { input?: unknown; output?: unknown };
}

export type SchemaInput = StandardSchemaInput | ValidateFn;

// User-facing per-option spec. There is no `type` field: flag-vs-value is
// the only parse fact the library needs (`flag`), and everything else —
// coercion, constraints, the `opts` type — comes from the schema.
export interface OptionSpec {
  schema?: SchemaInput; // absent = raw string passthrough (the argv truth)
  flag?: boolean; // true = consumes no value; --x / --x=false / -x
  optionalValue?: boolean; // --opt bare → true, --opt=v → "v" (no space-separated form)
  variadic?: boolean; // value-option: --tag a b c / --tag a --tag b → string[] per element through schema
  negatable?: boolean; // flag only: --no-name parses to false
  short?: string; // single character; "" / omitted = no short flag
  default?: unknown; // the value opts receives when absent; run through validate() in command()
  env?: string; // absent → process.env[env] when set (still goes through validate())
  description?: string;
  metavar?: string; // help hint shown as `--name <metavar>`; defaults to the option name
  hidden?: boolean; // omit from generated help
}

// One options-record member: a spec, a whole schema object, or a bare
// validate function. command() discriminates: "~standard" or "validate"
// present (or the entry is a function) → schema; otherwise OptionSpec.
export type OptionInput = OptionSpec | StandardSchemaInput | ValidateFn;

// User-facing per-positional-arg spec. A bare string is a required arg
// named by the string — the v0 form, unchanged.
export interface ArgSpec {
  name: string;
  optional?: boolean; // may be omitted; absent → default else undefined (never null)
  variadic?: boolean; // collects the rest of the positionals → array (must be last)
  remainder?: boolean; // passthrough capture: stop option parsing at the first non-option token, keep the whole tail verbatim → array (must be last; always variadic in effect)
  keepDash?: boolean; // remainder only: keep the `--` token itself as the first captured element
  default?: unknown; // absent-optional value; run through validate() in command()
  description?: string;
  schema?: SchemaInput; // validates each element (per element for variadic)
}

export type ArgInput = string | ArgSpec;

// A validator whose declared output type is visible to OptsFromOptions —
// the shape the builtins return. `types` stays phantom; only the declared
// type is annotated, no runtime `types` member is emitted. `output` is a
// REQUIRED member of the phantom (matching the Standard Schema spec) —
// SchemaOutput's `{output: infer O}` pattern never matches an optional one.
export interface TypedValidator<O> {
  validate(value: unknown): StandardResult;
  types?: { input?: unknown; output: O };
}

// Shared extras every builtin factory accepts and merges.
export interface BuiltinOpts {
  short?: string;
  default?: unknown;
  description?: string;
  metavar?: string;
  env?: string;
  hidden?: boolean;
}

export interface NumOpts extends BuiltinOpts {
  min?: number; // inclusive lower bound
  max?: number; // inclusive upper bound
}

// Sentinel for "the schema declares no output type" — an object shape no
// real schema output type is assignable to.
export interface NoSchemaOutput {
  readonly "~cli/noSchemaOutput": true;
}

// The output type a schema declares through Standard Schema's `types`
// channel. Checks the whole-schema form first ("~standard".types.output),
// then the props/bare-validator form (types.output directly), then gives up.
export type SchemaOutput<S> = S extends { "~standard": { types?: infer T } }
  ? NonNullable<T> extends { output: infer O }
    ? O
    : NoSchemaOutput
  : S extends { types?: infer T }
    ? NonNullable<T> extends { output: infer O }
      ? O
      : NoSchemaOutput
    : NoSchemaOutput;

// Kebab → camel remap for `opts` keys (commander parity): declaring
// `"template-engine"` types `opts.templateEngine`.
export type CamelKey<S extends string> = S extends `${infer A}-${infer B}`
  ? `${A}${CamelKey<Capitalize<B>>}`
  : S;

type FlagOrString<O> = O extends { flag: true }
  ? boolean
  : O extends { variadic: true }
    ? string[]
    : O extends { optionalValue: true }
      ? string | boolean
      : string;

// Does the option declare a default? `default: undefined` is not a default
// (the runtime reads it as absent), so the check compares against undefined
// rather than testing for the member's presence.
type HasDefault<O> = O extends { default: infer D } ? ([undefined] extends [D] ? false : true) : false;

// The value one option key holds at runtime. A flag is always present
// (false when absent) and a variadic is always present ([] when absent), so
// neither is ever undefined. A value-option without a declared default is
// undefined when the user did not pass it — "not given" is its own fact,
// distinct from "given as an empty string" and from "given as null".
type OptValue<O, T> = O extends { flag: true }
  ? T
  : O extends { variadic: true }
    ? T extends readonly (infer _E)[]
      ? T
      : T[]
    : HasDefault<O> extends true
      ? T
      : T | undefined;

// Mapped type: the options literal drives the handler's `opts` shape, and
// the Standard Schema `types.output` channel is the ONLY type source:
//   bare schema entry      → its declared output
//   { schema: S }          → S's declared output; no output → unknown
//   { flag: true } (bare)  → boolean
//   { variadic: true }     → element output, arrayed
//   { optionalValue: true} → schema output, else string | boolean
//   everything else        → string — absent a schema, argv IS strings
// Every declared key is present at runtime — absent options take the
// default, else flag → false, else undefined — so members are never
// optional. An absent value-option is undefined, not "" and not null:
// "not given" is its own fact, distinguishable from "given as an empty
// string" and from "given as null".
// Keys remap through CamelKey (`"x-y"` → `xY`).
export type OptsFromOptions<O extends Record<string, OptionInput>> = {
  [K in keyof O as K extends string ? CamelKey<K> : K]: O[K] extends { "~standard": unknown }
    ? SchemaOutput<O[K]> | undefined
    : O[K] extends { validate: unknown }
      ? SchemaOutput<O[K]> | undefined
      : O[K] extends ValidateFn
        ? unknown
        : O[K] extends { schema?: infer S }
          ? [NonNullable<S>] extends [never]
            ? OptValue<O[K], FlagOrString<O[K]>>
            : SchemaOutput<NonNullable<S>> extends infer T
              ? [T] extends [NoSchemaOutput]
                ? unknown
                : [unknown] extends [T]
                  ? unknown
                  : OptValue<O[K], T>
              : unknown
          : OptValue<O[K], FlagOrString<O[K]>>;
};

// The output type of one positional arg entry: `{schema: S}` → S's output,
// a bare string name or schema-less ArgSpec → string.
type ArgOut<T> = T extends string
  ? string
  : T extends { schema: infer S }
    ? [NonNullable<S>] extends [never]
      ? string
      : SchemaOutput<NonNullable<S>> extends infer R
        ? [R] extends [NoSchemaOutput]
          ? unknown
          : R
        : unknown
    : string;

// Mapped tuple: `args` entries drive the handler's `args` tuple shape.
// optional → `Out | undefined` (absent optional is undefined, never null:
// an absent value is "not given", which is not the same as a null value);
// required variadic → `Out, ...Out[]`; optional variadic → `...Out[]`.
// A non-tuple `args` annotation (e.g. a plain `string[]`) keeps the legacy
// `string[]` shape.
export type ArgsFromSpec<
  A extends readonly ArgInput[],
  Acc extends unknown[] = [],
> = number extends A["length"]
  ? Acc extends []
    ? string[]
    : Acc
  : A extends readonly [infer H, ...infer T]
    ? T extends readonly ArgInput[]
      ? H extends { remainder: true }
        ? [...Acc, ArgOut<H>[]]
        : H extends { variadic: true }
          ? [...Acc, ArgOut<H>[]]
          : H extends { optional: true }
            ? ArgsFromSpec<T, [...Acc, ArgOut<H> | undefined]>
            : ArgsFromSpec<T, [...Acc, ArgOut<H>]>
      : Acc
    : Acc;

export interface CommandSpec<
  O extends Record<string, OptionInput>,
  A extends readonly ArgInput[] = readonly ArgInput[],
> {
  args?: A; // positional argument specs, in order
  options?: O;
  schema?: SchemaInput; // validates { opts, args } before the handler
  handler?: (opts: OptsFromOptions<O>, args: ArgsFromSpec<A>) => unknown;
  commands?: Record<string, CommandDef>; // subcommand map — presence makes this a group node
  alias?: string | string[]; // alternate invocation names
  hidden?: boolean; // omit from parent help
}

// Normalized internal shapes: concrete fields, no optional members, so the
// parse loop never branches on member presence.
export interface ArgDef {
  name: string;
  optional: boolean;
  variadic: boolean;
  remainder: boolean;
  keepDash: boolean;
  hasDefault: boolean;
  defaultValue: unknown;
  description: string;
  schema: StandardValidator | null;
}

export interface OptionDef {
  flag: boolean; // consumes no value
  optionalValue: boolean; // bare → true, =attached → string
  variadic: boolean; // value-option accumulating occurrences + followers
  negatable: boolean; // flag accepting --no-<name>
  short: string; // "" = none
  envName: string; // "" = none
  hidden: boolean;
  hasDefault: boolean;
  defaultValue: unknown;
  description: string; // "" = none
  metavar: string; // "" = fall back to the option name in help
  schema: StandardValidator | null;
  optsKey: string; // camelCase-normalized key into the opts record
}

export interface CommandDef {
  description: string;
  args: ArgDef[];
  options: Record<string, OptionDef>;
  commands: Record<string, CommandDef>; // non-empty ⇒ group node
  aliases: string[];
  hidden: boolean;
  schema: StandardValidator | null;
  handler: ((opts: unknown, args: unknown[]) => unknown) | null;
}

// Help rendering knobs. `color` defaults to "auto" (TTY detection plus the
// NO_COLOR / FORCE_COLOR / TERM=dumb conventions); `width` is the wrap
// width (default 78, ignored when <= 0); `sections` switches between the
// sectioned layout (default) and the legacy flat layout;
// `showGlobalOptions` toggles the GLOBAL OPTIONS section (default true).
export interface HelpOptions {
  color?: boolean | "auto";
  width?: number;
  sections?: boolean;
  showGlobalOptions?: boolean;
  theme?: HelpTheme;
  // Escape hatch for hosts where the library cannot see the TTY (a
  // compiled ELF, a wrapped stream): pass the answer in explicitly.
  // Overrides the auto-detection; ignored when `color` is set.
  tty?: boolean;
}

// Per-part ANSI codes for the sectioned help. An empty string turns that
// part off; omitted members fall back to the built-in theme. Only used when
// color is enabled — with color disabled the output carries no escapes.
export interface HelpTheme {
  heading?: string; // section headings (default: bold)
  command?: string; // command names (default: green)
  flag?: string; // option flags (default: green)
  metavar?: string; // metavars and argument names (default: dim)
}

// The program is a root command node with name/version extras. All node
// fields are optional — a program can be pure dispatcher, a single-command
// CLI (args/options/handler, no commands), or both.
export interface ProgramSpec<
  O extends Record<string, OptionInput> = Record<string, OptionInput>,
  A extends readonly ArgInput[] = readonly ArgInput[],
> {
  name: string;
  version?: string;
  description?: string;
  args?: A;
  options?: O;
  schema?: SchemaInput;
  handler?: (opts: OptsFromOptions<O>, args: ArgsFromSpec<A>) => unknown;
  commands?: Record<string, CommandDef>;
  help?: HelpOptions; // help rendering knobs (sectioned layout by default)
  examples?: string; // EXAMPLES section body (raw text)
  learnMore?: string; // LEARN MORE section body (raw text)
  env?: string; // ENVIRONMENT VARIABLES section body (raw text)
}

// The non-generic slice of ProgramSpec the descent/help machinery
// needs — helpers take this so ProgramSpec<O,A> flows through unchecked.
export interface ProgramHead {
  name: string;
  version?: string;
  description?: string;
  help?: HelpOptions;
  examples?: string;
  learnMore?: string;
  env?: string;
}

// What a command-level schema receives.
export interface ParsedInput {
  opts: Record<string, unknown>;
  args: unknown[];
}

// ---------------------------------------------------------------- builtins

// Zero-dependency primitives as Standard-Schema-shaped validators. Each
// factory returns an OptionSpec carrying a TypedValidator, so `opts`
// inference works without any schema library installed. Extra OptionSpec
// fields in `extra` (and metavar overrides) merge over the defaults.

/**
 * @param {BuiltinOptsTwin} [extra]
 * @returns {{schema?: ValidatorTwin, flag?: boolean, optionalValue?: boolean, variadic?: boolean, negatable?: boolean, short?: string, env?: string, hidden?: boolean, default?: unknown, description?: string, metavar?: string}}
 */
export function str<D>(extra: BuiltinOpts & { default: D }): OptionSpec & { schema: TypedValidator<string>; default: D };
export function str(extra?: BuiltinOpts): OptionSpec & { schema: TypedValidator<string>; default?: undefined };
export function str(extra?: BuiltinOpts): OptionSpec & { schema: TypedValidator<string>; default?: unknown } {
  const v: TypedValidator<string> = {
    validate: (value: unknown): StandardResult => {
      if (typeof value === "string") {
        return { value: value };
      }
      return { issues: [{ message: "expected a string" }] };
    },
  };
  const spec: OptionSpec = { schema: v, metavar: "str" };
  // The @returns twin is the boundary type consumers see under
  // --npm-static; the cast agrees with it, so it lowers as a no-op
  // instead of a copy (SC6001) where Node shares the reference.
  return mergeExtra(spec, extra) as OptionSpec & {
    schema: TypedValidator<string>;
    default?: unknown;
  };
}

export function num<D>(extra: NumOpts & { default: D }): OptionSpec & { schema: TypedValidator<number>; default: D };
export function num(extra?: NumOpts): OptionSpec & { schema: TypedValidator<number>; default?: undefined };
export function num(extra?: NumOpts): OptionSpec & { schema: TypedValidator<number>; default?: unknown } {
  const lo = extra !== undefined && extra.min !== undefined ? extra.min : null;
  const hi = extra !== undefined && extra.max !== undefined ? extra.max : null;
  const v: TypedValidator<number> = {
    validate: (value: unknown): StandardResult => {
      const n = typeof value === "number" ? value : Number(value);
      if (Number.isNaN(n)) {
        return { issues: [{ message: "expected a number, got '" + String(value) + "'" }] };
      }
      if (lo !== null && n < lo) {
        return {
          issues: [{ message: "expected a number >= " + String(lo) + ", got " + String(n) }],
        };
      }
      if (hi !== null && n > hi) {
        return {
          issues: [{ message: "expected a number <= " + String(hi) + ", got " + String(n) }],
        };
      }
      return { value: n };
    },
  };
  const spec: OptionSpec = { schema: v, metavar: "n" };
  return mergeExtra(spec, extra) as OptionSpec & {
    schema: TypedValidator<number>;
    default?: unknown;
  };
}

export function int<D>(extra: NumOpts & { default: D }): OptionSpec & { schema: TypedValidator<number>; default: D };
export function int(extra?: NumOpts): OptionSpec & { schema: TypedValidator<number>; default?: undefined };
export function int(extra?: NumOpts): OptionSpec & { schema: TypedValidator<number>; default?: unknown } {
  const lo = extra !== undefined && extra.min !== undefined ? extra.min : null;
  const hi = extra !== undefined && extra.max !== undefined ? extra.max : null;
  const v: TypedValidator<number> = {
    validate: (value: unknown): StandardResult => {
      const n = typeof value === "number" ? value : Number(value);
      if (Number.isNaN(n)) {
        return { issues: [{ message: "expected a number, got '" + String(value) + "'" }] };
      }
      if (!Number.isInteger(n)) {
        return { issues: [{ message: "expected an integer, got " + String(n) }] };
      }
      if (lo !== null && n < lo) {
        return {
          issues: [{ message: "expected an integer >= " + String(lo) + ", got " + String(n) }],
        };
      }
      if (hi !== null && n > hi) {
        return {
          issues: [{ message: "expected an integer <= " + String(hi) + ", got " + String(n) }],
        };
      }
      return { value: n };
    },
  };
  const spec: OptionSpec = { schema: v, metavar: "int" };
  return mergeExtra(spec, extra) as OptionSpec & {
    schema: TypedValidator<number>;
    default?: unknown;
  };
}

export function bool(
  extra?: BuiltinOpts,
): OptionSpec & { flag: true; schema: TypedValidator<boolean>; default?: unknown } {
  const v: TypedValidator<boolean> = {
    validate: (value: unknown): StandardResult => {
      if (value === true || value === "true" || value === "1") {
        return { value: true };
      }
      if (value === false || value === "false" || value === "0") {
        return { value: false };
      }
      return { issues: [{ message: "expected a boolean, got '" + String(value) + "'" }] };
    },
  };
  const spec: OptionSpec = { flag: true, schema: v };
  return mergeExtra(spec, extra) as OptionSpec & {
    flag: true;
    schema: TypedValidator<boolean>;
    default?: unknown;
  };
}

/**
 * @param {{schema?: ValidatorTwin, flag?: boolean, optionalValue?: boolean, variadic?: boolean, negatable?: boolean, short?: string, env?: string, hidden?: boolean, default?: unknown, description?: string, metavar?: string}} spec
 * @param {{flag?: boolean, optionalValue?: boolean, variadic?: boolean, negatable?: boolean, short?: string, env?: string, hidden?: boolean, default?: unknown, description?: string, metavar?: string}} [extra]
 * @returns {{schema?: ValidatorTwin, flag?: boolean, optionalValue?: boolean, variadic?: boolean, negatable?: boolean, short?: string, env?: string, hidden?: boolean, default?: unknown, description?: string, metavar?: string}}
 */
function mergeExtra(spec: OptionSpec, extra?: BuiltinOpts): OptionSpec {
  const out: OptionSpec = {};
  if (spec.schema !== undefined) {
    out.schema = spec.schema;
  }
  if (spec.flag !== undefined) {
    out.flag = spec.flag;
  }
  if (spec.metavar !== undefined) {
    out.metavar = spec.metavar;
  }
  if (extra === undefined) {
    return out;
  }
  if (extra.short !== undefined) {
    out.short = extra.short;
  }
  if (extra.default !== undefined) {
    out.default = extra.default;
  }
  if (extra.description !== undefined) {
    out.description = extra.description;
  }
  if (extra.metavar !== undefined) {
    out.metavar = extra.metavar;
  }
  if (extra.env !== undefined) {
    out.env = extra.env;
  }
  if (extra.hidden !== undefined) {
    out.hidden = extra.hidden;
  }
  return out;
}

// ---------------------------------------------------------------- command()

/**
 * @param {string} description
 * @param {{args?: unknown[], options?: Record<string, unknown>, schema?: SchemaInputTwin, handler?: (opts: unknown, args: unknown[]) => unknown, commands?: Record<string, unknown>, alias?: string | string[], hidden?: boolean}} spec
 * @returns {{description: string, args: {name: string, optional: boolean, variadic: boolean, hasDefault: boolean, defaultValue: unknown, description: string, schema: ValidatorTwin | null}[], options: Record<string, {flag: boolean, optionalValue: boolean, variadic: boolean, negatable: boolean, short: string, envName: string, hidden: boolean, hasDefault: boolean, defaultValue: unknown, description: string, metavar: string, schema: ValidatorTwin | null, optsKey: string}>, commands: Record<string, unknown>, aliases: string[], hidden: boolean, schema: ValidatorTwin | null, handler: ((opts: unknown, args: string[]) => unknown) | null}}
 */
export function command<
  O extends Record<string, OptionInput>,
  const A extends readonly ArgInput[] = readonly ArgInput[],
>(description: string, spec: CommandSpec<O, A>): CommandDef {
  const options = normalizeOptions(spec.options === undefined ? {} : spec.options);
  const defs = normalizeArgs(spec.args === undefined ? [] : spec.args);
  const cmds = spec.commands === undefined ? {} : spec.commands;
  const hasCommands = Object.entries(cmds).length > 0;
  // Upcast the user handler to the dispatch boundary type. A plain
  // `const h = spec.handler` would hold a value declared with the generic
  // OptsFromOptions<O> type — scriptc keeps those as checked-dynamic slots.
  const h =
    spec.handler === undefined
      ? null
      : (spec.handler as (opts: unknown, args: unknown[]) => unknown);
  if (!hasCommands && h === null) {
    throw new Error("E_BAD_OPTION: a leaf command requires a handler");
  }
  const aliases: string[] = [];
  if (spec.alias !== undefined) {
    if (typeof spec.alias === "string") {
      aliases.push(spec.alias);
    } else {
      for (let i = 0; i < spec.alias.length; i++) {
        aliases.push(spec.alias[i]);
      }
    }
  }
  return {
    description: description,
    args: defs,
    options: options,
    commands: cmds,
    aliases: aliases,
    hidden: spec.hidden === true,
    schema: normalizeSchema(spec.schema, "command"),
    handler: h,
  };
}

// Kebab → camel for the `opts` key (commander parity): "template-engine" →
// "templateEngine". The declared record key stays the long flag name.
export function camelKey(name: string): string {
  if (name.indexOf("-") < 0) {
    return name;
  }
  let out = "";
  let upper = false;
  for (let i = 0; i < name.length; i++) {
    const c = name.charAt(i);
    if (c === "-") {
      upper = true;
      continue;
    }
    out = out + (upper ? c.toUpperCase() : c);
    upper = false;
  }
  return out;
}

/**
 * @param {Record<string, unknown>} specOpts
 * @returns {Record<string, {flag: boolean, optionalValue: boolean, variadic: boolean, negatable: boolean, short: string, envName: string, hidden: boolean, hasDefault: boolean, defaultValue: unknown, description: string, metavar: string, schema: ValidatorTwin | null, optsKey: string}>}
 */
function normalizeOptions(specOpts: Record<string, OptionInput>): Record<string, OptionDef> {
  const options: Record<string, OptionDef> = {};
  const entries = Object.entries(specOpts);
  for (let i = 0; i < entries.length; i++) {
    const name = entries[i][0];
    const raw = entries[i][1];
    // Discriminate: a "~standard" or "validate" member (or a bare function)
    // means the entry IS a schema; otherwise it is an OptionSpec literal.
    let flag = false;
    let short = "";
    let desc = "";
    let metavar = "";
    let hasDefault = false;
    let defaultValue: unknown = "";
    let optionalValue = false;
    let variadic = false;
    let negatable = false;
    let envName = "";
    let hidden = false;
    let schemaInput: SchemaInput | undefined;
    if (isSchemaValue(raw)) {
      schemaInput = raw as SchemaInput;
    } else {
      const sp = raw as OptionSpec;
      flag = sp.flag === true;
      optionalValue = sp.optionalValue === true;
      variadic = sp.variadic === true;
      negatable = sp.negatable === true;
      short = sp.short === undefined ? "" : sp.short;
      desc = sp.description === undefined ? "" : sp.description;
      metavar = sp.metavar === undefined ? "" : sp.metavar;
      envName = sp.env === undefined ? "" : sp.env;
      hidden = sp.hidden === true;
      if (sp.schema !== undefined) {
        schemaInput = sp.schema;
      }
      if (sp.default !== undefined) {
        hasDefault = true;
        defaultValue = sp.default;
      }
    }
    if (flag && (optionalValue || variadic)) {
      throw new Error("E_BAD_OPTION: --" + name + " flag cannot be optionalValue or variadic");
    }
    if (optionalValue && variadic) {
      throw new Error("E_BAD_OPTION: --" + name + " cannot be both optionalValue and variadic");
    }
    if (negatable && !flag) {
      throw new Error("E_BAD_OPTION: --" + name + " negatable applies to flags only");
    }
    const def: OptionDef = {
      flag: flag,
      optionalValue: optionalValue,
      variadic: variadic,
      negatable: negatable,
      short: short,
      envName: envName,
      hidden: hidden,
      hasDefault: hasDefault,
      defaultValue: defaultValue,
      description: desc,
      metavar: metavar,
      schema: normalizeSchema(schemaInput, "--" + name),
      optsKey: camelKey(name),
    };
    if (def.short.length > 1) {
      throw new Error("E_BAD_OPTION: --" + name + " short must be a single character");
    }
    // optsKey collision: "x-y" + "xY" normalize to the same opts member.
    const seen = Object.entries(options);
    for (let s = 0; s < seen.length; s++) {
      if (seen[s][1].optsKey === def.optsKey) {
        throw new Error(
          "E_BAD_OPTION: --" +
            name +
            " and --" +
            seen[s][0] +
            " share opts key '" +
            def.optsKey +
            "'",
        );
      }
    }
    if (def.hasDefault) {
      // The default goes through the schema: issues → E_BAD_OPTION with the
      // validator's own message; a morph output becomes the stored default.
      if (def.schema !== null) {
        if (def.variadic) {
          const arr = def.defaultValue;
          if (!Array.isArray(arr)) {
            throw new Error("E_BAD_OPTION: default for --" + name + " must be an array");
          }
          const outs: unknown[] = [];
          for (let d = 0; d < arr.length; d++) {
            const oc = validateValue(def.schema, arr[d], "--" + name);
            if (oc.error !== "") {
              throw new Error("E_BAD_OPTION: " + oc.error);
            }
            outs.push(oc.hasOut ? oc.out : arr[d]);
          }
          def.defaultValue = outs;
        } else {
          const oc = validateValue(def.schema, def.defaultValue, "--" + name);
          if (oc.error !== "") {
            throw new Error("E_BAD_OPTION: " + oc.error);
          }
          if (oc.hasOut) {
            def.defaultValue = oc.out;
          }
        }
      } else {
        let ok = def.flag
          ? typeof def.defaultValue === "boolean"
          : typeof def.defaultValue === "string";
        if (def.variadic) {
          ok = Array.isArray(def.defaultValue);
        }
        if (!ok) {
          throw new Error(
            "E_BAD_OPTION: default for --" +
              name +
              (def.flag
                ? " must be a boolean"
                : def.variadic
                  ? " must be an array"
                  : " must be a string (declare a schema for other types)"),
          );
        }
      }
    }
    options[name] = def;
  }
  return options;
}

function normalizeArgs(
  /**
   * @param {readonly (string | {name: string, optional?: boolean, variadic?: boolean, remainder?: boolean, keepDash?: boolean, description?: string, schema?: SchemaInputTwin, default?: unknown})[]} specArgs
   * @returns {{name: string, optional: boolean, variadic: boolean, remainder: boolean, keepDash: boolean, hasDefault: boolean, defaultValue: unknown, description: string, schema: ValidatorTwin | null}[]}
   */
  specArgs: readonly ArgInput[],
): ArgDef[] {
  const defs: ArgDef[] = [];
  let sawOptional = false;
  // Pre-pass: at most one remainder arg per command. Checked before the
  // per-arg rules so two remainders always report THIS cause, not the
  // must-be-last rule that the first one would trip.
  let remCount = 0;
  let remName = "";
  for (let r = 0; r < specArgs.length; r++) {
    const re = specArgs[r];
    if (typeof re !== "string" && re.remainder === true) {
      remCount = remCount + 1;
      if (remCount === 2) {
        remName = re.name;
      }
    }
  }
  if (remCount > 1) {
    throw new Error("E_BAD_OPTION: only one remainder arg per command (<" + remName + ">)");
  }
  for (let i = 0; i < specArgs.length; i++) {
    const entry = specArgs[i];
    const def: ArgDef = {
      name: "",
      optional: false,
      variadic: false,
      remainder: false,
      keepDash: false,
      hasDefault: false,
      defaultValue: null,
      description: "",
      schema: null,
    };
    if (typeof entry === "string") {
      def.name = entry;
    } else {
      def.name = entry.name;
      def.optional = entry.optional === true;
      def.variadic = entry.variadic === true;
      def.remainder = entry.remainder === true;
      def.keepDash = entry.keepDash === true;
      def.description = entry.description === undefined ? "" : entry.description;
      def.schema = normalizeSchema(entry.schema, "<" + entry.name + ">");
      if (entry.default !== undefined) {
        def.hasDefault = true;
        def.defaultValue = entry.default;
      }
    }
    if (def.name === "") {
      throw new Error("E_BAD_OPTION: positional arg needs a name");
    }
    if (def.variadic && i !== specArgs.length - 1) {
      throw new Error("E_BAD_OPTION: variadic arg <" + def.name + "> must be last");
    }
    if (def.remainder) {
      if (i !== specArgs.length - 1) {
        throw new Error("E_BAD_OPTION: remainder arg <" + def.name + "> must be last");
      }
      if (def.variadic) {
        throw new Error("E_BAD_OPTION: remainder arg <" + def.name + "> cannot also be variadic");
      }
    }
    if (def.keepDash && !def.remainder) {
      throw new Error("E_BAD_OPTION: keepDash applies to remainder args only");
    }
    if (sawOptional && !def.optional && !def.variadic && !def.remainder) {
      throw new Error(
        "E_BAD_OPTION: required arg <" + def.name + "> cannot follow an optional arg",
      );
    }
    if (def.optional) {
      sawOptional = true;
    }
    if (def.hasDefault && def.schema !== null) {
      const oc = validateValue(def.schema, def.defaultValue, "<" + def.name + ">");
      if (oc.error !== "") {
        throw new Error("E_BAD_OPTION: " + oc.error);
      }
      if (oc.hasOut) {
        def.defaultValue = oc.out;
      }
    }
    defs.push(def);
  }
  return defs;
}

// An options entry is a schema when it carries "~standard" or "validate",
// or when it is a bare function. OptionSpec never has those members, so the
// discriminator cannot collide (a zod schema's `.description` is never
// reached — "~standard" wins).
function isSchemaValue(v: unknown): boolean {
  if (typeof v === "function") {
    return true;
  }
  const s = v as StandardSchemaInput;
  return s["~standard"] !== undefined || s.validate !== undefined;
}

// Unwrap a SchemaInput to the callable validator: a bare function first,
// then the "~standard" props (the spec's consumption path — an arktype Type
// or zod schema carries no top-level validate), then a bare validator.
// Throws at construction when no validate path exists so a schema-less
// "schema" can never silently pass.
function normalizeSchema(input: SchemaInput | undefined, label: string): StandardValidator | null {
  // JSDoc twin for --npm-static consumers (no .d.ts surface): the literal
  // shape is what makes the `schema` member of OptionDef/ArgDef records
  // concrete under dist-JS inference (SC9001 "field is nullT" without it).
  /**
   * @param {SchemaInputTwin | undefined} input
   * @param {string} label
   * @returns {ValidatorTwin | null}
   */
  if (input === undefined) {
    return null;
  }
  if (typeof input === "function") {
    return { validate: input };
  }
  const std = input["~standard"];
  if (std !== undefined && std.validate !== undefined) {
    return std;
  }
  if (input.validate !== undefined) {
    return input as StandardValidator;
  }
  throw new Error("E_BAD_OPTION: " + label + " schema has neither ~standard.validate nor validate");
}

// The program spec is a root node: same normalization as command() minus
// the wrapper. run()/runAsync() call this once per invocation.
function normalizeRoot<O extends Record<string, OptionInput>, A extends readonly ArgInput[]>(
  prog: ProgramSpec<O, A>,
): CommandDef {
  const cmds = prog.commands === undefined ? {} : prog.commands;
  const h =
    prog.handler === undefined
      ? null
      : (prog.handler as (opts: unknown, args: unknown[]) => unknown);
  return {
    description: prog.description === undefined ? "" : prog.description,
    args: normalizeArgs(prog.args === undefined ? [] : prog.args),
    options: normalizeOptions(prog.options === undefined ? {} : prog.options),
    commands: cmds,
    aliases: [],
    hidden: false,
    schema: normalizeSchema(prog.schema, "program"),
    handler: h,
  };
}

// ---------------------------------------------------------------- run()

// Returns the process exit code; prints help to stdout and errors to
// stderr. Typical entry point: `process.exit(run({...}))` — run() itself
// never exits, so it stays unit-testable under plain Node. A handler or
// validator returning a Promise is a clean error — use runAsync.
export function run<
  O extends Record<string, OptionInput>,
  const A extends readonly ArgInput[] = readonly ArgInput[],
>(prog: ProgramSpec<O, A>, argv?: string[]): number {
  const args = argv === undefined ? process.argv.slice(2) : argv;
  // Upcast before touching the spec — a value declared with the generic
  // ProgramSpec<O,A> type has no static lowering (SC6104 dynamic slot).
  const root = normalizeRoot(prog as ProgramSpec<Record<string, OptionInput>, readonly ArgInput[]>);
  const head = prog as ProgramHead;
  const code = runNode(head, head.name, root, args);
  return code === -1 ? 1 : code;
}

// Async twin: awaits Promise-returning handlers and Promise-returning
// Standard Schema validators. Entry idiom for Node or ELF:
// `runAsync(prog).then((c) => process.exit(c))` (avoids top-level await).
export function runAsync<
  O extends Record<string, OptionInput>,
  const A extends readonly ArgInput[] = readonly ArgInput[],
>(prog: ProgramSpec<O, A>, argv?: string[]): Promise<number> {
  const args = argv === undefined ? process.argv.slice(2) : argv;
  const root = normalizeRoot(prog as ProgramSpec<Record<string, OptionInput>, readonly ArgInput[]>);
  const head = prog as ProgramHead;
  return runNodeAsync(head, head.name, root, args);
}

// ---------------------------------------------------------------- parsing

function fail(msg: string): number {
  console.error("error: " + msg);
  return 1;
}

// Find a subcommand or alias by name; returns the [name, def] entry or null.
function findCommand(cmds: Record<string, CommandDef>, name: string): [string, CommandDef] | null {
  const entries = Object.entries(cmds);
  for (let i = 0; i < entries.length; i++) {
    if (entries[i][0] === name) {
      return entries[i];
    }
    const aliases = entries[i][1].aliases;
    for (let a = 0; a < aliases.length; a++) {
      if (aliases[a] === name) {
        return entries[i];
      }
    }
  }
  return null;
}

// The token-scanning half of descent — identical for sync and async runs.
// Fills `values` (raw effective option values) and `positionals`; returns
// early via `done` (help/version printed, or an error already reported) or
// signals descent into `child`/`rest`/`helpTokens`.
interface Scan {
  done: boolean; // run() should return `code` immediately
  code: number;
  descend: boolean; // a subcommand matched — descend into child/rest
  child: CommandDef | null;
  childName: string;
  rest: string[];
  helpTokens: string[]; // `help <path…>` walk request
  values: Record<string, unknown>;
  positionals: string[];
  unknownCommand: string; // "" or the unmatched operand (commands + no args)
  tail: string[]; // verbatim remainder tokens (remainder args only)
}

function seedValues(optionEntries: [string, OptionDef][]): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  // Seed every declared key: validated default, else env value, else the
  // zero value — false for flags, [] for variadic, undefined for value-options.
  // An absent value-option is "not given", which is not the same as "given as
  // an empty string"; a consumer narrowing on `=== undefined` can tell them
  // apart, and a schema that rejects undefined makes the option required.
  for (let i = 0; i < optionEntries.length; i++) {
    const def = optionEntries[i][1];
    const key = def.optsKey;
    if (def.hasDefault) {
      values[key] = def.defaultValue;
    } else if (def.envName !== "" && process.env[def.envName] !== undefined) {
      values[key] = process.env[def.envName];
    } else if (def.flag) {
      values[key] = false;
    } else if (def.variadic) {
      values[key] = [];
    } else {
      values[key] = undefined;
    }
  }
  return values;
}

function scanNode(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  root: CommandDef,
  args: string[],
): Scan {
  const optionEntries = Object.entries(node.options);
  const cmdEntries = Object.entries(node.commands);
  const hasCommands = cmdEntries.length > 0;
  const values = seedValues(optionEntries);
  const positionals: string[] = [];
  const tail: string[] = [];
  const out: Scan = {
    done: false,
    code: 0,
    descend: false,
    child: null,
    childName: "",
    rest: [],
    helpTokens: [],
    values: values,
    positionals: positionals,
    unknownCommand: "",
    tail: tail,
  };

  // A remainder arg switches this node to passthrough mode: option parsing
  // ends at the first non-option token (or at `--`); everything from there on
  // is captured verbatim. Nodes without a remainder keep the legacy behavior.
  let remDef: ArgDef | null = null;
  let remKeepDash = false;
  // Required positionals declared BEFORE the remainder consume their tokens
  // first; optional ones never consume (they fall back to default/null).
  let remPre = 0;
  const last = node.args.length - 1;
  if (node.args.length > 0 && node.args[last].remainder) {
    remDef = node.args[last];
    remKeepDash = remDef.keepDash;
    for (let p = 0; p < last; p++) {
      if (!node.args[p].optional) {
        remPre = remPre + 1;
      }
    }
  }

  let endOpts = false;
  let passthrough = false;
  let preFilled = 0;
  let i = 0;
  while (i < args.length) {
    const tok = args[i];
    // Passthrough: the tail is captured verbatim — no option parsing, no
    // help interception. `--help` here belongs to the user's command.
    if (passthrough) {
      tail.push(tok);
      i = i + 1;
      continue;
    }
    if (endOpts) {
      if (remDef !== null) {
        if (preFilled < remPre) {
          positionals.push(tok);
          preFilled = preFilled + 1;
        } else {
          // keepDash keeps the `--` token itself as the first element
          // (argparse-style); by default it is consumed silently.
          if (remKeepDash && tail.length === 0) {
            tail.push("--");
          }
          tail.push(tok);
        }
      } else {
        positionals.push(tok);
      }
      i = i + 1;
      continue;
    }
    if (tok === "--") {
      endOpts = true;
      i = i + 1;
      continue;
    }
    if (tok === "--help") {
      printNodeHelp(prog, pathLabel, node, root);
      out.done = true;
      return out;
    }
    if (tok === "--version" && pathLabel === prog.name) {
      if (prog.version === undefined) {
        console.log(prog.name);
      } else {
        console.log(prog.name + " " + prog.version);
      }
      out.done = true;
      return out;
    }
    if (tok.length > 2 && tok.substring(0, 2) === "--") {
      // --name or --name=value. Attached values stay strings — the
      // validator owns interpretation, including "false"/"0" on flags.
      let body = tok.substring(2);
      let attached = "";
      let hasAttached = false;
      const eq = body.indexOf("=");
      if (eq >= 0) {
        attached = body.substring(eq + 1);
        body = body.substring(0, eq);
        hasAttached = true;
      }
      let k = findLong(optionEntries, body);
      // Negated flag form: --no-<name> sets a negatable flag to false.
      if (k < 0 && body.length > 3 && body.substring(0, 3) === "no-") {
        const base = body.substring(3);
        const nk = findLong(optionEntries, base);
        if (nk >= 0 && optionEntries[nk][1].flag && optionEntries[nk][1].negatable) {
          if (hasAttached) {
            out.done = true;
            out.code = fail("--no-" + base + " takes no value");
            return out;
          }
          values[optionEntries[nk][1].optsKey] = false;
          i = i + 1;
          continue;
        }
      }
      if (k < 0) {
        out.done = true;
        out.code = fail("unknown option '--" + body + "'");
        return out;
      }
      const def = optionEntries[k][1];
      if (def.flag) {
        if (!hasAttached) {
          values[def.optsKey] = true;
        } else {
          values[def.optsKey] = attached;
        }
      } else if (def.optionalValue) {
        if (hasAttached) {
          values[def.optsKey] = attached;
        } else {
          values[def.optsKey] = true;
        }
      } else if (def.variadic) {
        if (hasAttached) {
          pushVar(values, def.optsKey, attached);
        } else {
          let took = 0;
          while (i + 1 < args.length && args[i + 1].charAt(0) !== "-") {
            pushVar(values, def.optsKey, args[i + 1]);
            i = i + 1;
            took = took + 1;
          }
          if (took === 0) {
            out.done = true;
            out.code = fail("--" + body + " requires at least one value");
            return out;
          }
        }
      } else {
        let raw = "";
        if (hasAttached) {
          raw = attached;
        } else {
          if (i + 1 >= args.length) {
            out.done = true;
            out.code = fail("--" + body + " requires a value");
            return out;
          }
          i = i + 1;
          raw = args[i];
        }
        values[def.optsKey] = raw;
      }
      i = i + 1;
      continue;
    }
    if (tok.length > 1 && tok.charAt(0) === "-") {
      // Short cluster: -u, -t 3, -t3, -ut3 (flag shorts may cluster; a
      // value-taking short consumes the rest of the token or next arg).
      let j = 1;
      let bail = false;
      while (j < tok.length) {
        const c = tok.charAt(j);
        const k = findShort(optionEntries, c);
        if (k < 0) {
          if (c === "h" && j === 1 && tok.length === 2) {
            printNodeHelp(prog, pathLabel, node, root);
            out.done = true;
            return out;
          }
          out.done = true;
          out.code = fail("unknown option '-" + c + "'");
          return out;
        }
        const def = optionEntries[k][1];
        if (def.flag) {
          values[def.optsKey] = true;
          j = j + 1;
          continue;
        }
        if (def.optionalValue) {
          // -x bare → true; -xv or -x=v → "v"; -x v keeps v a positional.
          if (j + 1 < tok.length) {
            let raw = tok.substring(j + 1);
            if (raw.charAt(0) === "=") {
              raw = raw.substring(1);
            }
            values[def.optsKey] = raw;
          } else {
            values[def.optsKey] = true;
          }
          j = tok.length;
          continue;
        }
        if (def.variadic) {
          if (j + 1 < tok.length) {
            let raw = tok.substring(j + 1);
            if (raw.charAt(0) === "=") {
              raw = raw.substring(1);
            }
            pushVar(values, def.optsKey, raw);
          } else {
            let took = 0;
            while (i + 1 < args.length && args[i + 1].charAt(0) !== "-") {
              pushVar(values, def.optsKey, args[i + 1]);
              i = i + 1;
              took = took + 1;
            }
            if (took === 0) {
              out.done = true;
              out.code = fail("-" + c + " requires at least one value");
              bail = true;
              break;
            }
          }
          j = tok.length;
          continue;
        }
        let raw = "";
        if (j + 1 < tok.length) {
          raw = tok.substring(j + 1);
          if (raw.charAt(0) === "=") {
            raw = raw.substring(1);
          }
        } else {
          if (i + 1 >= args.length) {
            out.done = true;
            out.code = fail("-" + c + " requires a value");
            bail = true;
            break;
          }
          i = i + 1;
          raw = args[i];
        }
        values[def.optsKey] = raw;
        j = tok.length;
      }
      if (bail) {
        return out;
      }
      i = i + 1;
      continue;
    }
    // Non-option token: subcommand/alias match descends (parent options
    // before the token stay bound to the parent); `help` walks the tree.
    if (hasCommands) {
      if (tok === "help") {
        const rest: string[] = [];
        for (let r = i + 1; r < args.length; r++) {
          rest.push(args[r]);
        }
        out.helpTokens = rest;
        return out;
      }
      const found = findCommand(node.commands, tok);
      if (found !== null) {
        out.descend = true;
        out.child = found[1];
        out.childName = found[0];
        const rest: string[] = [];
        for (let r = i + 1; r < args.length; r++) {
          rest.push(args[r]);
        }
        out.rest = rest;
        return out;
      }
      if (node.args.length === 0) {
        // Commands-only node: an unmatched operand is an unknown command.
        // --- A3: did-you-mean suggestions ---
        out.done = true;
        out.code = printUnknownCommand(prog, pathLabel, node, tok);
        return out;
      }
    }
    if (remDef !== null && preFilled >= remPre) {
      // Passthrough onset (clipanion Option.Proxy semantics): option parsing
      // stops here; this and every following token is captured verbatim —
      // help does NOT win past this point.
      passthrough = true;
      tail.push(tok);
      i = i + 1;
      continue;
    }
    positionals.push(tok);
    if (remDef !== null && preFilled < remPre) {
      preFilled = preFilled + 1;
    }
    i = i + 1;
  }
  return out;
}

// values[key] reads are dynamic-record-read safe (writes only); reads go
// through valueOf(). pushVar appends to the variadic array — and always
// re-stores it, because an `as string[]` cast on a record-read value may
// produce a copy under scriptc (mutating the cast result silently loses
// elements in the ELF; verified empirically 2026-11-08).
function pushVar(values: Record<string, unknown>, key: string, item: string): void {
  const cur = valueOf(values, key);
  const arr = Array.isArray(cur) ? (cur as string[]) : [];
  arr.push(item);
  values[key] = arr;
}

// Assign collected positionals to the declared ArgDefs and run each arg
// schema (sync). Returned `args` is the dense slot array handed to the
// handler — absent optionals hold their validated default or null.
interface Assigned {
  error: string; // "" = ok
  args: unknown[];
}

function assignArgs(node: CommandDef, positionals: string[], tail: string[]): Assigned {
  const defs = node.args;
  const slots: unknown[] = [];
  let pos = 0;
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i];
    if (def.remainder) {
      // The passthrough tail is captured verbatim: each token is copied as
      // the raw string even when a schema is declared (schemas do not run —
      // the value belongs to the wrapped command, not to us).
      const rest: string[] = [];
      for (let t = 0; t < tail.length; t++) {
        rest.push(tail[t]);
      }
      if (!def.optional && rest.length === 0) {
        return { error: "missing required argument '" + def.name + "'", args: [] };
      }
      slots.push(rest);
      continue;
    }
    if (def.variadic) {
      const rest: unknown[] = [];
      while (pos < positionals.length) {
        const oc = validateArg(def, positionals[pos]);
        if (oc.error !== "") {
          return { error: oc.error, args: [] };
        }
        rest.push(oc.hasOut ? oc.out : positionals[pos]);
        pos = pos + 1;
      }
      if (!def.optional && rest.length === 0) {
        return { error: "missing required argument '" + def.name + "'", args: [] };
      }
      slots.push(rest);
      continue;
    }
    if (pos < positionals.length) {
      const oc = validateArg(def, positionals[pos]);
      if (oc.error !== "") {
        return { error: oc.error, args: [] };
      }
      slots.push(oc.hasOut ? oc.out : positionals[pos]);
      pos = pos + 1;
      continue;
    }
    if (def.optional) {
      // Absent optional: undefined, never null. "Not given" and "given as
      // null" are different facts, and a consumer narrowing on `=== undefined`
      // can tell them apart. A declared default still wins.
      slots.push(def.hasDefault ? def.defaultValue : undefined);
      continue;
    }
    return { error: "missing required argument '" + def.name + "'", args: [] };
  }
  if (pos < positionals.length) {
    return { error: "unexpected argument '" + positionals[pos] + "'", args: [] };
  }
  return { error: "", args: slots };
}

// Async twin of assignArgs: identical walk, but each arg schema outcome is
// awaited so Promise-returning validators work under runAsync.
async function assignArgsAsync(
  node: CommandDef,
  positionals: string[],
  tail: string[],
): Promise<Assigned> {
  const defs = node.args;
  const slots: unknown[] = [];
  let pos = 0;
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i];
    if (def.remainder) {
      const rest: string[] = [];
      for (let t = 0; t < tail.length; t++) {
        rest.push(tail[t]);
      }
      if (!def.optional && rest.length === 0) {
        return { error: "missing required argument '" + def.name + "'", args: [] };
      }
      slots.push(rest);
      continue;
    }
    if (def.variadic) {
      const rest: unknown[] = [];
      while (pos < positionals.length) {
        const oc = await validateArgAsync(def, positionals[pos]);
        if (oc.error !== "") {
          return { error: oc.error, args: [] };
        }
        rest.push(oc.hasOut ? oc.out : positionals[pos]);
        pos = pos + 1;
      }
      if (!def.optional && rest.length === 0) {
        return { error: "missing required argument '" + def.name + "'", args: [] };
      }
      slots.push(rest);
      continue;
    }
    if (pos < positionals.length) {
      const oc = await validateArgAsync(def, positionals[pos]);
      if (oc.error !== "") {
        return { error: oc.error, args: [] };
      }
      slots.push(oc.hasOut ? oc.out : positionals[pos]);
      pos = pos + 1;
      continue;
    }
    if (def.optional) {
      // Absent optional: undefined, never null. "Not given" and "given as
      // null" are different facts, and a consumer narrowing on `=== undefined`
      // can tell them apart. A declared default still wins.
      slots.push(def.hasDefault ? def.defaultValue : undefined);
      continue;
    }
    return { error: "missing required argument '" + def.name + "'", args: [] };
  }
  if (pos < positionals.length) {
    return { error: "unexpected argument '" + positionals[pos] + "'", args: [] };
  }
  return { error: "", args: slots };
}

function validateArg(def: ArgDef, raw: string): ValidateOutcome {
  if (def.schema === null) {
    return { error: "", hasOut: false, out: null };
  }
  return validateValue(def.schema, raw, "<" + def.name + ">");
}

async function validateArgAsync(def: ArgDef, raw: string): Promise<ValidateOutcome> {
  if (def.schema === null) {
    return { error: "", hasOut: false, out: null };
  }
  return validateValueAsync(def.schema, raw, "<" + def.name + ">");
}

// The schema boundary: every option's effective value (explicit, env,
// default, or zero) passes its validator and the OUTPUT is stored — morphs
// apply. Schema-less flags coerce "true"/"1"/"false"/"0" attached forms.
// Variadic options validate per element and store the outputs array.
function validateOptsSync(
  optionEntries: [string, OptionDef][],
  values: Record<string, unknown>,
): string {
  for (let e = 0; e < optionEntries.length; e++) {
    const def = optionEntries[e][1];
    const v = valueOf(values, def.optsKey);
    // An absent value-option stays undefined: there is nothing to validate,
    // and running the schema on undefined would either throw or coerce a
    // value the user never gave. A declared default was already validated
    // at command() time.
    if (v === undefined && !def.flag) {
      continue;
    }
    if (def.schema !== null) {
      if (def.variadic) {
        const outs: unknown[] = [];
        const arr = Array.isArray(v) ? (v as unknown[]) : [];
        for (let m = 0; m < arr.length; m++) {
          const oc = validateValue(def.schema, arr[m], "--" + optionEntries[e][0]);
          if (oc.error !== "") {
            return oc.error;
          }
          outs.push(oc.hasOut ? oc.out : arr[m]);
        }
        values[def.optsKey] = outs;
      } else {
        const oc = validateValue(def.schema, v, "--" + optionEntries[e][0]);
        if (oc.error !== "") {
          return oc.error;
        }
        if (oc.hasOut) {
          values[def.optsKey] = oc.out;
        }
      }
    } else if (def.flag && typeof v === "string") {
      if (v === "true" || v === "1") {
        values[def.optsKey] = true;
      } else if (v === "false" || v === "0") {
        values[def.optsKey] = false;
      } else {
        return "--" + optionEntries[e][0] + ": expected a boolean, got '" + v + "'";
      }
    }
  }
  return "";
}

async function validateOptsAsync(
  optionEntries: [string, OptionDef][],
  values: Record<string, unknown>,
): Promise<string> {
  for (let e = 0; e < optionEntries.length; e++) {
    const def = optionEntries[e][1];
    const v = valueOf(values, def.optsKey);
    // An absent value-option stays undefined: there is nothing to validate,
    // and running the schema on undefined would either throw or coerce a
    // value the user never gave. A declared default was already validated
    // at command() time.
    if (v === undefined && !def.flag) {
      continue;
    }
    if (def.schema !== null) {
      if (def.variadic) {
        const outs: unknown[] = [];
        const arr = Array.isArray(v) ? (v as unknown[]) : [];
        for (let m = 0; m < arr.length; m++) {
          const oc = await validateValueAsync(def.schema, arr[m], "--" + optionEntries[e][0]);
          if (oc.error !== "") {
            return oc.error;
          }
          outs.push(oc.hasOut ? oc.out : arr[m]);
        }
        values[def.optsKey] = outs;
      } else {
        const oc = await validateValueAsync(def.schema, v, "--" + optionEntries[e][0]);
        if (oc.error !== "") {
          return oc.error;
        }
        if (oc.hasOut) {
          values[def.optsKey] = oc.out;
        }
      }
    } else if (def.flag && typeof v === "string") {
      if (v === "true" || v === "1") {
        values[def.optsKey] = true;
      } else if (v === "false" || v === "0") {
        values[def.optsKey] = false;
      } else {
        return "--" + optionEntries[e][0] + ": expected a boolean, got '" + v + "'";
      }
    }
  }
  return "";
}

// values[name] would be a dynamic record read (SC1090); walk entries.
function valueOf(rec: Record<string, unknown>, key: string): unknown {
  const entries = Object.entries(rec);
  for (let i = 0; i < entries.length; i++) {
    if (entries[i][0] === key) {
      return entries[i][1];
    }
  }
  return null;
}

function findLong(entries: [string, OptionDef][], name: string): number {
  for (let i = 0; i < entries.length; i++) {
    if (entries[i][0] === name) {
      return i;
    }
  }
  return -1;
}

function findShort(entries: [string, OptionDef][], c: string): number {
  for (let i = 0; i < entries.length; i++) {
    if (entries[i][1].short === c) {
      return i;
    }
  }
  return -1;
}

interface ValidateOutcome {
  error: string; // "" = success
  hasOut: boolean; // the validator returned a (possibly morphed) value
  out: unknown;
}

// Run one validator and normalize the result: issues join into one error
// string (validator-owned messages), a success `value` becomes `out` so
// callers can store morphed output. A Promise result is a clean error.
function validateValue(v: StandardValidator, value: unknown, label: string): ValidateOutcome {
  const r = v.validate(value);
  if (r instanceof Promise) {
    return {
      error: label + ": async validators are not supported (schema returned a Promise)",
      hasOut: false,
      out: null,
    };
  }
  const issues = r.issues;
  if (issues !== undefined && issues !== null && issues.length > 0) {
    let msg = label + ": ";
    for (let i = 0; i < issues.length; i++) {
      if (i > 0) {
        msg = msg + "; ";
      }
      msg = msg + (issues[i].message === "" ? "validation failed" : issues[i].message);
    }
    return { error: msg, hasOut: false, out: null };
  }
  if (r.value !== undefined) {
    return { error: "", hasOut: true, out: r.value };
  }
  return { error: "", hasOut: false, out: null };
}

async function validateValueAsync(
  v: StandardValidator,
  value: unknown,
  label: string,
): Promise<ValidateOutcome> {
  const r = v.validate(value);
  const rr = r instanceof Promise ? await r : r;
  const issues = rr.issues;
  if (issues !== undefined && issues !== null && issues.length > 0) {
    let msg = label + ": ";
    for (let i = 0; i < issues.length; i++) {
      if (i > 0) {
        msg = msg + "; ";
      }
      msg = msg + (issues[i].message === "" ? "validation failed" : issues[i].message);
    }
    return { error: msg, hasOut: false, out: null };
  }
  if (rr.value !== undefined) {
    return { error: "", hasOut: true, out: rr.value };
  }
  return { error: "", hasOut: false, out: null };
}

// ---------------------------------------------------------------- descent

// Command-level schema on {opts,args}, then handler dispatch. Reached at a
// leaf or at a group that ran out of subcommand tokens.
function finishNodeSync(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  root: CommandDef,
  values: Record<string, unknown>,
  slots: unknown[],
): number {
  const optionEntries = Object.entries(node.options);
  const vErr = validateOptsSync(optionEntries, values);
  if (vErr !== "") {
    return fail(vErr);
  }
  if (node.schema !== null) {
    const input: ParsedInput = { opts: values, args: slots };
    const oc = validateValue(node.schema, input, pathLabel);
    if (oc.error !== "") {
      return fail(oc.error);
    }
  }
  if (node.handler === null) {
    printNodeHelp(prog, pathLabel, node, root);
    return 0;
  }
  const r = node.handler(values, slots);
  if (r instanceof Promise) {
    return fail("handler returned a Promise — use runAsync(prog)");
  }
  return 0;
}

async function finishNodeAsync(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  root: CommandDef,
  values: Record<string, unknown>,
  slots: unknown[],
): Promise<number> {
  const optionEntries = Object.entries(node.options);
  const vErr = await validateOptsAsync(optionEntries, values);
  if (vErr !== "") {
    return fail(vErr);
  }
  if (node.schema !== null) {
    const input: ParsedInput = { opts: values, args: slots };
    const oc = await validateValueAsync(node.schema, input, pathLabel);
    if (oc.error !== "") {
      return fail(oc.error);
    }
  }
  if (node.handler === null) {
    printNodeHelp(prog, pathLabel, node, root);
    return 0;
  }
  const r = node.handler(values, slots);
  if (r instanceof Promise) {
    await r;
  }
  return 0;
}

// `help <path…>` — walk the tree by command names and print that node's
// help. Unknown segments fall back to the suggestion machinery.
function walkHelp(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  root: CommandDef,
  tokens: string[],
): number {
  if (tokens.length === 0) {
    printNodeHelp(prog, pathLabel, node, root);
    return 0;
  }
  const found = findCommand(node.commands, tokens[0]);
  if (found === null) {
    // --- A3: did-you-mean suggestions ---
    return printUnknownCommand(prog, pathLabel, node, tokens[0]);
  }
  const rest: string[] = [];
  for (let i = 1; i < tokens.length; i++) {
    rest.push(tokens[i]);
  }
  return walkHelp(prog, pathLabel + " " + found[0], found[1], root, rest);
}

function runNode(prog: ProgramHead, pathLabel: string, node: CommandDef, args: string[]): number {
  const root = node;
  let cur = node;
  let curArgs = args;
  let path = pathLabel;
  for (;;) {
    const sc = scanNode(prog, path, cur, root, curArgs);
    if (sc.helpTokens.length > 0) {
      return walkHelp(prog, path, cur, root, sc.helpTokens);
    }
    if (sc.done) {
      return sc.code;
    }
    const asg = assignArgs(cur, sc.positionals, sc.tail);
    if (asg.error !== "") {
      return fail(asg.error);
    }
    if (sc.descend && sc.child !== null) {
      // Parent opts/args/schema validate before descent (a bad --parent
      // flag fails at the parent even when the command line continues
      // below into a subcommand).
      const optionEntries = Object.entries(cur.options);
      const vErr = validateOptsSync(optionEntries, sc.values);
      if (vErr !== "") {
        return fail(vErr);
      }
      if (cur.schema !== null) {
        const input: ParsedInput = { opts: sc.values, args: asg.args };
        const oc = validateValue(cur.schema, input, path);
        if (oc.error !== "") {
          return fail(oc.error);
        }
      }
      path = path + " " + sc.childName;
      cur = sc.child;
      curArgs = sc.rest;
      continue;
    }
    return finishNodeSync(prog, path, cur, root, sc.values, asg.args);
  }
}

async function runNodeAsync(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  args: string[],
): Promise<number> {
  const root = node;
  let cur = node;
  let curArgs = args;
  let path = pathLabel;
  for (;;) {
    const sc = scanNode(prog, path, cur, root, curArgs);
    if (sc.helpTokens.length > 0) {
      return walkHelp(prog, path, cur, root, sc.helpTokens);
    }
    if (sc.done) {
      return sc.code;
    }
    const asg = await assignArgsAsync(cur, sc.positionals, sc.tail);
    if (asg.error !== "") {
      return fail(asg.error);
    }
    if (sc.descend && sc.child !== null) {
      const optionEntries = Object.entries(cur.options);
      const vErr = await validateOptsAsync(optionEntries, sc.values);
      if (vErr !== "") {
        return fail(vErr);
      }
      if (cur.schema !== null) {
        const input: ParsedInput = { opts: sc.values, args: asg.args };
        const oc = await validateValueAsync(cur.schema, input, path);
        if (oc.error !== "") {
          return fail(oc.error);
        }
      }
      path = path + " " + sc.childName;
      cur = sc.child;
      curArgs = sc.rest;
      continue;
    }
    return finishNodeAsync(prog, path, cur, root, sc.values, asg.args);
  }
}

// ---------------------------------------------------------------- help

// The legacy (flat) layout: Usage / Arguments / Commands / Options with a
// flat `name version — description` head. Kept byte-compatible with the
// pre-v1 output and reachable via `help: { sections: false }`.

function pad(s: string, w: number): string {
  let out = s;
  while (out.length < w) {
    out = out + " ";
  }
  return out;
}

// metavar label for one declared arg: <req> / [opt] / <var...> / [var...].
function argLabel(def: ArgDef): string {
  let inner = def.name;
  if (def.variadic || def.remainder) {
    inner = inner + "...";
  }
  return def.optional ? "[" + inner + "]" : "<" + inner + ">";
}

// ---------------------------------------------------------------- colors

const ANSI_RESET = "\u001b[0m";
const ANSI_BOLD = "\u001b[1m";
const ANSI_GREEN = "\u001b[32m";
const ANSI_DIM = "\u001b[2m";

// Default wrap width for the sectioned layout.
const DEFAULT_HELP_WIDTH = 78;

// The resolved theme: one escape sequence per part, "" = that part is off.
interface ResolvedTheme {
  heading: string;
  command: string;
  flag: string;
  metavar: string;
}

function resolveTheme(t: HelpTheme | undefined): ResolvedTheme {
  let heading = ANSI_BOLD;
  let command = ANSI_GREEN;
  let flag = ANSI_GREEN;
  let metavar = ANSI_DIM;
  if (t !== undefined) {
    if (t.heading !== undefined) {
      heading = t.heading;
    }
    if (t.command !== undefined) {
      command = t.command;
    }
    if (t.flag !== undefined) {
      flag = t.flag;
    }
    if (t.metavar !== undefined) {
      metavar = t.metavar;
    }
  }
  return { heading: heading, command: command, flag: flag, metavar: metavar };
}

// One environment read. A missing variable reads as the empty string.
function envValue(name: string): string {
  const v = process.env[name];
  if (v === undefined) {
    return "";
  }
  return v;
}

// Is stdout a terminal? The compiled ELF may not expose process.stdout at
// all, so the read is guarded and falls back to false.
function detectTTY(): boolean {
  try {
    const so: unknown = process.stdout;
    if (so === undefined || so === null) {
      return false;
    }
    const t: unknown = (so as { isTTY?: unknown }).isTTY;
    return t === true;
  } catch {
    return false;
  }
}

// The auto-detection policy shared by shouldColor() and the renderer:
// NO_COLOR wins over FORCE_COLOR (an explicit opt-out beats an opt-in),
// TERM=dumb disables, otherwise color follows the TTY check.
function autoColor(tty: boolean): boolean {
  if (envValue("NO_COLOR") !== "") {
    return false;
  }
  if (envValue("FORCE_COLOR") !== "") {
    return true;
  }
  if (envValue("TERM") === "dumb") {
    return false;
  }
  return tty;
}

/**
 * Whether the help output should carry ANSI escapes.
 * @param {boolean | "auto"} [mode] true = always, false = never, "auto" (default) = TTY + env conventions
 * @returns {boolean}
 */
export function shouldColor(mode?: boolean | "auto"): boolean {
  if (mode === true) {
    return true;
  }
  if (mode === false) {
    return false;
  }
  return autoColor(detectTTY());
}

// Color decision for one program: an explicit `color` wins, otherwise the
// auto policy runs (TTY detection + NO_COLOR / FORCE_COLOR / TERM=dumb).
function resolveColor(help: HelpOptions | undefined): boolean {
  if (help === undefined) {
    return autoColor(detectTTY());
  }
  if (help.color === true) {
    return true;
  }
  if (help.color === false) {
    return false;
  }
  if (help.tty !== undefined) {
    return autoColor(help.tty);
  }
  return autoColor(detectTTY());
}

// ---------------------------------------------------------------- sectioned

// A label is a list of styled segments so the visible width (used for the
// column alignment) stays independent of the escape sequences.
interface Seg {
  text: string;
  style: string; // "" | "command" | "flag" | "metavar"
}

// One two-column row: the left label and the right description.
interface Row {
  segs: Seg[];
  desc: string;
}

function segsWidth(segs: Seg[]): number {
  let w = 0;
  for (let i = 0; i < segs.length; i++) {
    w = w + segs[i].text.length;
  }
  return w;
}

// Apply the theme to one segment. With color off the raw text is returned,
// so the output carries no escape sequence at all.
function segText(seg: Seg, theme: ResolvedTheme, colored: boolean): string {
  if (!colored || seg.style === "") {
    return seg.text;
  }
  let code = "";
  if (seg.style === "command") {
    code = theme.command;
  } else if (seg.style === "flag") {
    code = theme.flag;
  } else if (seg.style === "metavar") {
    code = theme.metavar;
  }
  if (code === "") {
    return seg.text;
  }
  return code + seg.text + ANSI_RESET;
}

// Greedy word wrap. Words are never broken; a word longer than the width
// simply overflows its line.
function wrapText(text: string, maxWidth: number): string[] {
  const out: string[] = [];
  if (maxWidth <= 0) {
    out.push(text);
    return out;
  }
  const words = text.split(" ");
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === "") {
      continue;
    }
    if (line === "") {
      line = w;
      continue;
    }
    if (line.length + 1 + w.length <= maxWidth) {
      line = line + " " + w;
      continue;
    }
    out.push(line);
    line = w;
  }
  out.push(line);
  return out;
}

// Trim trailing spaces from a rendered line (never emit trailing whitespace).
function trimEnd(s: string): string {
  let end = s.length;
  while (end > 0 && s.charAt(end - 1) === " ") {
    end = end - 1;
  }
  return s.substring(0, end);
}

// Render the two-column rows: left label column, right description column,
// with a two-space gap and hanging-indent continuation lines.
function renderRows(rows: Row[], theme: ResolvedTheme, colored: boolean, width: number): string[] {
  const lines: string[] = [];
  let w = 0;
  for (let i = 0; i < rows.length; i++) {
    const lw = segsWidth(rows[i].segs);
    if (lw > w) {
      w = lw;
    }
  }
  // The description column starts after the widest label plus the gap. When
  // that leaves too little room the description is stacked under the label
  // instead, so no line ever exceeds the width.
  let descCol = 2 + w + 2;
  let stacked = false;
  if (width > 0 && descCol > width - 10) {
    descCol = 2;
    stacked = true;
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let label = "";
    for (let s = 0; s < row.segs.length; s++) {
      label = label + segText(row.segs[s], theme, colored);
    }
    if (row.desc === "") {
      lines.push(trimEnd("  " + label));
      continue;
    }
    if (stacked) {
      lines.push(trimEnd("  " + label));
      const wrapped = wrapText(row.desc, width - 2);
      for (let k = 0; k < wrapped.length; k++) {
        lines.push(trimEnd("  " + wrapped[k]));
      }
      continue;
    }
    const wrapped = wrapText(row.desc, width - descCol);
    for (let k = 0; k < wrapped.length; k++) {
      if (k === 0) {
        lines.push(trimEnd("  " + label + pad("", w - segsWidth(row.segs)) + "  " + wrapped[k]));
      } else {
        lines.push(trimEnd(pad("", descCol) + wrapped[k]));
      }
    }
  }
  return lines;
}

// A raw (caller-supplied) section body: emitted verbatim, minus trailing
// spaces on each line.
function rawLines(body: string): string[] {
  const parts = body.split("\n");
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    out.push(trimEnd(parts[i]));
  }
  return out;
}

// The option rows of one node: the declared options, then --help (and
// --version on the root screen).
function optionRows(
  optionEntries: [string, OptionDef][],
  includeHelp: boolean,
  includeVersion: boolean,
): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < optionEntries.length; i++) {
    const name = optionEntries[i][0];
    const def = optionEntries[i][1];
    if (def.hidden) {
      continue;
    }
    const segs: Seg[] = [];
    if (def.short !== "") {
      segs.push({ text: "-" + def.short, style: "flag" });
      segs.push({ text: ", ", style: "" });
      segs.push({ text: "--" + name, style: "flag" });
    } else {
      segs.push({ text: "    ", style: "" });
      segs.push({ text: "--" + name, style: "flag" });
    }
    if (def.flag) {
      if (def.negatable) {
        segs.push({ text: ", ", style: "" });
        segs.push({ text: "--no-" + name, style: "flag" });
      }
    } else {
      const meta = def.metavar !== "" ? def.metavar : name;
      segs.push({ text: " ", style: "" });
      if (def.optionalValue) {
        segs.push({ text: "[<" + meta + ">]", style: "metavar" });
      } else if (def.variadic) {
        segs.push({ text: "<" + meta + "...>", style: "metavar" });
      } else {
        segs.push({ text: "<" + meta + ">", style: "metavar" });
      }
    }
    let desc = def.description;
    if (def.hasDefault) {
      desc = desc + " (default: " + String(def.defaultValue) + ")";
    }
    if (def.envName !== "") {
      desc = desc + " (env: " + def.envName + ")";
    }
    rows.push({ segs: segs, desc: desc });
  }
  if (includeHelp) {
    rows.push({
      segs: [
        { text: "-h", style: "flag" },
        { text: ", ", style: "" },
        { text: "--help", style: "flag" },
      ],
      desc: "show help",
    });
  }
  if (includeVersion) {
    rows.push({
      segs: [
        { text: "    ", style: "" },
        { text: "--version", style: "flag" },
      ],
      desc: "show version",
    });
  }
  return rows;
}

// The visible subcommands, labelled `name|alias`.
function commandRows(cmdEntries: [string, CommandDef][]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < cmdEntries.length; i++) {
    const cmd = cmdEntries[i][1];
    if (cmd.hidden) {
      continue;
    }
    const segs: Seg[] = [{ text: cmdEntries[i][0], style: "command" }];
    for (let a = 0; a < cmd.aliases.length; a++) {
      segs.push({ text: "|" + cmd.aliases[a], style: "command" });
    }
    rows.push({ segs: segs, desc: cmd.description });
  }
  return rows;
}

// The positional args of one node.
function argRows(node: CommandDef): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < node.args.length; i++) {
    rows.push({
      segs: [{ text: argLabel(node.args[i]), style: "metavar" }],
      desc: node.args[i].description,
    });
  }
  return rows;
}

// The usage line of one node.
function usageLine(pathLabel: string, node: CommandDef, isRoot: boolean): string {
  let usage = pathLabel;
  for (let i = 0; i < node.args.length; i++) {
    usage = usage + " " + argLabel(node.args[i]);
  }
  if (Object.entries(node.commands).length > 0) {
    usage = usage + " <command>";
  }
  if (Object.entries(node.options).length > 0 || isRoot) {
    usage = usage + " [options]";
  }
  return usage;
}

// The sectioned help screen: ALL-CAPS section headings, two-column rows
// with hanging-indent wrapping, and (when enabled) ANSI styling. Sections
// are emitted only when they carry content.
function printSectionedHelp(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  root: CommandDef,
): void {
  const isRoot = pathLabel === prog.name;
  const help = prog.help;
  const colored = resolveColor(help);
  const theme = resolveTheme(help === undefined ? undefined : help.theme);
  let width = DEFAULT_HELP_WIDTH;
  if (help !== undefined && help.width !== undefined && help.width > 0) {
    width = help.width;
  }
  let showGlobal = true;
  if (help !== undefined && help.showGlobalOptions !== undefined) {
    showGlobal = help.showGlobalOptions;
  }

  // Head line: `name version` on the root, the command path below it.
  let head = isRoot ? prog.name : pathLabel;
  if (isRoot && prog.version !== undefined) {
    head = head + " " + prog.version;
  }
  console.log(head);
  console.log("");

  // One entry per rendered section: the heading and its lines.
  const headings: string[] = [];
  const bodies: string[][] = [];

  // DESCRIPTION
  if (node.description !== "") {
    const wrapped = wrapText(node.description, width - 2);
    const lines: string[] = [];
    for (let i = 0; i < wrapped.length; i++) {
      lines.push("  " + wrapped[i]);
    }
    headings.push("DESCRIPTION");
    bodies.push(lines);
  }

  // USAGE
  const usage = usageLine(pathLabel, node, isRoot);
  const usageWrapped = wrapText(usage, width - 2);
  const usageLines: string[] = [];
  for (let i = 0; i < usageWrapped.length; i++) {
    usageLines.push("  " + usageWrapped[i]);
  }
  headings.push("USAGE");
  bodies.push(usageLines);

  // ARGUMENTS
  const argList = argRows(node);
  if (argList.length > 0) {
    headings.push("ARGUMENTS");
    bodies.push(renderRows(argList, theme, colored, width));
  }

  // COMMANDS
  const cmdList = commandRows(Object.entries(node.commands));
  if (cmdList.length > 0) {
    headings.push("COMMANDS");
    bodies.push(renderRows(cmdList, theme, colored, width));
  }

  // OPTIONS
  const optList = optionRows(Object.entries(node.options), true, isRoot);
  if (optList.length > 0) {
    headings.push("OPTIONS");
    bodies.push(renderRows(optList, theme, colored, width));
  }

  // GLOBAL OPTIONS — the root node's own options, shown on the root screen
  // (when it has subcommands) and on every subcommand screen. The parse
  // semantics are untouched: root options are not inherited by children.
  if (showGlobal) {
    const globalRows = optionRows(Object.entries(root.options), false, false);
    const rootHasCommands = Object.entries(root.commands).length > 0;
    if (globalRows.length > 0 && (!isRoot || rootHasCommands)) {
      headings.push("GLOBAL OPTIONS");
      bodies.push(renderRows(globalRows, theme, colored, width));
    }
  }

  // EXAMPLES / ENVIRONMENT VARIABLES / LEARN MORE — program-level bodies,
  // rendered verbatim on the root screen.
  if (isRoot) {
    if (prog.examples !== undefined && prog.examples !== "") {
      headings.push("EXAMPLES");
      bodies.push(rawLines(prog.examples));
    }
    if (prog.env !== undefined && prog.env !== "") {
      headings.push("ENVIRONMENT VARIABLES");
      bodies.push(rawLines(prog.env));
    }
    if (prog.learnMore !== undefined && prog.learnMore !== "") {
      headings.push("LEARN MORE");
      bodies.push(rawLines(prog.learnMore));
    }
  }

  // Emit: heading, rows, blank line between sections.
  for (let b = 0; b < headings.length; b++) {
    const heading = headings[b];
    console.log(colored ? theme.heading + heading + ANSI_RESET : heading);
    const lines = bodies[b];
    for (let i = 0; i < lines.length; i++) {
      console.log(lines[i]);
    }
    if (b < headings.length - 1) {
      console.log("");
    }
  }
}

// The legacy flat help screen — byte-compatible with the pre-v1 output.
function printLegacyHelp(prog: ProgramHead, pathLabel: string, node: CommandDef): void {
  const isRoot = pathLabel === prog.name;
  if (isRoot) {
    let head = prog.name;
    if (prog.version !== undefined) {
      head = head + " " + prog.version;
    }
    if (node.description !== "") {
      head = head + " — " + node.description;
    }
    console.log(head);
    console.log("");
  } else {
    console.log(pathLabel + " — " + node.description);
    console.log("");
  }
  const optionEntries = Object.entries(node.options);
  const cmdEntries = Object.entries(node.commands);
  let usage = "Usage: " + pathLabel;
  for (let i = 0; i < node.args.length; i++) {
    usage = usage + " " + argLabel(node.args[i]);
  }
  if (cmdEntries.length > 0) {
    usage = usage + " <command>";
  }
  if (optionEntries.length > 0 || isRoot) {
    usage = usage + " [options]";
  }
  console.log(usage);
  if (node.args.length > 0) {
    console.log("");
    console.log("Arguments:");
    const labels: string[] = [];
    const descs: string[] = [];
    for (let i = 0; i < node.args.length; i++) {
      labels.push(argLabel(node.args[i]));
      descs.push(node.args[i].description);
    }
    let w = 0;
    for (let i = 0; i < labels.length; i++) {
      if (labels[i].length > w) {
        w = labels[i].length;
      }
    }
    for (let i = 0; i < labels.length; i++) {
      console.log("  " + pad(labels[i], w) + "  " + descs[i]);
    }
  }
  // Commands section: visible (non-hidden) children, `name|alias` labels.
  let visCount = 0;
  for (let i = 0; i < cmdEntries.length; i++) {
    if (!cmdEntries[i][1].hidden) {
      visCount = visCount + 1;
    }
  }
  if (visCount > 0) {
    console.log("");
    console.log("Commands:");
    const labels: string[] = [];
    const descs: string[] = [];
    for (let i = 0; i < cmdEntries.length; i++) {
      const cmd = cmdEntries[i][1];
      if (cmd.hidden) {
        continue;
      }
      let label = cmdEntries[i][0];
      for (let a = 0; a < cmd.aliases.length; a++) {
        label = label + "|" + cmd.aliases[a];
      }
      labels.push(label);
      descs.push(cmd.description);
    }
    let w = 0;
    for (let i = 0; i < labels.length; i++) {
      if (labels[i].length > w) {
        w = labels[i].length;
      }
    }
    for (let i = 0; i < labels.length; i++) {
      console.log("  " + pad(labels[i], w) + "  " + descs[i]);
    }
  }
  console.log("");
  console.log("Options:");
  const labels: string[] = [];
  const descs: string[] = [];
  for (let i = 0; i < optionEntries.length; i++) {
    const name = optionEntries[i][0];
    const def = optionEntries[i][1];
    if (def.hidden) {
      continue;
    }
    let label = "";
    if (def.short !== "") {
      label = "-" + def.short + ", --" + name;
    } else {
      label = "    --" + name;
    }
    if (def.flag) {
      if (def.negatable) {
        label = label + ", --no-" + name;
      }
    } else {
      const meta = def.metavar !== "" ? def.metavar : name;
      if (def.optionalValue) {
        label = label + " [<" + meta + ">]";
      } else if (def.variadic) {
        label = label + " <" + meta + "...>";
      } else {
        label = label + " <" + meta + ">";
      }
    }
    let desc = def.description;
    if (def.hasDefault) {
      desc = desc + " (default: " + String(def.defaultValue) + ")";
    }
    if (def.envName !== "") {
      desc = desc + " (env: " + def.envName + ")";
    }
    labels.push(label);
    descs.push(desc);
  }
  labels.push("-h, --help");
  descs.push("show help");
  if (isRoot) {
    labels.push("    --version");
    descs.push("show version");
  }
  let w = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i].length > w) {
      w = labels[i].length;
    }
  }
  for (let i = 0; i < labels.length; i++) {
    console.log("  " + pad(labels[i], w) + "  " + descs[i]);
  }
}

// One help for every level: the root screen, a subcommand screen, or the
// `help <path…>` walk — the sectioned layout by default, the legacy flat
// layout when `help.sections` is false.
function printNodeHelp(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  root: CommandDef,
): void {
  const help = prog.help;
  let sections = true;
  if (help !== undefined && help.sections !== undefined) {
    sections = help.sections;
  }
  if (sections) {
    printSectionedHelp(prog, pathLabel, node, root);
    return;
  }
  printLegacyHelp(prog, pathLabel, node);
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }
  let prev: number[] = [];
  for (let j = 0; j <= n; j++) {
    prev.push(j);
  }
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      let min = del;
      if (ins < min) {
        min = ins;
      }
      if (sub < min) {
        min = sub;
      }
      cur.push(min);
    }
    prev = cur;
  }
  return prev[n];
}

// --- A3: did-you-mean suggestions ---
// General similarity matcher over a name pool (visible command names +
// aliases, as passed by the caller). A candidate qualifies when its edit
// distance to the input is <= 2, or either side is a prefix of the other.
// Returned sorted by distance, then alphabetically, capped at 3 — the
// gh/cobra "Did you mean this?" block shape. Comparison is case-sensitive:
// command names are argv identifiers, not prose.
interface SuggestCand {
  name: string;
  dist: number;
}

/**
 * Rank candidate names for an unknown command against `input`.
 * @param {string} input
 * @param {string[]} names
 * @returns {string[]}
 */
export function suggestCommands(input: string, names: string[]): string[] {
  const cand: SuggestCand[] = [];
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    const prefix = n.substring(0, input.length) === input || input.substring(0, n.length) === n;
    const d = editDistance(input, n);
    if (d <= 2 || prefix) {
      cand.push({ name: n, dist: d });
    }
  }
  sortCandidates(cand);
  const out: string[] = [];
  for (let i = 0; i < cand.length && out.length < 3; i++) {
    out.push(cand[i].name);
  }
  return out;
}

// Insertion sort: distance ascending, ties broken alphabetically. Small
// pools only, and `Array.prototype.sort` is outside the subset.
function sortCandidates(cand: SuggestCand[]): void {
  for (let i = 1; i < cand.length; i++) {
    const key = cand[i];
    let j = i - 1;
    while (
      j >= 0 &&
      (cand[j].dist > key.dist || (cand[j].dist === key.dist && cand[j].name > key.name))
    ) {
      cand[j + 1] = cand[j];
      j = j - 1;
    }
    cand[j + 1] = key;
  }
}

// Shared unknown-command error for the parse loop and the `help` walk:
// "error: unknown command 'tok'" plus, when something close exists, a
// "Did you mean this?" block over the node's VISIBLE subcommand names and
// aliases (hidden commands never surface here); with no close match, the
// node's usage line instead (the gh convention). Exit code stays 1.
function printUnknownCommand(
  prog: ProgramHead,
  pathLabel: string,
  node: CommandDef,
  tok: string,
): number {
  const cmdEntries = Object.entries(node.commands);
  const names: string[] = [];
  for (let i = 0; i < cmdEntries.length; i++) {
    if (cmdEntries[i][1].hidden) {
      continue;
    }
    names.push(cmdEntries[i][0]);
    const al = cmdEntries[i][1].aliases;
    for (let a = 0; a < al.length; a++) {
      names.push(al[a]);
    }
  }
  const cands = suggestCommands(tok, names);
  fail("unknown command '" + tok + "'");
  if (cands.length > 0) {
    console.error("");
    console.error("Did you mean this?");
    for (let i = 0; i < cands.length; i++) {
      console.error("  " + cands[i]);
    }
  } else {
    console.error("");
    console.error("Usage: " + usageLine(pathLabel, node, pathLabel === prog.name));
  }
  return 1;
}
