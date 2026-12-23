#!/usr/bin/env bash
# Keep the night shift alive.
#   - exit 0  => clean stop (RUN_UNTIL reached or runs/$NIGHT_ID/STOP exists), leave it stopped
#   - exit !0 => crash, restart after 3 s; the program resumes from checkpoints/board
# caffeinate keeps the Mac awake while the loop runs (plug in, keep the lid open).
set -u
cd "$(dirname "$0")/.."
export NIGHT_ID="${NIGHT_ID:-$(date +%F)}"
mkdir -p "runs/$NIGHT_ID"

if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -dimsu bash -c '
    while true; do
      npm start
      code=$?
      echo "supervisor: child exited code=$code at $(date -Iseconds)"
      if [ "$code" -eq 0 ]; then break; fi
      sleep 3
    done
  '
else
  while true; do
    npm start
    code=$?
    echo "supervisor: child exited code=$code at $(date -Iseconds)"
    if [ "$code" -eq 0 ]; then break; fi
    sleep 3
  done
fi
