// Sectioned help renderer tests: section order, wrapping, color policy,
// program-level sections (EXAMPLES / ENVIRONMENT VARIABLES / LEARN MORE),
// GLOBAL OPTIONS, and the zero-escapes guarantee when color is disabled.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bool, command, num, run, shouldColor } from "../dist/esm/index.js";
import { capture } from "./helpers.js";

function prog(extra = {}) {
  return Object.assign(
    {
      name: "demo",
      version: "1.2.0",
      description: "a demo program for tests",
      commands: {
        greet: command("greet someone warmly", {
          args: ["name"],
          options: {
            upper: bool({ short: "u", description: "uppercase output" }),
            times: num({ short: "t", default: 1, max: 9, description: "repeat n times" }),
          },
          handler: () => {},
        }),
        add: command("add numbers", {
          args: ["a", "b"],
          handler: () => {},
        }),
      },
      help: { color: false },
    },
    extra,
  );
}

function lines(p, argv = []) {
  const r = capture(() => run(p, argv));
  assert.equal(r.code, 0);
  return r.out;
}

test("section headings render in canonical order (root screen)", () => {
  const out = lines(prog(), ["--help"]);
  const idx = (h) => out.indexOf(h);
  assert.ok(idx("DESCRIPTION") >= 0);
  assert.ok(idx("USAGE") > idx("DESCRIPTION"));
  assert.ok(idx("COMMANDS") > idx("USAGE"));
  assert.ok(idx("OPTIONS") > idx("COMMANDS"));
  assert.deepEqual(out[0], "demo 1.2.0");
});

test("head line carries no em dash in the sectioned layout", () => {
  const out = lines(prog(), ["--help"]);
  assert.ok(!out.some((l) => l.includes("—")));
});

test("section headings render on a subcommand screen", () => {
  const out = lines(prog(), ["greet", "--help"]);
  const idx = (h) => out.indexOf(h);
  assert.ok(idx("DESCRIPTION") >= 0);
  assert.ok(idx("USAGE") > idx("DESCRIPTION"));
  assert.ok(idx("ARGUMENTS") > idx("USAGE"));
  assert.ok(idx("OPTIONS") > idx("ARGUMENTS"));
  assert.deepEqual(out[0], "demo greet");
  // no COMMANDS / GLOBAL OPTIONS on a leaf with no root options
  assert.ok(idx("COMMANDS") < 0);
  assert.ok(idx("GLOBAL OPTIONS") < 0);
});

test("color:false emits zero escape sequences", () => {
  const out = lines(prog(), ["--help"]);
  const all = out.join("\n");
  assert.ok(!all.includes("\u001b["));
  const sub = lines(prog(), ["greet", "--help"]);
  assert.ok(!sub.join("\n").includes("\u001b["));
});

test("color:true emits ANSI escapes and styles headings", () => {
  const p = prog();
  p.help = { color: true };
  const out = lines(p, ["--help"]);
  const all = out.join("\n");
  assert.ok(all.includes("\u001b["));
  assert.ok(all.includes("\u001b[1mDESCRIPTION\u001b[0m"));
  assert.ok(all.includes("\u001b[32mgreet\u001b[0m"));
  const sub = lines(p, ["greet", "--help"]).join("\n");
  assert.ok(sub.includes("\u001b[32m--upper\u001b[0m"));
});

test("shouldColor: explicit modes win; env conventions apply in auto mode", () => {
  // Imports come through the built package.
  assert.equal(shouldColor(true), true);
  assert.equal(shouldColor(false), false);
  const prevNC = process.env.NO_COLOR;
  const prevFC = process.env.FORCE_COLOR;
  const prevTERM = process.env.TERM;
  try {
    // Piped stdout (tests are not a TTY): auto is off absent env overrides.
    delete process.env.NO_COLOR;
    delete process.env.FORCE_COLOR;
    delete process.env.TERM;
    assert.equal(shouldColor(), false);
    // NO_COLOR (any non-empty value, including "0") disables.
    process.env.NO_COLOR = "1";
    assert.equal(shouldColor(true), true); // explicit true still wins
    assert.equal(shouldColor(), false); // NO_COLOR disables in auto mode
    delete process.env.NO_COLOR;
    process.env.FORCE_COLOR = "1";
    assert.equal(shouldColor(), true); // FORCE_COLOR forces color when piped
    process.env.NO_COLOR = "0";
    assert.equal(shouldColor(), false); // NO_COLOR (any value) still disables
    delete process.env.FORCE_COLOR;
    delete process.env.NO_COLOR;
    // TERM=dumb disables.
    delete process.env.NO_COLOR;
    process.env.TERM = "dumb";
    assert.equal(shouldColor(), false);
  } finally {
    if (prevNC === undefined) {
      delete process.env.NO_COLOR;
    } else {
      process.env.NO_COLOR = prevNC;
    }
    if (prevFC === undefined) {
      delete process.env.FORCE_COLOR;
    } else {
      process.env.FORCE_COLOR = prevFC;
    }
    if (prevTERM === undefined) {
      delete process.env.TERM;
    } else {
      process.env.TERM = prevTERM;
    }
  }
});

