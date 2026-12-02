// Remainder (trailing passthrough capture) tests for @cutils/cli.
// Semantics mirror clipanion `Option.Proxy()` / kong `passthrough:"partial"`:
// option parsing stops at the first non-option token; the tail is captured
// verbatim.
import { test } from "node:test";
import assert from "node:assert/strict";
import { command, run, runAsync } from "../dist/esm/index.js";
import { capture } from "./helpers.js";

// A command with a remainder arg, an optional `cwd` option and an optional
// leading positional.
function prog(handler, remSpec) {
  return {
    name: "demo",
    version: "1.0.0",
    commands: {
      enqueue: command("enqueue a job", {
        args: [remSpec === undefined ? { name: "cmd", remainder: true } : remSpec],
        options: {
          cwd: { description: "working directory" },
          force: { flag: true, description: "force it" },
        },
        handler,
      }),
    },
  };
}

test("remainder captures the tail verbatim (options in the tail are not parsed)", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "ls", "-la"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["ls", "-la"]]);
  assert.equal(seen.opts.cwd, "");
});

test("remainder: declared options before the tail still parse", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "--cwd", "/tmp", "ls", "-la"]));
  assert.equal(r.code, 0);
  assert.equal(seen.opts.cwd, "/tmp");
  assert.deepEqual(seen.args, [["ls", "-la"]]);
});

test("remainder: --cwd=/tmp form parses too", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "--cwd=/tmp", "ls", "-la"]));
  assert.equal(r.code, 0);
  assert.equal(seen.opts.cwd, "/tmp");
  assert.deepEqual(seen.args, [["ls", "-la"]]);
});

test("remainder: -- ends option parsing, the dash is consumed", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "--", "ls", "-la"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["ls", "-la"]]);
});

test("remainder with keepDash: the -- token is the first captured element", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  }, { name: "cmd", remainder: true, keepDash: true });
  const r = capture(() => run(p, ["enqueue", "--", "ls"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["--", "ls"]]);
});

test("remainder with keepDash: the dash is still consumed without a -- token", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  }, { name: "cmd", remainder: true, keepDash: true });
  const r = capture(() => run(p, ["enqueue", "ls"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["ls"]]);
});

test("remainder: --help before the tail prints help and exits 0", () => {
  const p = prog(() => {});
  const r = capture(() => run(p, ["enqueue", "--help"]));
  assert.equal(r.code, 0);
  assert.match(r.out.join("\n"), /demo enqueue/);
});

test("remainder: --help after the tail is captured verbatim (help does not win)", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "ls", "--help"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["ls", "--help"]]);
  assert.equal(r.out.length, 0);
});

test("remainder: -h after the tail is captured verbatim", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "ls", "-h"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["ls", "-h"]]);
});

test("remainder: an empty tail is an empty array when optional", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  }, { name: "cmd", remainder: true, optional: true });
  const r = capture(() => run(p, ["enqueue"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [[]]);
});

test("remainder: a required remainder with an empty tail is a missing-argument error", () => {
  const p = prog(() => {});
  const r = capture(() => run(p, ["enqueue"]));
  assert.equal(r.code, 1);
  assert.match(r.err.join("\n"), /missing required argument 'cmd'/);
});

test("remainder: unknown options before the tail still error", () => {
  const p = prog(() => {});
  const r = capture(() => run(p, ["enqueue", "--bogus", "ls"]));
  assert.equal(r.code, 1);
  assert.match(r.err.join("\n"), /unknown option '--bogus'/);
});

test("remainder: unknown options AFTER the tail are captured, not an error", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "ls", "-l"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["ls", "-l"]]);
});

test("a command WITHOUT a remainder arg still errors on an unknown option", () => {
  let seen;
  const p = {
    name: "demo",
    commands: {
      enqueue: command("enqueue a job", {
        args: ["name"],
        handler: (opts, args) => {
          seen = args;
        },
      }),
    },
  };
  const r = capture(() => run(p, ["enqueue", "ls", "-la"]));
  assert.equal(r.code, 1);
  assert.match(r.err.join("\n"), /unknown option '-l'/);
});

test("a required positional before the remainder consumes its token first", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  }, { name: "cmd", remainder: true });
  const p2 = {
    name: "demo",
    commands: {
      enqueue: command("enqueue a job", {
        args: ["name", { name: "cmd", remainder: true }],
        handler: (opts, args) => {
          seen = args;
        },
      }),
    },
  };
  const r = capture(() => run(p2, ["enqueue", "job", "ls", "-la"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen, ["job", ["ls", "-la"]]);
});

test("remainder arg must be last — command() throws", () => {
  assert.throws(
    () =>
      command("c", {
        args: [{ name: "cmd", remainder: true }, "tail"],
        handler: () => {},
      }),
    /remainder arg <cmd> must be last/,
  );
});

test("two remainder args — command() throws", () => {
  assert.throws(
    () =>
      command("c", {
        args: [
          { name: "a", remainder: true },
          { name: "b", remainder: true },
        ],
        handler: () => {},
      }),
    /only one remainder arg per command/,
  );
});

test("a remainder arg cannot also be variadic — command() throws", () => {
  assert.throws(
    () =>
      command("c", {
        args: [{ name: "cmd", remainder: true, variadic: true }],
        handler: () => {},
      }),
    /cannot also be variadic/,
  );
});

test("keepDash without remainder — command() throws", () => {
  assert.throws(
    () =>
      command("c", {
        args: [{ name: "x", keepDash: true }],
        handler: () => {},
      }),
    /keepDash applies to remainder args only/,
  );
});

test("remainder works under runAsync too", async () => {
  let seen;
  const p = prog((opts, args) => {
    seen = args;
  });
  const out = [];
  const err = [];
  const ol = console.log;
  const oe = console.error;
  console.log = (m) => out.push(String(m));
  console.error = (m) => err.push(String(m));
  let code;
  try {
    code = await runAsync(p, ["enqueue", "ls", "-la"]);
  } finally {
    console.log = ol;
    console.error = oe;
  }
  assert.equal(code, 0);
  assert.deepEqual(seen, [["ls", "-la"]]);
});

test("help shows the remainder arg label with a ... suffix", () => {
  const p = prog(() => {});
  const r = capture(() => run(p, ["enqueue", "--help"]));
  const text = r.out.join("\n");
  assert.match(text, /<cmd\.\.\.>/);
});

test("remainder: -- alone captures an empty tail", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  }, { name: "cmd", remainder: true, optional: true });
  const r = capture(() => run(p, ["enqueue", "--"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [[]]);
});

test("remainder: -- before the tail still hides tail options from the parser", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  }, { name: "cmd", remainder: true, optional: true });
  const r = capture(() => run(p, ["enqueue", "--", "--force", "-x"]));
  assert.equal(r.code, 0);
  assert.deepEqual(seen.args, [["--force", "-x"]]);
});

test("remainder: a lone - or a value-looking token after an option is a value, not a tail", () => {
  let seen;
  const p = prog((opts, args) => {
    seen = { opts, args };
  });
  const r = capture(() => run(p, ["enqueue", "--cwd", "-weird", "ls"]));
  assert.equal(r.code, 0);
  assert.equal(seen.opts.cwd, "-weird");
  assert.deepEqual(seen.args, [["ls"]]);
});
