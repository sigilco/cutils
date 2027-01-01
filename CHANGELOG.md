# Changelog

## Unreleased

<!-- release:start -->
## 0.11.0

### Features

- **@cutils/model:** New package: exhaustive state-space model checking with invariant checking and shortest counterexample paths.
- **@cutils/proptest:** New package: property-based testing with seeded generation, deterministic shrinking, and minimal counterexample reporting.
<!-- release:end -->

## 0.10.0

### Features

- **@cutils/keyring:** New package: OS secret store port with shell (macOS, Linux, Windows) and memory backends.

## 0.9.0

### Features

- **@cutils/cli:** `remainder: true` on a positional captures the tail of argv verbatim, the passthrough mode wrapper CLIs need (`enqueue ls -la` captures `["ls","-la"]` instead of failing on `-l`); `keepDash: true` keeps the `--` token. The generated help screen is now sectioned (DESCRIPTION / USAGE / COMMANDS / OPTIONS / GLOBAL OPTIONS / EXAMPLES / ENVIRONMENT / LEARN MORE) with two-column aligned rows, hanging-indent wrapping at a configurable width, and ANSI styling when stdout is a terminal (`NO_COLOR`/`FORCE_COLOR`/`TERM=dumb` are honored; `shouldColor()` is exported). Unknown commands print a `Did you mean this?` block with up to three candidates, or the usage line; `suggestCommands()` is exported. The legacy flat help layout stays reachable via `help: { sections: false }`.

## 0.8.1

### Fixes

- **@cutils/sqlite:** `@cutils/sqlite/node-binding` works out of the box under Node. The tarball ships prebuilt shared libraries for linux-x64/arm64, darwin-arm64/x64 and win32-x64/arm64 under `prebuilt/<platform>-<arch>/`; other platforms compile from the vendored sources on first import (needs a C compiler), and a missing library now fails with an error naming the platform. Set `CUTILS_SQLITE_LIB` to use your own build. Consumers no longer need a build script inside `node_modules`.
- **@cutils/sqlite:** `build:shared` is platform-aware via `scripts/build-shared.sh` (`-dynamiclib` on Mach-O, `-Wl,-Bsymbolic -shared` on ELF), takes an output path and honors `$CC`.

## 0.8.0

### Features

- **@cutils/sqlite:** Build SQLite with FTS5 and ship `scripts/build-shim.mjs` to build the shim archive plus a matching ffi manifest for any target (macOS, Windows, cross-compiles via `zig cc`); the tarball archive is Linux-only.

## 0.7.0

### Features

- **@cutils/cache:** elf consumer entry: ./elf export for npm-static builds
- **@cutils/cli:** v1 spec surface: optional/variadic/schema'd positionals (ArgSpec + ArgsFromSpec tuple typing), optionalValue/variadic/negatable/env/camelCase/hidden options, nested subcommand trees + program-level node + aliases + help walk, runAsync for async handlers and validators — plus bench/apps cells (~840k ops/s vs commander's ~460k)
- **@cutils/cli:** elf consumer entry: ./elf export + JSDoc contract fixes SC9001 nullT
- **@cutils/mongo:** elf consumer entry: ./elf export + createConnection options form + JSDoc contract for npm-static builds
- **@cutils/sqlite:** add db.pragma() and stmt.iterate()/each for better-sqlite3 DX parity

## 0.6.0

### Features

- **@cutils/cli:** Initial release: Standard-Schema-first declarative CLI builder (`command`/`run` + `str`/`num`/`int`/`bool` builtins) — `opts` types derive entirely from the schema's `types.output` channel; validators own all coercion and errors; compiles statically into the app ELF.

## 0.5.0

### Features

- **@cutils/ffi:** Initial release: shared scriptc ffi_format 7 span ABI (same as @cutils/sqlite) with layout/buffer helpers and a Rust EchoPoint echo used as the ELF smoke.

## 0.4.0

### Breaking

- **@cutils/mongo:** **Breaking:** `BsonDate` drops its Date-producing methods (`toDate`/`toISOString`/`toString` — use `new Date(d.ms)`); `aggregate()` returns the concrete `AggregateCursorCore` — generic methods are signature-only through the Collection interface

