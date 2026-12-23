// Rebuild Morning Rounds from the saved ledger (board + events) with the current renderer.
// Usage: npx tsx scratch/tools/rebuild-report.mts <nightId> [runsRoot] [outRoot]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadPolicy } from '../src/config.js';
import { BoardStore } from '../src/board.js';
import { readEvents } from '../src/log.js';
import { createSonarClient } from '../src/sonar.js';
import { shortlistIssues, summarizeExcluded } from '../src/policy.js';
import { collectReportData, writeMorningReports, runScribe } from '../src/report.js';
import { runAgent } from '@future-agi/omega-core';

const night = process.argv[2];
if (!night) { console.error('usage: rebuild-report.mts <nightId> [runsRoot] [outRoot]'); process.exit(2); }
const runsRoot = process.argv[3] || 'runs';
const outRoot = process.argv[4] || runsRoot;
const env = process.env;
const board = new BoardStore(night, runsRoot).load();
const events = readEvents(night, runsRoot);
if (!events.length) { console.error('no events for', night); process.exit(1); }

// Policy snapshot from live SonarQube, ALL issue types (so out-of-policy findings such as the S2245 vulnerability are shown as skipped on purpose)
let snapshot: any = { openTotal: 0, eligibleTotal: 0, excludedByRule: {} };
try {
  const policy = loadPolicy(env.POLICY_CONFIG || 'config/rules.json');
  const url = `${(env.SONAR_HOST_URL || 'https://sonarcloud.io').replace(/\/$/, '')}/api/issues/search?componentKeys=${encodeURIComponent(env.SONAR_PROJECT_KEY || '')}&resolved=false&ps=500&p=1`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${env.SONAR_TOKEN || ''}` } });
  if (!res.ok) throw new Error(`Sonar API ${res.status}`);
  const body: any = await res.json();
  const open: any[] = (body.issues || []).map((i: any) => ({ key: i.key, rule: i.rule, component: i.component, line: i.line, message: i.message, severity: i.severity, type: i.type, status: i.status }));
  snapshot = { openTotal: open.length, eligibleTotal: shortlistIssues(open, policy).length, excludedByRule: summarizeExcluded(open, policy) };
} catch (e:any) { console.error('policy snapshot fallback:', e?.message); }

const startedAt = events.find((e:any)=>e.type==='process.started')?.ts || board.startedAt;
const endedAt = events[events.length-1]?.ts || new Date().toISOString();
const gateEvents = events.filter((e:any)=>e.type==='gate_result');
const lastGate = gateEvents[gateEvents.length-1]?.gateStatus || 'NOT_RUN';
const restarts = Math.max(0, events.filter((e:any)=>e.type==='process.started').length - 1);
const data = collectReportData({ board, events, policySnapshot: snapshot, startedAt, endedAt, targetRepo: `${env.GITHUB_OWNER || 'devbulchandani'}/${env.TARGET_REPO || 'night-rounds-demo-app'}`, sonarProject: env.SONAR_PROJECT_KEY, gateStatus: lastGate, restarts });
let prose: any;
try { prose = await runScribe(data, runAgent as any, env.OMEGA_MODEL || 'gemini:gemini-2.5-flash'); } catch (e:any) { console.error('scribe failed:', e?.message); }
if (!prose || (!prose.opening && !prose.closing)) {
  // Retry without Scribe in case the model returned an empty object; deterministic report still complete.
  prose = undefined;
}
const out = writeMorningReports(night, data, prose, outRoot);
console.log(JSON.stringify({ night, startedAt, endedAt, gate: lastGate, restarts, counts: data.nightVitals, shipped: data.shipped.length, tried: data.triedNotShipped.length, excluded: snapshot.excludedByRule, prose: !!prose, out }, null, 2));
