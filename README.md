# Night Rounds

"Tech-debt rounds, done while you sleep."

Night Rounds is a multi-agent autonomous shift system built for the WeMakeDevs Night Shift hackathon. It runs unsupervised overnight to patrol, diagnose, and fix SonarQube Cloud technical debt in target repositories. Using an **Omega** orchestration framework combined with headless **Tirion** coding agent runs—Tirion makes the edits while CI runs the tests/typecheck and the SonarQube PR gate validates the change (Tirion is instructed not to run tests/commit)—Night Rounds inspects real code smells, edits them safely within isolated git worktrees, runs test and CI validation, verifies SonarQube pull-request quality gates, and merges qualifying fixes—or safely rolls them back—while recording deterministic Morning Rounds reports.

### Project Resources
- **Product Repository**: https://github.com/devbulchandani/night-rounds
- **Work-site Sample Repository**: https://github.com/devbulchandani/night-rounds-demo-app
- **SonarQube Cloud Project**: https://sonarcloud.io/project/overview?id=devbulchandani_night-rounds

### The Four Roles & Hand-offs
1. **Scout**: Periodically queries open issues from SonarQube Cloud, applies strict policy filters, evaluates eligibility, and selects the highest-priority issue from an eligible shortlist using an Omega `runAgent` call (with deterministic fallback).
2. **Fixer**: Instantiates a clean git worktree and delegates the fix to headless Tirion CLI (`tirion`), constrained by strict file and diff budget guardrails.
3. **Gatekeeper**: A deterministic Omega state machine (`AgentWorkflowRunner`) that manages branch creation, atomic checkpoints, preflight checks, pull request lifecycle, GitHub CI polling, and SonarQube PR gate validation.
4. **Scribe**: Renders deterministic facts and synthesizes Scribe prose into comprehensive markdown and HTML Morning Rounds reports.

---

## How a Shift Works

1. **Patrol Interval**: The shift supervisor loop runs continuously, waking up every `PATROL_INTERVAL_SEC`.
2. **Issue Fetching**: Fetches open issues from SonarQube Cloud (`/api/issues/search`), records them on the persistent local board (`runs/<night>/board.json`), and filters them against security and architectural policies.
3. **Selection**: Scout picks one issue from the top 12 eligible shortlist. If the agent errors or returns an invalid selection, a deterministic fallback picks the top eligible issue.
4. **State Transition**: The selected issue moves to `in_flight` with `attempts + 1`.
5. **Issue Workflow Execution**: The per-issue workflow runs through preflight, fix, PR creation, CI check polling, and verdict evaluation. A failed check, failed Sonar gate, policy violation, timeout or failed fix causes the PR (if one was opened) to be closed with the reason recorded, the attempt incremented, and the worktree cleaned up.
6. **Rate Limiting & Heartbeat**: Enforces a strict cap of max 4 merged fixes per rolling hour. Emits heartbeat logs when no eligible issues remain.
7. **Clean Stop**: Terminates gracefully upon reaching `RUN_UNTIL` or when an operator creates the `runs/<night>/STOP` file.

---

## Omega Workflow & Crash Safety

Night Rounds executes per-issue processing through a directed acyclic workflow graph defined with `defineWorkflow` and executed by `AgentWorkflowRunner` from `@future-agi/omega-core@1.9.0`:

```
inputStep → toolStep('preflight') → toolStep('fix') → toolStep('open_pr') → toolStep('await_checks') → toolStep('verdict') → outputStep
```

