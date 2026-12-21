#!/usr/bin/env bash
# INFINITE HEROES — full test suite
#
# The browser suites need a LIVE server, but they register real accounts. Running
# them against the production database leaves test residue behind (this actually
# happened: 44 test accounts accumulated in the live DB).
#
# So this runner starts its OWN server on a spare port backed by a THROWAWAY
# database, runs every suite against that, then deletes it. The production
# database is never touched.
set -uo pipefail
cd "$(dirname "$0")/.."

TEST_PORT="${TEST_PORT:-3123}"
BASE="http://127.0.0.1:${TEST_PORT}"
TMPDIR_DB="$(mktemp -d)"
export IH_DB_PATH="$TMPDIR_DB/test.db"
SERVER_PID=""

cleanup() {
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
  rm -rf "$TMPDIR_DB"
}
trap cleanup EXIT INT TERM

echo "════════════════════════════════════════"
echo " INFINITE HEROES — TEST SUITE"
echo " isolated DB: $IH_DB_PATH"
echo " server port: $TEST_PORT"
echo "════════════════════════════════════════"

# Start an isolated server for the suites that need one.
PORT="$TEST_PORT" HOST=127.0.0.1 IH_DB_PATH="$IH_DB_PATH" node server/index.js >"$TMPDIR_DB/server.log" 2>&1 &
SERVER_PID=$!

for _ in $(seq 1 40); do
  if curl -sf -m 2 "$BASE/api/health" >/dev/null 2>&1; then break; fi
  sleep 0.25
done

if ! curl -sf -m 3 "$BASE/api/health" >/dev/null 2>&1; then
  echo "✗ isolated test server failed to start on $BASE"
  echo "── server log ──"
  cat "$TMPDIR_DB/server.log"
  exit 1
fi

# Every suite reads a different env var name for the same thing (historical drift).
# Set all three so no suite can silently fall back to the production server on :3000.
export TEST_BASE="$BASE"
export IH_URL="$BASE"
export IH_HTTP="$BASE"

FAIL=0
echo
echo "── UNIT TESTS (no server needed) ───────"
node tests/run-node-tests.mjs tests/unit || FAIL=1

echo
echo "── INTEGRATION TESTS (real websockets) ─"
node tests/run-node-tests.mjs tests/integration || FAIL=1

echo
echo "── BROWSER / RENDER TESTS ──────────────"
node tests/ui/render.test.mjs || FAIL=1

echo
echo "── FORBIDDEN REALM BROWSER TEST ────────"
node tests/ui/realm-ui.test.mjs || FAIL=1

echo
echo "── ACCESSIBILITY (real browser) ────────"
node tests/ui/a11y.test.mjs || FAIL=1

echo
if [ "$FAIL" = "0" ]; then echo "✓ ALL SUITES PASSED"; else echo "✗ FAILURES PRESENT"; fi
exit $FAIL
