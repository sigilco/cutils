# @cutils/sqlite

## 0.11.0

## 0.10.0

## 0.9.0

## 0.8.1

### Patch Changes

- fix(sqlite): build:shared is platform-aware via scripts/build-shared.sh — -dynamiclib on Mach-O, keeps -Wl,-Bsymbolic -shared on ELF

- fix(sqlite): @cutils/sqlite/node-binding works out of the box. The tarball ships prebuilt shared libraries for linux-x64/arm64, darwin-arm64/x64 and win32-x64/arm64, and falls back to compiling from the vendored sources (needs a C compiler); set CUTILS_SQLITE_LIB to override. No consumer-side build script needed.

## 0.8.0

### Minor Changes

- Build SQLite with FTS5 and ship `scripts/build-shim.mjs` to build the shim archive plus a matching ffi manifest for any target (macOS, Windows, cross-compiles via `zig cc`); the tarball archive is Linux-only.

## 0.7.0

### Minor Changes

- add db.pragma() and stmt.iterate()/each for better-sqlite3 DX parity

## 0.6.0

## 0.5.0

## 0.4.0

### Minor Changes

- Fix npm-consumer `scriptc build`: ship `./elf` export (dist JS compiled via `--npm-static`), a consumer-facing `ffi.json` manifest, and `elf/shims.d.ts` ambient declarations; replace the `Scratch` class with `ensure`/`copyOut` helpers and move stmt/tx tracking to a module-level registry so no class instance crosses a module boundary.

## 0.3.0

## 0.2.0

### Patch Changes

- Fix empty string/blob binds landing as SQL NULL (empty span marshals as NULL pointer; shim substitutes a non-NULL literal)

- Ship ./node-binding subpath (official koffi loader) + optional koffi peer; tests run on Node 22 (no using-syntax)

- Wire ELF smoke into pnpm test; resolve scriptc via workspace .bin instead of pnpm exec

## 0.1.0

### Minor Changes

- Initial release: embedded SQLite 3.50.4 (vendored amalgamation, public domain) behind a ~34-entry C FFI shim on the scriptc span ABI, with a subset-clean `Database` / `Stmt<TRow>` / `Transaction` / `SqliteError` TypeScript wrapper. `prepare(sql, schema)` runs any Standard-Schema v1 validator on bind params and result rows; the `*Raw` family opts out. Compiles into a single static ELF via `scriptc build --ffi vendor/manifest.json`; runs under plain Node through the shipped shared-library build + koffi.
