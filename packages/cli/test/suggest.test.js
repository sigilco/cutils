// "Did you mean this?" suggestions on the unknown-command path.
//
// The unknown-command error is: "error: unknown command 'tok'", then a
// "Did you mean this?" block over the node's VISIBLE subcommand names and
// aliases when something close exists, or the node's usage line when
// nothing is close. The exit code stays 1 (coordinate depends on it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { command, run, suggestCommands } from "../dist/esm/index.js";
import { capture } from "./helpers.js";

// A group whose only visible command is `list` — the near-miss case with
// an unambiguous single candidate.
function simple() {
  return {
    name: "demo",
    version: "1.0.0",
    commands: {
      list: command("list items", {
        handler: () => {},
      }),
    },
  };
}

// A group with aliases and a hidden command.
function rich() {
  return {
    name: "demo",
    version: "1.0.0",
    commands: {
      list: command("list items", {
        handler: () => {},
      }),
      install: command("install a thing", {
        alias: "i",
        handler: () => {},
      }),
      secret: command("hidden command", {
        hidden: true,
        handler: () => {},
      }),
    },
  };
}

test("near-miss command produces a Did you mean this? block", () => {
  const r = capture(() => run(simple(), ["lis"]));
  assert.equal(r.code, 1);
  assert.match(r.err.join("\n"), /^error: unknown command 'lis'$/m);
  assert.match(r.err.join("\n"), /^Did you mean this\?$/m);
  assert.match(r.err.join("\n"), /^ {2}list$/m);
});

test("the suggestion block is the whole error tail, one candidate per line", () => {
  const r = capture(() => run(simple(), ["lis"]));
  assert.equal(r.err.length, 4);
  assert.equal(r.err[0], "error: unknown command 'lis'");
  assert.equal(r.err[1], "");
  assert.equal(r.err[2], "Did you mean this?");
  assert.equal(r.err[3], "  list");
});

test("unrelated command prints the plain error plus a usage line", () => {
  const r = capture(() => run(simple(), ["xyzzy"]));
  assert.equal(r.code, 1);
  assert.equal(r.err[0], "error: unknown command 'xyzzy'");
  assert.doesNotMatch(r.err.join("\n"), /Did you mean/);
  const usage = r.err.filter((l) => l.startsWith("Usage: "));
  assert.equal(usage.length, 1, "exactly one usage line");
  assert.match(usage[0], /^Usage: demo <command>/);
});

test("the usage line names the node the unknown command was typed at", () => {
  const group = command("deploy things", {
    commands: {
      web: command("deploy web", {
        handler: () => {},
      }),
    },
  });
  const r = capture(() => run({ name: "demo", commands: { deploy: group } }, ["deploy", "xyzzy"]));
  assert.equal(r.code, 1);
  assert.match(r.err.join("\n"), /^Usage: demo deploy <command>/m);
});

test("aliases are suggested", () => {
  const r = capture(() => run(rich(), ["instal"]));
  assert.equal(r.code, 1);
  assert.match(r.err.join("\n"), /^ {2}install$/m);

  const a = capture(() => run(rich(), ["ins"]));
  assert.equal(a.code, 1);
  assert.match(a.err.join("\n"), /^ {2}install$/m);
  assert.match(a.err.join("\n"), /^ {2}i$/m);
});

test("hidden commands are never suggested", () => {
  const r = capture(() => run(rich(), ["secre"]));
  assert.equal(r.code, 1);
  assert.doesNotMatch(r.err.join("\n"), /secret/);
  assert.doesNotMatch(r.err.join("\n"), /Did you mean/);
});

test("unknown command keeps exit code 1", () => {
  for (const argv of [["lis"], ["xyzzy"], ["secre"], ["instal"]]) {
    const r = capture(() => run(rich(), argv));
    assert.equal(r.code, 1, JSON.stringify(argv));
  }
});

test("suggestCommands ranks candidates by distance then alphabetically", () => {
  assert.deepEqual(suggestCommands("gret", ["greet", "add", "xyz"]), ["greet"]);
  // list is at distance 1; lint and lost are at distance 2 and tie-break
  // alphabetically.
  assert.deepEqual(suggestCommands("lis", ["list", "lint", "lost"]), ["list", "lint", "lost"]);
  assert.deepEqual(suggestCommands("xyzzy", ["greet", "add"]), []);
});

test("suggestCommands accepts prefix matches in both directions", () => {
  // "abc" is a prefix of "abcdef" but the edit distance is 3.
  assert.deepEqual(suggestCommands("abc", ["abcdef"]), ["abcdef"]);
  // "abcdef" starts with "abc" — the candidate is a prefix of the input.
  assert.deepEqual(suggestCommands("abcdef", ["abc"]), ["abc"]);
});

test("suggestCommands caps the list at three entries", () => {
  const names = ["lint", "lost", "lasso", "last"];
  const out = suggestCommands("lis", names);
  assert.ok(out.length <= 3, `expected <= 3, got ${out.length}`);
});

test("suggestCommands returns an empty list for an empty pool", () => {
  assert.deepEqual(suggestCommands("lis", []), []);
});
