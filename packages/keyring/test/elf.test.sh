#!/usr/bin/env bash
# Build test/elf-app.ts to a native ELF (scriptc build) and run it: the
# binary round-trips a secret through the OS store expiry,
# then prints OK. Requires `pnpm install` at the workspace root (scriptc
# is a root devDependency).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

fail() {
  echo "elf-keyring-smoke FAIL: $*" >&2
  exit 1
}

# No OS store on this host (typical CI container): skip, unless the job says a
# store is required (KEYRING_REQUIRE_STORE=1), in which case missing is a failure.
has_store=0
case "$(uname -s)" in
  Darwin) command -v security >/dev/null && has_store=1 ;;
  Linux) command -v secret-tool >/dev/null && [ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ] && has_store=1 ;;
esac
if [ "$has_store" = 0 ]; then
  if [ "${KEYRING_REQUIRE_STORE:-0}" = 1 ]; then
    fail "no OS secret store on this host but KEYRING_REQUIRE_STORE=1"
  fi
  echo "elf-keyring-smoke SKIP: no OS secret store on this host"
  exit 0
fi

# Prefer the workspace-root binary; fall back to PATH.
BIN="scriptc"
if [ -x ../../node_modules/.bin/scriptc ]; then
  BIN="../../node_modules/.bin/scriptc"
fi
"$BIN" build test/elf-app.ts -o "$T/keyring-elf" >/dev/null || fail "scriptc build"
echo "build OK"

out="$("$T/keyring-elf")" || fail "elf run"
[ "$out" = "OK" ] || fail "unexpected output: $out"

echo "elf-keyring-smoke OK"
