# Night Rounds — Morning Report
Start: 2026-12-23T10:16:07.121Z, End: 2026-12-23T16:45:11.066Z, Duration: 6h 29m
Target Repo: devbulchandani/night-rounds-demo-app
SonarQube Project: devbulchandani_night-rounds-demo-app
Gate Status: OK

&gt; During this night shift lasting 6h 29m on target repo devbulchandani/night-rounds-demo-app, the team picked 22 items and successfully merged 16 changes with a gate status of OK and 0 restarts. However, 6 attempts were tried and not shipped due to various failures, including workflow failures, Sonar gate errors, push failures, and provider request errors. Additionally, 3 items currently need human intervention.

## Shipped
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/cli-helpers.ts — PR #20
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #6
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #9
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #10
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #12
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #13
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #14
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #15
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #11
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — PR #4
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/validation.ts — PR #16
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/validation.ts — PR #17
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/validation.ts — PR #18
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/validation.ts — PR #19
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/dates.ts — PR #2
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/dates.ts — PR #3

## Tried, not shipped
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/cli-helpers.ts — workflow failed
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — Sonar gate ERROR
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — push failed
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — workflow failed
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts — workflow failed
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/dates.ts — error: provider request failed: Google rejected request (INVALID_ARGUMENT): Function call is missing a thought_signature in functionCall parts. This is required…

## Skipped on purpose
- typescript:S2245: 1

## Needs you
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/cli-helpers.ts
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts

## Night vitals
- Issues picked: 22
- Merged: 16
- Closed/Needs Human: 3
- Restarts: 0
- Longest idle gap: 4752.08s
- Resumes: 0

- Activity by hour: 10:00=58, 11:00=58, 12:00=66, 13:00=59, 14:00=31, 15:00=7, 16:00=4

## What the crew learned
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/dates.ts: error: provider request failed: Google rejected request (INVALID_ARGUMENT): Function call is missing a thought_signature in functionCall parts. This is required…
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts: Sonar gate ERROR
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts: error: failed to push some refs to 'https://github.com/devbulchandani/night-rounds-demo-app.git'
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts: push failed
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts: error: provider request failed: Google rejected request (INVALID_ARGUMENT): Function call is missing a thought_signature in functionCall parts. This is required…
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts: workflow failed
- ? in ?: TypeError: fetch failed
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/numbers.ts: error: Couldn't reach the provider after retrying: error sending request for url (https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:strea…
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/cli-helpers.ts: error: provider request failed: Google rejected request (INVALID_ARGUMENT): Function call is missing a thought_signature in functionCall parts. This is required…
- typescript:S7773 in devbulchandani_night-rounds-demo-app:src/cli-helpers.ts: workflow failed

Review the items requiring human attention to resolve the remaining pending and workflow failures.
