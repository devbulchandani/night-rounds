# Night Rounds

"Tech-debt rounds, done while you sleep."

Night Rounds is a hackathon project that runs a night crew of **Omega** agents to fix SonarQube Cloud technical debt issues automatically. The project picks safe SonarQube Cloud issues from a target repository, fixes them with a headless **Tirion** agent in a git worktree, opens a pull request, and merges it only when GitHub CI checks are green AND the SonarQube pull-request quality gate is OK. Otherwise, the PR is closed, and the failure is recorded.

### Project Resources
- **Product Repository**: https://github.com/devbulchandani/night-rounds
- **Work-site Sample Repository**: https://github.com/devbulchandani/night-rounds-demo-app
- **SonarQube Cloud Project**: https://sonarcloud.io/project/overview?id=devbulchandani_night-rounds

## What it does
A shift runs unattended from `RUN_UNTIL`, logging every step, checkpointing each action, and producing "Morning Rounds" reports.
- **Roles**:
  - **Scout**: An Omega agent picks a policy-filtered shortlist of issues.
  - **Fixer**: Headless Tirion CLI in a git worktree performs the fix (edit-only).
  - **Gatekeeper**: A deterministic Omega workflow manages policy diff checks, commits, PR opening, and CI/Sonar gate polling.
  - **Scribe**: An Omega agent writes report prose, with deterministic facts rendered by `src/report.ts`.
- **Workflow**: Built with Omega Core 1.9.0 (`defineWorkflow`). Checkpoints are atomic, and the system resumes from `in_flight` state on restart.

## Architecture
- `src/cli.ts`: Entry point.
- `src/patrol.ts`: RunShift loop, Scout, and resume logic.
- `src/workflow.ts`: Omega graph + runner + checkpointing.
- `src/sonar.ts`, `src/github.ts`: API wrappers.
- `src/git.ts`: Git worktree and operations.
- `src/tirion.ts`: Headless Tirion task runner.
- `scripts/`: `shift.sh` (supervisor), `plug-test.sh`, `log-backup.sh`.

## Guardrails
- **Eligibility**: `type === CODE_SMELL`, severity MINOR/MAJOR, allowed rule in `config/rules.json`, and not in denied paths.
- **Caps**: Max 2 attempts/issue, 4 merged fixes/hour, one in-flight issue.
- **Safety**: Fail-closed on errors; does not mark false-positives.

## Setup & Running
1. **Requirements**: Node >= 22.18, `gh` CLI, and `tirion` installed.
2. **Environment**: Copy `.env.example` to `.env` and configure variables.
3. **Execution**:
   - Dry run: `NIGHT_ID=dryrun npm start -- --once`
   - Full shift: `scripts/shift.sh`
   - Testing: `NIGHT_ID=<night> ./scripts/plug-test.sh`

## How it was built
Built for the WeMakeDevs Night Shift hackathon. All application source, tests, and documentation were written or edited through Sonar's **Tirion** acting as the coding agent. **DeepSeek** was used for research, orchestration, and review, and Gemini models served as the LLM providers for Omega and Tirion.

## License
MIT
