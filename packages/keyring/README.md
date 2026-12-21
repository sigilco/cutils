# @cutils/keyring

Read and write secrets in the OS store behind one small class, written in the scriptc compilable subset so it compiles into the same static binary as your app.

```ts
import { createKeyring } from "@cutils/keyring";

const kr = createKeyring("auto");
kr.set("my-app", "alice", "s3cret");
kr.get("my-app", "alice"); // "s3cret", or null when there is no entry
kr.delete("my-app", "alice"); // true when something was removed
```

## Backends

| Kind     | Host                                                                 | Notes                                                                                        |
| -------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `shell`  | macOS `security`, Linux `secret-tool`, Windows PowerShell + advapi32 | Windows is written but untested. Linux needs `libsecret-tools` and a running Secret Service. |
| `memory` | anywhere                                                             | Lives for the process only. For tests and hosts with no store.                               |

`createKeyring("auto")` returns the shell backend or throws `keyring:unavailable`. It never falls back to memory.

Planned, not shipped: an N-API backend (`@napi-rs/keyring` or another implementation) under a separate entry point, a prebuilt sidecar helper, and a browser backend. See `.agents/plans/2026-12-21-cutils-keyring.md`.

## Behavior to know

- Names are 1 to 128 printable ASCII characters with no quotes, backticks or backslashes. Anything else throws `keyring:invalid-service` or `keyring:invalid-account` before a process is spawned.
- On macOS and Linux the stored value is `b64:` plus base64 of the UTF-8 secret. Other tools see the encoded form. Reads accept entries without the prefix.
- The secret never appears on a command line. macOS writes through `security -i` on stdin, Linux through `secret-tool store` on stdin, Windows through stdin to PowerShell.
- Errors are plain `Error`s whose message starts with `keyring:<code>`.