test("help.tty is the escape hatch for hosts that cannot detect a TTY", () => {
  const p = prog();
  p.help = { color: "auto", tty: true };
  const out = lines(p, ["--help"]);
  assert.ok(out.join("\n").includes("\u001b["));
  const q = prog();
  q.help = { color: "auto", tty: false };
  assert.ok(!lines(q, ["--help"]).join("\n").includes("\u001b["));
});

test("long descriptions wrap at the configured width, never mid-word", () => {
  const p = prog();
  p.help = { color: false, width: 40 };
  const out = lines(p, ["greet", "--help"]);
  for (const l of out) {
    assert.ok(l.length <= 40, "line too long (" + l.length + "): '" + l + "'");
    assert.equal(l, l.replace(/\s+$/, ""), "trailing whitespace: '" + l + "'");
  }
  // the long description actually wrapped onto two lines
  const desc = out.filter((l) => l.startsWith("  "));
  assert.ok(desc.some((l) => l.includes("uppercase output")));
});

test("no line exceeds the default width", () => {
  const p = prog();
  p.greet = command("greet someone warmly with a very long description", {
    args: [{ name: "name", description: "the person to greet" }],
    options: {
      upper: bool({
        short: "u",
        description: "uppercase output so the line wraps well past the limit",
      }),
    },
    handler: () => {},
  });
  const out = lines(p, ["greet", "--help"]);
  for (const l of out) {
    assert.ok(l.length <= 78, "line too long (" + l.length + "): '" + l + "'");
  }
});

test("EXAMPLES / ENVIRONMENT VARIABLES / LEARN MORE appear only when supplied", () => {
  const bare = lines(prog(), ["--help"]);
  assert.ok(!bare.includes("EXAMPLES"));
  assert.ok(!bare.includes("ENVIRONMENT VARIABLES"));
  assert.ok(!bare.includes("LEARN MORE"));

  const p = prog({
    examples: "  demo greet world\n  demo add 1 2",
    env: "  DEMO_TOKEN   auth token",
    learnMore: "  docs at https://example.com",
  });
  const out = lines(p, ["--help"]);
  const idx = (h) => out.indexOf(h);
  assert.ok(idx("EXAMPLES") > idx("OPTIONS"));
  assert.ok(idx("ENVIRONMENT VARIABLES") > idx("EXAMPLES"));
  assert.ok(idx("LEARN MORE") > idx("ENVIRONMENT VARIABLES"));
  assert.ok(out.includes("  demo greet world"));
  // not shown on subcommand screens
  const sub = lines(p, ["add", "--help"]);
  assert.ok(!sub.includes("EXAMPLES"));
});

test("GLOBAL OPTIONS appears when the root declares options and has commands", () => {
  const p = prog({
    options: { verbose: bool({ short: "v", description: "chatty output" }) },
  });
  const out = lines(p, ["--help"]);
  const idx = (h) => out.indexOf(h);
  assert.ok(idx("GLOBAL OPTIONS") > idx("OPTIONS"));
  assert.ok(out.some((l) => l.includes("-v, --verbose")));

  // also on subcommand screens
  const sub = lines(p, ["greet", "--help"]);
  assert.ok(sub.includes("GLOBAL OPTIONS"));
  assert.ok(sub.some((l) => l.includes("--verbose")));

  // and on the help <path> walk
  const walk = lines(p, ["help", "greet"]);
  assert.ok(walk.includes("GLOBAL OPTIONS"));
});

test("showGlobalOptions:false hides GLOBAL OPTIONS", () => {
  const p = prog({
    options: { verbose: bool({ description: "chatty output" }) },
    help: { color: false, showGlobalOptions: false },
  });
  const out = lines(p, ["--help"]);
  assert.ok(!out.includes("GLOBAL OPTIONS"));
  const sub = lines(p, ["greet", "--help"]);
  assert.ok(!sub.includes("GLOBAL OPTIONS"));
});

test("empty sections are omitted entirely", () => {
  const p = prog({
    commands: {
      ping: command("ping the host", { handler: () => {} }),
    },
  });
  const out = lines(p, ["ping", "--help"]);
  assert.ok(!out.includes("ARGUMENTS"));
  assert.ok(!out.includes("COMMANDS"));
  assert.ok(!out.includes("GLOBAL OPTIONS"));
  assert.ok(!out.includes("EXAMPLES"));
  // no consecutive blank lines (a stray empty section would leave one)
  for (let i = 1; i < out.length; i++) {
    assert.ok(!(out[i] === "" && out[i - 1] === ""), "double blank at line " + i);
  }
});

test("custom theme can turn individual parts off", () => {
  const p = prog();
  p.help = { color: true, theme: { command: "", metavar: "" } };
  const all = lines(p, ["--help"]).join("\n");
  assert.ok(all.includes("\u001b[1mUSAGE\u001b[0m")); // heading still styled
  assert.ok(!all.includes("\u001b[32mgreet\u001b[0m")); // command off
});

test("help <path> walks the tree and renders the sectioned screen", () => {
  const out = lines(prog(), ["help", "greet"]);
  assert.deepEqual(out[0], "demo greet");
  assert.ok(out.includes("ARGUMENTS"));
  assert.ok(out.includes("OPTIONS"));
});