### Features

- **@cutils/postgres:** Fix npm-consumer `scriptc build`: ship `./elf` export (dist JS compiled via `--npm-static`) plus JSDoc annotations the JS inference needs — definite field initializers, `import("./x.js").T` cross-file types, inline literal object types where `.d.ts` interfaces can't be named, `unknown[]` casts after `Array.isArray`, and a declared dictionary type for dynamic-key row writes. New `test/consumer-elf.test.sh` packs the tarball and builds a scratch app against it.
- **@cutils/sqlite:** Fix npm-consumer `scriptc build`: ship `./elf` export (dist JS compiled via `--npm-static`), a consumer-facing `ffi.json` manifest, and `elf/shims.d.ts` ambient declarations; replace the `Scratch` class with `ensure`/`copyOut` helpers and move stmt/tx tracking to a module-level registry so no class instance crosses a module boundary.

### Fixes

- **@cutils/mongo:** mongo: guard missing-key reads on typed records — scriptc throws 'record has no key' instead of yielding undefined
- **@cutils/mongo:** mongo: keep int64 cursor ids lossless — getMore/killCursors re-encode the raw bigint, fixing CursorNotFound on multi-batch cursors (#32)
- **@cutils/mongo:** mongo: insertOne builds the generated-_id document via toBsonDoc — direct tagged-literal store trips SC9001 under scriptc
- **@cutils/mongo:** mongo: omit startTransaction when false — mongod >=8 rejects the field outright
- **@cutils/mongo:** mongo: replace String.lastIndexOf in URI parsing — unsupported when the published dist is compiled by scriptc 0.3.4

## 0.3.0

### Features

- **@cutils/cache:** Rename @chttp/cache to @cutils/cache (scope correction; same code, same API).

## 0.2.0

### Features

- **@chttp/auth:** Add @chttp/auth: session, password, JWT, OAuth2+PKCE, CSRF and TOTP primitives over node:crypto
- **@cutils/mongo:** feat(mongo): hand-rolled async MongoDB wire driver (OP_MSG + BSON, no FFI)
- **@cutils/postgres:** New @cutils/postgres: hand-rolled async Postgres wire driver (node:net + node:crypto, Standard-Schema seam, SCRAM-SHA-256, NOTIFY, cancel)

### Fixes

- **@chttp/mcp, @cutils/sqlite:** Wire ELF smoke into pnpm test; resolve scriptc via workspace .bin instead of pnpm exec
- **@cutils/sqlite:** Fix empty string/blob binds landing as SQL NULL (empty span marshals as NULL pointer; shim substitutes a non-NULL literal)
- **@cutils/sqlite:** Ship ./node-binding subpath (official koffi loader) + optional koffi peer; tests run on Node 22 (no using-syntax)

## 0.1.0

### Features

- **@chttp/cache:** Initial release: Map-based LRU+TTL memory cache with lru-cache parity semantics — `get` bumps recency, `peek`/`has` do not, lazy TTL purge on access, LRU eviction past `max`. `Cache<V>` is a phantom-generic alias over `CacheCore` for scriptc compatibility; misses return `null`, `has()` disambiguates stored nulls.
- **@chttp/mcp:** Initial release: MCP server (JSON-RPC 2.0, spec 2025-06-18) in the scriptc subset — `Server` dispatcher over the full method table, `tool`/`resource`/`prompt` registration, Standard-Schema validation seam, injected `JsonSchemaEmitter`, auto-wrap ladder, `StreamableHttpTransport` with SSE `notifications/progress`.
- **@cutils/sqlite:** Initial release: embedded SQLite 3.50.4 (vendored amalgamation, public domain) behind a ~34-entry C FFI shim on the scriptc span ABI, with a subset-clean `Database` / `Stmt<TRow>` / `Transaction` / `SqliteError` TypeScript wrapper. `prepare(sql, schema)` runs any Standard-Schema v1 validator on bind params and result rows; the `*Raw` family opts out. Compiles into a single static ELF via `scriptc build --ffi vendor/manifest.json`; runs under plain Node through the shipped shared-library build + koffi.
