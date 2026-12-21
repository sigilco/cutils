// @cutils/keyring: one secret-store port, interchangeable backends.

import { KeyringBackend } from "./backend.ts";
import { MemoryBackend } from "./memory.ts";
import { ShellBackend } from "./shell.ts";

export { KeyringBackend, MemoryBackend, ShellBackend };

// Closed set of backend kinds. "auto" is the OS store or an error: it never
// falls back to memory, because silently losing a secret is worse than failing.
export type KeyringKind = "auto" | "shell" | "memory";

export function createKeyring(kind: KeyringKind): KeyringBackend {
  if (kind === "memory") {
    return new MemoryBackend();
  }
  const shell = new ShellBackend();
  if (!shell.available()) {
    throw new Error("keyring:unavailable: no OS secret store tool found on " + shell.os);
  }
  return shell;
}
