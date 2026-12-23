# Night Rounds

Night Rounds is a hackathon project that runs a night crew of Omega agents to fix SonarQube Cloud technical debt issues.

## Overview
Night Rounds automates the process of:
1. Fetching open SonarQube issues.
2. Scouting issues for fixes.
3. Using Tirion to generate fixes in isolated worktrees.
4. Opening PRs, awaiting CI and SonarQube gate passes, and merging approved changes.

## Architecture
- **Scout**: Picks the next issue to address.
- **Tirion**: Headless agent that applies fixes.
- **Gatekeeper**: Deterministic logic ensuring policy compliance and safety.
- **Morning Rounds**: Generates reports of the night's activity.

## Setup
1. Clone the repository and install dependencies (`npm install`).
2. Configure `.env` with `SONAR_TOKEN`, `SONAR_PROJECT_KEY`, `GITHUB_TOKEN`, and `GITHUB_OWNER`.
3. Set up the SonarQube project.
4. Run with `npm start`.

## License
MIT
