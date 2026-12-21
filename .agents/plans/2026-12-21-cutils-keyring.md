# @cutils/keyring: one secret-store port, many backends, 2026-12-21

## What this is

A tiny port for reading and writing secrets in the OS store, with interchangeable backends behind one class. The consumer calls `createKeyring()` and gets the best backend for the host.

Surface: `get(service, account)`, `set(service, account, secret)`, `delete(service, account)`, `available()`. All sync, all string in, string or null out.

## Why

Every cross-platform keychain library on npm we probed fails under scriptc: `@napi-rs/keyring` and keytar need a native addon (SC8005, needs libnode), cross-keychain overrides an async method (SC1090). Details in the mcp-suite design doc. A package in the subset that shells out to the OS tool compiles into the same static binary and needs nothing else.

## Backends

| Backend  | Where                          | State in this PR                                  |
| -------- | ------------------------------ | ------------------------------------------------- |
| `shell`  | macOS `security`, Linux `secret-tool`, Windows PowerShell + advapi32 | shipped. Windows is untested (no host). |
| `memory` | any, including browsers        | shipped. Process-lifetime only, for tests and soft targets. |
| `napi`   | `@napi-rs/keyring` or any N-API impl | follow-up, separate `@cutils/keyring/napi` entry, outside the compiled graph |
| `sidecar`| prebuilt static helper binary (pty-ts pattern) | follow-up, needs the Zig helper and per-target manifests |
| `soft` browser | WebCrypto non-extractable key + OPFS | follow-up |

`createKeyring("auto")` picks `shell` when the host tool exists and throws otherwise. It never falls back to `memory` silently, because losing a secret quietly is worse than failing.

## Rules this package keeps

- Subset: `| null` unions only, no `undefined`, no spread, no `?.`/`??`, concrete class fields.
- Backends are subclasses of one non-generic base class. No union of classes.
- Secrets never go on a process command line. macOS uses `security -i` with the command on stdin, Linux `secret-tool store` reads the secret from stdin, Windows reads it from stdin.
- Stored value is `b64:` plus base64 of the UTF-8 secret on macOS and Linux, so quoting and newlines cannot corrupt it. Reads accept entries without the prefix, so existing items (for example created by hand) still work.
- Service and account names are a closed set: 1 to 128 printable ASCII characters without quotes or backslashes. Anything else throws before a process is spawned.

## Gates

- `scriptc coverage packages/keyring/gate.ts` at 100%.
- `test/elf.test.sh` builds an app that round-trips a secret through the real OS store and prints OK. CI on macOS and Linux runs it. The Linux runner needs `libsecret-tools` and an unlocked keyring, so the Linux job is a follow-up if it proves flaky.
