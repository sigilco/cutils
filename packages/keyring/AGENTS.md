# keyring AGENTS.md

`@cutils/keyring` is an OS secret store port in the scriptc compilable subset. Same subset rules as the root AGENTS.md, plus:

- Backends subclass the non-generic `KeyringBackend`. Never return a union of backend classes.
- Anything that reaches a child process goes through `checkName`. Do not widen the accepted character set without checking `security -i` and PowerShell quoting.
- Secrets never go in argv. If a platform tool cannot read the secret from stdin, say so in the README instead of passing it as an argument.
- A native addon import (for example `@napi-rs/keyring`) cannot be in the compiled graph (SC8005). It belongs behind a separate `@cutils/keyring/napi` entry that `src/index.ts` and `gate.ts` never import.
- `scriptc coverage packages/keyring/gate.ts` stays at 100%, and `test/elf.test.sh` must pass on a host that has a real store. It writes and removes a `cutils-keyring-elf-smoke` entry.
