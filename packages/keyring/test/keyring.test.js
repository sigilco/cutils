import { test } from "node:test";
import assert from "node:assert/strict";
import { createKeyring, MemoryBackend, ShellBackend, KeyringBackend } from "../dist/esm/index.js";

test("memory backend round-trips, overwrites and deletes", () => {
  const kr = createKeyring("memory");
  assert.equal(kr.get("s", "a"), null);
  kr.set("s", "a", "one");
  kr.set("s", "a", "two");
  assert.equal(kr.get("s", "a"), "two");
  assert.equal(kr.delete("s", "a"), true);
  assert.equal(kr.delete("s", "a"), false);
});

test("names are a closed set", () => {
  const kr = new MemoryBackend();
  for (const bad of ["", 'a"b', "a'b", "a\\b", "a\nb", "a`b", "é", "x".repeat(129)]) {
    assert.throws(() => kr.get(bad, "a"), /keyring:invalid-service/);
    assert.throws(() => kr.set("s", bad, "v"), /keyring:invalid-account/);
  }
});

test("the base class refuses to pretend", () => {
  const b = new KeyringBackend("x");
  assert.equal(b.available(), false);
  assert.throws(() => b.get("s", "a"), /not-implemented/);
});

const shell = new ShellBackend();
test("shell backend round-trips through the OS store", { skip: !shell.available() }, () => {
  const svc = "cutils-keyring-unit-" + process.pid;
  const secret = 'tok"en\nwith \\ quotes and ñ ✓';
  try {
    assert.equal(shell.get(svc, "u"), null);
    shell.set(svc, "u", secret);
    assert.equal(shell.get(svc, "u"), secret);
    assert.equal(shell.delete(svc, "u"), true);
    assert.equal(shell.delete(svc, "u"), false);
  } finally {
    shell.delete(svc, "u");
  }
});
