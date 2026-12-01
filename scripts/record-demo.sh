#!/usr/bin/env bash
# record-demo.sh — reproducible demo walkthrough for screen recording.
#
# Runs the full 30-second story on a fixed, freshly generated project:
#   polish demo → polish init → rename one token → polish confirm → re-audit clean
#
# The demo directory is recreated from scratch on every run, so two runs
# produce identical results. Override the location with DEMO_DIR; override
# the polish binary with POLISH_BIN.
#
# Binary resolution: POLISH_BIN (explicit) → the repo's own bin → `polish`
# on PATH. Every candidate is probed for a `demo` command, so a stale global
# polish can never shadow the repo's version.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEMO_DIR="${DEMO_DIR:-$PWD/polish-demo-recording}"

if [ -n "${POLISH_BIN:-}" ]; then
  POLISH="$POLISH_BIN"
elif command node "$REPO_ROOT/polish-mono/bin/polish.mjs" --help 2>/dev/null | grep -qw demo; then
  POLISH="command node $REPO_ROOT/polish-mono/bin/polish.mjs"
elif command -v polish >/dev/null 2>&1 && polish --help 2>/dev/null | grep -qw demo; then
  POLISH="polish"
else
  echo "error: no polish binary with a 'demo' command found." >&2
  echo "  Set POLISH_BIN to a polish binary that supports 'demo'." >&2
  exit 1
fi

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

step "1/5 Generate a fresh sample project (fixed input, recreated every run)"
rm -rf "$DEMO_DIR"
$POLISH demo --target="$DEMO_DIR" --summary

step "2/5 Initialize the token contract (migrate mode: draft tokens + naming)"
$POLISH init "$DEMO_DIR" --summary

step "3/5 Rename one low-confidence token (designer's decision)"
# --color-2 is an ordinal fallback for #3b82f6 (conflicting roles).
# Rename it to --color-primary in tokens.seed.json — map[].chosenName is
# the authoritative field that polish confirm reads.
command node -e '
const fs = require("fs");
const p = process.argv[1];
const seed = JSON.parse(fs.readFileSync(p, "utf8"));
const entry = seed.map.find((m) => m.chosenName === "--color-2");
if (!entry) { console.error("--color-2 not found in seed map; aborting"); process.exit(1); }
entry.chosenName = "--color-primary";
fs.writeFileSync(p, JSON.stringify(seed, null, 2) + "\n");
console.log(`Renamed ${entry.value}: --color-2 -> --color-primary`);
' "$DEMO_DIR/tokens.seed.json"

step "4/5 Apply the confirmed decisions (patches + backups)"
$POLISH confirm "$DEMO_DIR/tokens.seed.json" --target="$DEMO_DIR" --summary

step "5/5 Re-audit — expect a clean health check"
$POLISH check "$DEMO_DIR" --summary

grep -q -- '--color-primary' "$DEMO_DIR/tokens.css"
echo
echo "Recording demo ready at: $DEMO_DIR"
echo "Story: hardcoded AI-generated page -> tokenized, re-audited clean in 5 commands."