### Checkpointing & Crash Resilience
- **Event Listeners**: `onEvent` captures `workflow.checkpointed` events and writes checkpoints atomically (`tmp` + rename) to `runs/<night>/checkpoints/<issueKey>.json`.
- **Startup Recovery**: On startup, `runShift` inspects `runs/<night>/board.json` for `in_flight` issues, logs `[Resume] <key> continues after "<lastFinishedNode>" (finished steps not repeated)`, and calls `runner.resume(wf.workflow, {input}, {checkpoint})`.
- **Terminal Protection**: Board states marked terminal (`merged`, `needs_human`, `skipped`) are permanently locked and never picked again.
- **Idempotency**: Every tool operation is designed to be idempotent (worktree and branch reuse, checking `git rev-list origin/main..HEAD` to skip Tirion if a commit already exists, reusing existing open PRs, checking PR state before merge/close, and tolerant cleanup).
- **Honest Limit**: The step that was in-flight at kill/throw re-runs on resume (Omega's no-journal warning `OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT` appears in logs); successfully finished steps are never re-run.

### Artifact Directory (`runs/<night>/`)
- `board.json`: Persistent task board state.
- `night.log`: Shift activity and audit log.
- `events.jsonl`: Structured workflow event stream.
- `checkpoints/`: Per-issue workflow state checkpoints.
- `tirion/`: Raw Tirion `result-json` and `stderr` files per attempt.
- `shift.pid`: Process ID file for supervisor tracking.
- `MORNING.md` & `morning-report.html`: Final Morning Rounds summaries.

---

## Guardrails & Safety Policies

- **Eligibility Filters**:
  - `type === CODE_SMELL`
  - Severity: `MINOR` or `MAJOR`
  - Rule must be present in the `config/rules.json` allowlist.
  - File path must not match any deny pattern.
  - *Note on demo app findings*: Actual demo repository findings consist of `typescript:S7773` (global parseInt/parseFloat/isNaN/isFinite/NaN/Infinity converted to `Number.*`, mechanical one-line fixes) and one out-of-policy `typescript:S2245` VULNERABILITY (`Math.random()` token helper) which is correctly excluded by type+allowlist and intentionally left for a human review. Other rules in the allowlist are conservative mechanical rules retained for future reuse.
- **Diff & Attempt Budgets**:
  - Max diff files: `MAX_DIFF_FILES=5`
  - Max diff lines: `MAX_DIFF_LINES=200`
  - Max attempts per issue: `2` (after which the issue transitions to `needs_human`)
  - Rate cap: Max `4` merges per rolling hour.
  - Concurrency: Exactly `1` in-flight issue at a time (serial execution).
- **Hard Boundaries**:
  - Never deletes test files.
  - Blocks sensitive configuration and credentials paths.
  - Fails closed on GitHub, SonarQube, API errors, or command timeouts.
  - Never edits the quality gate, never marks issues as false-positives, and never force-pushes.
  - Operator stop via runs/<night>/STOP is honored at the next loop boundary and during the GitHub-checks polling loop; a Tirion edit already in progress finishes first.
- **Gate Evaluation**:
  - Target repository is cloned to `TARGET_DIR` (default `.target/night-rounds-demo-app`).
  - PR checks must be all green (`>=1` pass, none pending/failing/canceled) **AND** SonarQube PR quality gate status must be `OK` before squash-merge. Otherwise, the PR is closed with the failure reason and attempt recorded.
  - Demo work site's `main` quality gate remains red on pre-seeded legacy debt (expected behavior); PR gates evaluate strictly on new code and pass. Product repository `main` gate remains green.

---

## Morning Rounds

Generated deterministically from board state combined with Scribe LLM prose:
- **Sections**: Header / Duration / Target / Gate, Shipped, Tried not shipped, Skipped on purpose, Needs you, Night vitals (restarts, activity, resumes), What the crew learned.
- **Regeneration**: Automatically regenerated without LLM after each processed issue, and with Scribe prose included at clean stop.
- **Format**: Self-contained standalone HTML with inline CSS and safe HTML escaping. Prose never modifies core numbers.

---

## Repository Map

- `src/cli.ts`: CLI entry point, argument parsing, and command routing.
- `src/patrol.ts`: Main shift loop, Scout selection, retry logic, and resume orchestration.
- `src/workflow.ts`: Omega workflow graph definition, runner setup, and checkpoint integration.
- `src/sonar.ts`: SonarQube Cloud API client for issue fetching and PR gate checks.
- `src/github.ts`: GitHub API client for PR creation, review, check polling, and merge/close operations.
- `src/git.ts`: Git worktree manager, branch checkout, commit validation, and diff budgeting.
- `src/tirion.ts`: Headless Tirion CLI task wrapper and output parser.
- `src/board.ts`: Persistent JSON task board manager and state store.
- `src/policy.ts`: Issue eligibility filtering and rule allowlist validation.
- `src/config.ts`: Environment variable loader and configuration validation.
- `src/log.ts`: Structured file and console logging utility.
- `src/report.ts`: Morning Rounds markdown and self-contained HTML report generator.
- `config/rules.json`: Allowlisted SonarQube rule definitions.
- `scripts/`: Operational scripts (`shift.sh` supervisor, `plug-test.sh` crash recovery test, `log-backup.sh` evidence archiver).
- `test/`: Comprehensive unit and integration test suite.

---

## Setup & Running

### Requirements
- Node.js `>=22.18`, `npm`, `git`, and GitHub CLI (`gh`) authenticated (`gh auth status`, `gh auth setup-git`).
- Tirion installed (`TIRION_BIN=tirion`) and model provider configured (Gemini via `GEMINI_API_KEY`).
- SonarQube Cloud project and user token (runtime), plus GitHub repository secret `SONAR_TOKEN` (CI).

### Quickstart Commands
1. **Install dependencies**: `npm install`
2. **Configure environment**: Copy `.env.example` to `.env` and fill in required tokens and URLs.
3. **Typecheck**: `npm run typecheck`
4. **Run tests**: `npm test`
5. **Run test coverage**: `npm run test:coverage`
6. **Dry run single issue**: `NIGHT_ID=dryrun npm start -- --once`
7. **Run full unattended shift**: `./scripts/shift.sh` (manages caffeinate and supervisor restart loop; exports environment via `set -a; source .env; set +a`).
8. **Evidence backup (optional)**: `./scripts/log-backup.sh` (pushes run logs to branch `run-logs-<night>` every 5 min).
9. **Plug-pull crash test**: `NIGHT_ID=<night> ./scripts/plug-test.sh` (sends `SIGKILL` to PID in `runs/<night>/shift.pid`; supervisor restarts after ~3–5 s; checkpoint resumes; existing PR is reused without duplication).
10. **Clean stop**: `touch runs/<night>/STOP` or wait for `RUN_UNTIL`.

*(Refer to `.env.example` for all configurable environment variables and tuning knobs.)*

---

## Tests & Quality Gate

- **Test Suite**: `npm test` passes **84 tests across 13 test files**.
- **Test Coverage**: `npm run test:coverage` achieves **92.15% statement and line coverage** locally.
- **Type Safety**: `npx tsc --noEmit` compiles cleanly with zero errors.
- **SonarQube Quality Gate**: Default **Sonar way** quality gate on product `main` is **Passed** with **85.9% new-code coverage**, reliability/security/maintainability rated A, 0% duplication, and 100% security hotspots reviewed (quality profile and gates are never modified by the tool).
- **Test Scope**: Unit and integration tests cover Scout selection and fallback logic, all five step closures, workflow execution with checkpointing and resume after thrown steps, shift heartbeat/once/resume/rate-cap execution paths, API parsing (GitHub, SonarQube, Tirion), and report escaping. Local tests require zero network access or external secrets.

---

## Evidence & Current Status

- **Live Shift Status**: As of 2026-12-23 ~16:07 IST, live shift `NIGHT_ID=2026-12-23` is running (started 15:46 IST, configured with `RUN_UNTIL=22:15 IST`; supervised by `scripts/shift.sh`).
- **Artifacts**: `runs/2026-12-23/` contains live board state, activity logs, event streams, checkpoints, Tirion diagnostic outputs, and Morning Rounds reports.
- **Backups**: Evidence snapshots are pushed every 5 minutes to branch `run-logs-2026-12-23` via `scripts/log-backup.sh`.
- **CI Status**: Product repository `main` quality gate is green.
- **Historical Dry Runs**: `runs/dryrun2/` successfully merged PR #1 end-to-end.
- **Pull-the-plug test (real)**: 2026-12-23 16:10:53 IST, `NIGHT_ID=plugtest ./scripts/plug-test.sh` SIGKILLed the shift process (pid 46733) while PR #7 was waiting on checks. The supervisor restarted a new process (pid 47966) at 16:10:58, log line `[Resume] AaKiMaq9LMAUlUmG7C8p continues after "open_pr" (finished steps not repeated)`, then PR #7 passed checks + Sonar gate and merged at 16:11:09 with no duplicate PR. Evidence: `runs/plugtest/night.log`. The 6-hour live shift ran in a separate night id and target clone and was unaffected.
- **Note on Counts**: For live metrics and issue counts, refer to `MORNING.md` in the current run directory. Pull-the-plug resilience verification log line `[Resume] …` confirms finished steps were successfully skipped upon restart. `runs/plugtest/` is committed with the pull-the-plug evidence, and `runs/2026-12-23/` is refreshed live (final Morning report lands at stop, 22:15 IST).

---

## Built with Tirion (Disclosure)

Built for the WeMakeDevs Night Shift hackathon. All application source code, tests, and this documentation were written or edited through Sonar **Tirion** headless acting as the coding agent. External tooling assistance includes **DeepSeek Harness** for research, architecture planning, code review, CI/SonarQube configuration, and run scripts; and **Gemini** models as the LLM providers for Tirion and Omega Scout/Scribe agents. We make no false claims of zero AI assistance.

## License

MIT
