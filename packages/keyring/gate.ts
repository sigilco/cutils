// scriptc coverage gate: exercises the full @cutils/keyring public surface.
// scripts/scriptc-gate.sh requires `compile statically (100%)` here.

import { KeyringBackend, MemoryBackend, ShellBackend, createKeyring } from "./src/index.ts";
import type { KeyringKind } from "./src/index.ts";

const kind: KeyringKind = "memory";
const mem: KeyringBackend = createKeyring(kind);
mem.set("svc", "acct", "s3cret");
const got: string | null = mem.get("svc", "acct");
const removed: boolean = mem.delete("svc", "acct");
const ok: boolean = mem.available();

const direct = new MemoryBackend();
const shell = new ShellBackend();
const shellOk: boolean = shell.available();

let code = "";
try {
  direct.get('bad name"', "acct");
} catch (e) {
  code = String(e);
}

if (got === null || !removed || !ok || code === "" || shell.name !== "shell" || shellOk === null) {
  throw new Error("gate: unreachable");
}
