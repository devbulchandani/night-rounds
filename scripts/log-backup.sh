#!/usr/bin/env bash
# Push run evidence to its own remote branch every 5 minutes.
# It does not touch the remote main branch and does not trigger the main-only CI.
set -u
cd "$(dirname "$0")/.."
export NIGHT_ID="${NIGHT_ID:-$(date +%F)}"
BRANCH="run-logs-$NIGHT_ID"
sleep "${BACKUP_FIRST_DELAY_SEC:-60}"
while [ ! -f "runs/$NIGHT_ID/STOP" ]; do
  git add -f "runs/$NIGHT_ID" >/dev/null 2>&1 || true
  if ! git diff --cached --quiet >/dev/null 2>&1; then
    git -c user.name="Night Rounds" -c user.email="night-rounds@users.noreply.github.com" \
      commit -q -m "chore(run): evidence checkpoint $(date -u +%FT%TZ)" >/dev/null 2>&1 || true
  fi
  git push -q origin "HEAD:refs/heads/$BRANCH" >/dev/null 2>&1 || true
  sleep "${BACKUP_INTERVAL_SEC:-300}"
done
