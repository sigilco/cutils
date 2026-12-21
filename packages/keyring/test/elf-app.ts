// ELF smoke for @cutils/keyring: round-trips a secret through the real OS store
// from a compiled binary, then checks the secret never appears on argv (by
// construction) and that bad names throw. Prints OK.

import { createKeyring } from "../src/index.ts";

function assert(cond: boolean, what: string): void {
  if (!cond) {
    throw new Error("elf-keyring FAIL: " + what);
  }
}

const kr = createKeyring("auto");
const service = "cutils-keyring-elf-smoke";
const account = "smoke";
// Quotes, a newline and non-ASCII must survive the round trip.
const secret = 'tok"en\nwith \\ quotes and ñ ✓';

kr.delete(service, account);
assert(kr.get(service, account) === null, "missing entry reads null");
kr.set(service, account, secret);
assert(kr.get(service, account) === secret, "round trip");
kr.set(service, account, "second");
assert(kr.get(service, account) === "second", "overwrite");
assert(kr.delete(service, account), "delete reports true");
assert(!kr.delete(service, account), "second delete reports false");
assert(kr.get(service, account) === null, "deleted entry reads null");

let threw = false;
try {
  kr.get('bad"name', account);
} catch (e) {
  threw = true;
}
assert(threw, "invalid name throws");

console.log("OK");
