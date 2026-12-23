#!/usr/bin/env bash
# The real pull-the-plug test: SIGKILL the shift process (not the supervisor).
# scripts/shift.sh restarts it and the program resumes from its last checkpoint.
set -euo pipefail
cd "$(dirname "$0")/.."
NIGHT_ID="${NIGHT_ID:-$(date +%F)}"
pid="$(cat "runs/$NIGHT_ID/shift.pid")"
echo "Pulling the plug on PID $pid at $(date -Iseconds)"
kill -9 "$pid"
