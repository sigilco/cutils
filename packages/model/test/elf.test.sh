#!/usr/bin/env bash
# Build test/elf-app.ts to a native ELF (scriptc build) and run it: the
# binary exhaustively explores a counter model and asserts the reachable
# state count and the shortest counterexample path, then prints OK.
# Requires `pnpm install` at the workspace root (scriptc is a root
# devDependency).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

fail() {
  echo "elf-model-smoke FAIL: $*" >&2
  exit 1
}

# Prefer the workspace-root binary; fall back to PATH.
BIN="scriptc"
if [ -x ../../node_modules/.bin/scriptc ]; then
  BIN="../../node_modules/.bin/scriptc"
fi
"$BIN" build test/elf-app.ts -o "$T/model-elf" >/dev/null || fail "scriptc build"
echo "build OK"

out="$("$T/model-elf")" || fail "elf run"
[ "$out" = "OK" ] || fail "unexpected output: $out"

echo "elf-model-smoke OK"
