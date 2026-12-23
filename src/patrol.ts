import * as fs from 'node:fs';
import * as path from 'node:path';
import { Config, loadConfig, loadPolicy } from './config.js';
import { SonarIssue, Policy, checkDiff, parseNumstat, shortlistIssues, summarizeExcluded, isEligible } from './policy.js';
import { Board, BoardStore, recordIssue, transition, isTerminal, mergedInLastHour } from './board.js';
import { NightLog, readEvents } from './log.js';
import { gitFetchMain, ensureWorktree, commitOnBranch, getDiffStats, run, removeWorktree, ensureTargetClone, pushBranch } from './git.js';
import { runTirionFix } from './tirion.js';
import { openOrReusePr, getChecks, mergePr, closePr, getPrState } from './github.js';
import { createSonarClient } from './sonar.js';
import { writeMorningReports, collectReportData, runScribe } from './report.js';
import { runIssueWorkflow, IssueStepImpl, lastFinishedNode } from './workflow.js';
import { runAgent } from '@future-agi/omega-core';

export interface ShiftDeps {
  sonarClient?: any;
  loadPolicy?: (p: string) => Policy;
  runAgentImpl?: (agent: any, prompt: string) => Promise<any>;
  runTirion?: (opts: any) => Promise<any>;
  runWorkflow?: any;
  env?: NodeJS.ProcessEnv;
  gitApi?: any;
  ghApi?: any;
  sleep?: (ms: number) => Promise<void>;
  now?: () => string;
  nowMs?: () => number;
  runsRoot?: string;
  cwd?: string;
}

export function shouldStop(config: Config, nowMs: number, stopFile: string): boolean {
  if (fs.existsSync(stopFile)) return true;
  if (config.RUN_UNTIL) {
    const untilMs = Date.parse(config.RUN_UNTIL);
    if (!Number.isNaN(untilMs) && nowMs >= untilMs) return true;
  }
  return false;
}

export function createIssueStepImpl(args: any): IssueStepImpl {
  const { issue, attempt, config, board, boardStore, logger, policy, targetDir, gitApi, ghApi, tirionFn, sonarClient, sleep, now, nowMs, setGateStatus, stopFile } = args;
  const repo = `${config.GITHUB_OWNER}/${config.TARGET_REPO}`;

  return {
    async preflight({ issueKey }) {
      const branch = `night-rounds/${issueKey}`;
      logger.info(`[Fixer/Preflight] issue ${issueKey} branch ${branch}`);
      await gitApi.gitFetchMain(targetDir).catch(() => {});
      const { wtPath } = await gitApi.ensureWorktree(targetDir, issueKey, branch);
      logger.info(`worktree ${wtPath}`);
      logger.event('workflow_preflight', { key: issueKey, branch });
      return { issueKey, worktree: wtPath, branch };
    },
    async fix({ issueKey, worktree, branch }) {
      if (!worktree) throw new Error('no worktree');
      const countRes = await gitApi.run('git', ['rev-list', '--count', 'origin/main..HEAD'], { cwd: worktree });
      if (countRes.code === 0 && Number.parseInt(countRes.stdout.trim(), 10) > 0) {
        logger.info(`[Fixer→Tirion] reusing existing commit on ${branch}`);
        return { ok: true, changed: true, reason: 'reused', worktree, branch, fixOk: true, fixReason: 'reused' };
      }
      logger.info(`[Fixer→Tirion] starting headless Tirion for ${issueKey} attempt ${attempt}`);
      const tr = await tirionFn({ bin: config.TIRION_BIN, worktree, issue, timeoutMs: config.TIRION_TIMEOUT_SEC * 1000, logDir: path.join(args.root, config.NIGHT_ID, 'tirion'), attempt });
      const statusRes = await gitApi.run('git', ['status', '--porcelain'], { cwd: worktree });
      const changed = statusRes.stdout.trim().length > 0;
      const ok = tr.ok && changed;
      const reason = ok ? 'tirion' : (tr.error || 'Tirion produced no changes');
      logger.info(`[Fixer→Gatekeeper] Tirion ${ok ? 'ok' : 'failed'} for ${issueKey}: ${reason}`);
      logger.event('tirion_result', { key: issueKey, ok, changed, exitCode: tr.exitCode });
      return { ok, changed, reason, worktree, branch, fixOk: ok, fixReason: reason };
    },
    async openPr({ issueKey, worktree, branch, fixOk, changed, fixReason }) {
      if (!fixOk || !changed) {
        logger.info(`[Gatekeeper] skipping PR for ${issueKey}: ${fixReason}`);
        logger.event('workflow_fail', { key: issueKey, reason: fixReason });
        return { pr: 0, url: '', skipped: true, reason: fixReason || 'no verified fix', skipReason: fixReason || 'no verified fix' };
      }
      const diff = parseNumstat(await gitApi.getDiffStats(worktree));
      const chk = checkDiff(diff, policy);
      if (!chk.ok) {
        logger.info(`[Gatekeeper] policy violation ${chk.reason}`);
        logger.event('policy_violation', { key: issueKey, reason: chk.reason });
        return { pr: 0, url: '', skipped: true, reason: 'policy: ' + chk.reason, skipReason: 'policy: ' + chk.reason };
      }
      const commit = await gitApi.commitOnBranch(worktree, issue.rule, issue.message);
      if (commit.noChanges) {
        logger.warn(`[Gatekeeper] no changes for ${issueKey}`);
        logger.event('workflow_fail', { key: issueKey, reason: 'no changes to commit' });
        return { pr: 0, url: '', skipped: true, reason: 'no changes to commit', skipReason: 'no changes to commit' };
      }
      const push = await gitApi.pushBranch(worktree, branch);
      if (push.code !== 0) {
        logger.warn(`[Gatekeeper] push failed for ${issueKey}: ${push.stderr}`);
        logger.event('workflow_fail', { key: issueKey, reason: 'push failed: ' + push.stderr });
        return { pr: 0, url: '', skipped: true, reason: 'push failed', skipReason: 'push failed' };
      }
      const pr = await ghApi.openOrReusePr({ repo, branch, title: `fix(${issue.rule}): ${issue.message.slice(0, 60)}`, body: `Fixes SonarQube issue ${issueKey}\nRule: ${issue.rule}\nFile: ${issue.component}:${issue.line??''}\n${issue.message}\n\nAutomated by Night Rounds.` });
      logger.info(`[Gatekeeper] PR #${pr.number} ${pr.reused ? 'reused' : 'opened'}`);
      logger.event('pr_opened', { key: issueKey, pr: pr.number, reused: !!pr.reused, state: pr.state });
      return { pr: pr.number, url: pr.url, skipped: false, reason: '', skipReason: '' };
    },
    async awaitChecks({ issueKey, pr, skipped, skipReason }) {
      if (skipped || !pr) return { checksOk: false, gateOk: false, gateStatus: 'SKIPPED', reason: skipReason || 'no PR', pr: pr || 0, skipped: Boolean(skipped), skipReason: skipReason || '' };
      const state = await ghApi.getPrState(pr, repo);
      if (state.state === 'MERGED') { setGateStatus('ALREADY_MERGED'); return { checksOk: true, gateOk: true, gateStatus: 'ALREADY_MERGED', reason: 'PR already merged', pr, skipped: false, skipReason: '' }; }
      if (state.state === 'CLOSED') { return { checksOk: false, gateOk: false, gateStatus: 'PR_CLOSED', reason: 'PR already closed', pr, skipped: false, skipReason: '' }; }
      const startTime = nowMs();
      let checksOk = false, failing: string[] = [];
      while (nowMs() - startTime < config.WAIT_CHECKS_TIMEOUT_SEC * 1000) {
        const c = await ghApi.getChecks(pr, repo);
        if (c.allGreen) { checksOk = true; break; }
        if (c.failing?.length) { failing = c.failing; break; }
        if (shouldStop(config, nowMs(), args.stopFile)) break;
        await sleep(10000);
      }
      const gate = await sonarClient.getPullRequestGateStatus(pr);
      setGateStatus(gate.status);
      const gateOk = gate.ok && checksOk;
      const reason = checksOk ? (gate.ok ? 'ok' : 'Sonar gate ' + gate.status) : (failing.length ? 'checks failed: ' + failing.join(', ') : 'checks timed out');
      logger.info(`[Gatekeeper] PR #${pr} checks ${checksOk?'green':'failed'} [${failing.join(',')}]; Sonar gate ${gate.status}`);
      logger.event('gate_result', { key: issueKey, pr, checksOk, gateOk, gateStatus: gate.status, failing });
      return { checksOk, gateOk, gateStatus: gate.status, reason, pr, skipped: false, skipReason: '' };
    },
    async verdict({ issueKey, attempt, pr, skipped, skipReason, checksOk, gateOk, gateStatus, reason }) {
      const b = board.issues[issueKey];
      if (skipped || !pr) {
        const status = (b.attempts >= config.MAX_ATTEMPTS_PER_ISSUE) ? 'needs_human' : 'pending';
        transition(board, issueKey, { status, lastFailure: reason }, now());
        boardStore.save(board);
        logger.event('workflow_fail', { key: issueKey, reason });
        return { merged: false, status, reason };
      }
      if (gateStatus === 'ALREADY_MERGED') {
        transition(board, issueKey, { status: 'merged', mergedAt: now(), outcome: 'merged (resumed)' }, now());
        boardStore.save(board);
      await removeWorktree(targetDir, path.join(targetDir, '.worktrees', issueKey));
        logger.event('issue_merged', { key: issueKey, pr, resumed: true });
        return { merged: true, status: 'merged', reason: 'already merged' };
      }
      if (checksOk && gateOk) {
        const m = await ghApi.mergePr(pr, repo);
        if (m.code === 0) {
          transition(board, issueKey, { status: 'merged', mergedAt: now(), outcome: 'merged' }, now());
          boardStore.save(board);
          await removeWorktree(targetDir, path.join(targetDir, '.worktrees', issueKey));
          logger.event('issue_merged', { key: issueKey, pr });
          logger.info(`[Gatekeeper] PR #${pr} MERGED`);
          return { merged: true, status: 'merged', reason: 'merged' };
        }
        reason = 'merge failed: ' + (m.stderr || 'unknown');
      }
      await ghApi.closePr(pr, repo, 'Night Rounds closed this PR: ' + reason);
      const status = (b.attempts >= config.MAX_ATTEMPTS_PER_ISSUE || String(reason).startsWith('policy:')) ? 'needs_human' : 'pending';
      transition(board, issueKey, { status, lastFailure: reason }, now());
      boardStore.save(board);
      await removeWorktree(targetDir, path.join(targetDir, '.worktrees', issueKey));
      logger.info(`[Gatekeeper] PR #${pr} not merged for ${issueKey}: ${reason}`);
      logger.event('pr_closed', { key: issueKey, pr, reason });
      return { merged: false, status, reason };
    }
  };
}

export async function scoutNextIssue(input: { issues: SonarIssue[]; board: Board; policy: Policy; model: string; runAgentImpl: (agent: any, prompt: string) => Promise<any>; maxAttempts: number }): Promise<{ issueKey: string; reason: string; source: 'agent' | 'fallback' } | null> {
  const eligible = input.issues.filter((i) => {
    if (!isEligible(i, input.policy)) return false;
    const b = input.board.issues[i.key];
    return (!b || (!isTerminal(b.status) && b.attempts < input.maxAttempts));
  }).sort((a, b) => (input.board.issues[a.key]?.attempts || 0) - (input.board.issues[b.key]?.attempts || 0) || a.key.localeCompare(b.key));
  if (eligible.length === 0) return null;
  const shortlist = eligible.slice(0, 12);
  try {
    const res = await input.runAgentImpl({ name: 'Scout', instructions: 'You are Scout for Night Rounds. Pick the single safest, highest-value issue to auto-fix next. Prefer issues with fewer attempts. Reply with JSON only: {"issueKey":"<key>","reason":"one short sentence"}', model: input.model, tools: [] }, 'Eligible issues (JSON): ' + JSON.stringify(shortlist.map(i => ({ key: i.key, rule: i.rule, component: i.component, line: i.line, message: i.message }))));
    let parsed: any;
    try {
      const first = res.content.indexOf('{');
      const last = res.content.lastIndexOf('}');
      if (first !== -1 && last !== -1 && last > first) {
        parsed = JSON.parse(res.content.slice(first, last + 1));
      } else {
        throw new Error('No braces');
      }
    } catch {
      parsed = {};
    }
    if (shortlist.some(e => e.key === parsed.issueKey)) return { issueKey: parsed.issueKey, reason: parsed.reason, source: 'agent' };
  } catch {}
  return { issueKey: shortlist[0].key, reason: 'deterministic top pick', source: 'fallback' };
}

export async function runShift(config: Config, deps: ShiftDeps = {}, options: { once?: boolean } = {}): Promise<{ exitCode: number; reason: string }> {
  const now = deps.now ?? (() => new Date().toISOString());
  const nowMs = deps.nowMs ?? (() => Date.now());
  const root = deps.runsRoot ?? 'runs';
  const cwd = deps.cwd ?? process.cwd();
  const targetDir = path.isAbsolute(config.TARGET_DIR) ? config.TARGET_DIR : path.join(cwd, config.TARGET_DIR);
  const nightDir = path.join(root, config.NIGHT_ID);
  const stopFile = config.STOP_FILE ? (path.isAbsolute(config.STOP_FILE) ? config.STOP_FILE : path.join(cwd, config.STOP_FILE)) : path.join(nightDir, 'STOP');
  
  if (!fs.existsSync(nightDir)) fs.mkdirSync(nightDir, { recursive: true });
  fs.writeFileSync(path.join(nightDir, 'shift.pid'), String(process.pid));
  const logger = new NightLog(config.NIGHT_ID, root);
  logger.event('process.started', { pid: process.pid, nightId: config.NIGHT_ID });
  logger.info(`[Shift] starting night ${config.NIGHT_ID} pid ${process.pid}`);

  const boardStore = new BoardStore(config.NIGHT_ID, root);
  const board = boardStore.load();
  const gitApi = { ensureTargetClone, gitFetchMain, ensureWorktree, commitOnBranch, getDiffStats, pushBranch, removeWorktree, run, ...deps.gitApi };
  const ghApi = { openOrReusePr, getPrState, getChecks, mergePr, closePr, ...deps.ghApi };
  const tirionFn = deps.runTirion ?? runTirionFix;
  const loadPolicyFn = deps.loadPolicy ?? loadPolicy;
  const sonar = deps.sonarClient ?? createSonarClient({ hostUrl: config.SONAR_HOST_URL, token: config.SONAR_TOKEN, projectKey: config.SONAR_PROJECT_KEY });
  const runAgentFn = deps.runAgentImpl ?? runAgent;
  const sleepFn = deps.sleep ?? ((ms: number) => new Promise(r => setTimeout(r, ms)));
  
  const cloneRes = await gitApi.ensureTargetClone({ targetDir, owner: config.GITHUB_OWNER, repo: config.TARGET_REPO });
  if (!cloneRes.ok) return { exitCode: 1, reason: 'clone failed: ' + (cloneRes.error ?? '') };

  let lastGateStatus = 'NOT_RUN';
  let lastPolicySnapshot = { openTotal: 0, eligibleTotal: 0, excludedByRule: {} };

  const resume = async () => {
    for (const key in board.issues) {
      if (board.issues[key].status === 'in_flight') {
        const cp = path.join(nightDir, 'checkpoints', `${key}.json`);
        if (fs.existsSync(cp)) {
          logger.event('resume', { key, checkpoint: lastFinishedNode(JSON.parse(fs.readFileSync(cp, 'utf8'))) });
          const impl = createIssueStepImpl({ issue: { key, rule: '?', component: '?', status: 'OPEN' }, attempt: board.issues[key].attempts, config, board, boardStore, logger, policy: loadPolicyFn(config.POLICY_CONFIG), targetDir, gitApi, ghApi, tirionFn, sonarClient: sonar, sleep: sleepFn, now, nowMs, setGateStatus: (s: string) => lastGateStatus = s, root, stopFile });
          await runIssueWorkflow({ issueKey: key, attempt: board.issues[key].attempts, impl, checkpointPath: cp, model: config.OMEGA_MODEL, log: (m) => logger.info(m) });
        } else {
          transition(board, key, { status: 'pending', lastFailure: 'interrupted' }, now());
          boardStore.save(board);
        }
      }
    }
  };
  await resume();

  const runWorkflowFn = deps.runWorkflow ?? runIssueWorkflow;
    
  const patrol = async () => {
        const nowMsVal = nowMs();
        const untilMs = config.RUN_UNTIL ? Date.parse(config.RUN_UNTIL) : Number.NaN;
        const rem = Number.isFinite(untilMs) ? Math.max(1000, untilMs - nowMsVal) : 30000;
        
        if (mergedInLastHour(board, now()) >= config.MAX_FIXES_PER_HOUR) {
            logger.info(`[Patrol] rate cap reached (${mergedInLastHour(board, now())}/${config.MAX_FIXES_PER_HOUR} merged in last hour)`);
            logger.event('rate_limit', { count: mergedInLastHour(board, now()) });
            await sleepFn(Math.min(30000, rem));
            return false;
        }

        let raw: SonarIssue[];
        try { raw = await sonar.fetchOpenIssues(); } catch (e) {
            logger.error('sonar fetch failed');
            logger.event('sonar_fetch_failed', { reason: String(e) });
            return false;
        }
        for (const i of raw) recordIssue(board, i, now());
        const policy = loadPolicyFn(config.POLICY_CONFIG);
        const eligible = shortlistIssues(raw, policy);
        lastPolicySnapshot = { openTotal: raw.length, eligibleTotal: eligible.length, excludedByRule: summarizeExcluded(raw, policy) };
        boardStore.save(board);
        
        const scout = await scoutNextIssue({ issues: raw, board, policy, model: config.OMEGA_MODEL, runAgentImpl: runAgentFn, maxAttempts: config.MAX_ATTEMPTS_PER_ISSUE });
        if (!scout) {
            logger.info(`[Patrol] heartbeat — no eligible issues`);
            return false;
        }
        const { issueKey } = scout;
        const bi = board.issues[issueKey];
        transition(board, issueKey, { status: 'in_flight', attempts: (bi?.attempts || 0) + 1 }, now());
        boardStore.save(board);
        logger.info(`[Scout→Fixer] chose ${issueKey} ${bi?.rule ?? ''} in ${bi?.component ?? ''}:${bi?.line ?? ''} — ${scout.reason} (${scout.source})`);
        logger.event('issue_picked', { key: issueKey, rule: bi?.rule, component: bi?.component, line: bi?.line, reason: scout.reason, source: scout.source });

        const impl = createIssueStepImpl({ issue: raw.find(i => i.key === issueKey), attempt: board.issues[issueKey].attempts, config, board, boardStore, logger, policy, targetDir, gitApi, ghApi, tirionFn, sonarClient: sonar, sleep: sleepFn, now, nowMs, setGateStatus: (s: string) => lastGateStatus = s, root, stopFile });
        const res = await runWorkflowFn({ issueKey, attempt: board.issues[issueKey].attempts, impl, checkpointPath: path.join(nightDir, 'checkpoints', `${issueKey}.json`), model: config.OMEGA_MODEL, log: (m: string) => logger.info(m) });
        
        logger.info(`[Workflow] ${issueKey} ok=${res.ok} status=${res.status} resumed=${res.resumed}` + (res.error ? ` error=${res.error}` : ''));
        
        if (!res.ok || board.issues[issueKey]?.status === 'in_flight') {
            const reason = res.error ?? (res.output && res.output.error) ?? 'workflow failed';
            const currentIssue = board.issues[issueKey];
            const nextStatus = (currentIssue && currentIssue.attempts >= config.MAX_ATTEMPTS_PER_ISSUE) ? 'needs_human' : 'pending';
            
            // Only transition if verdict didn't already
            if (board.issues[issueKey].status === 'in_flight') {
                transition(board, issueKey, { status: nextStatus, lastFailure: reason }, now());
                boardStore.save(board);
            }
            logger.warn('[Workflow] ' + issueKey + ' failed: ' + reason);
            logger.event('workflow_fail', { key: issueKey, reason });
        }
        
        return true;
  };

  while (!shouldStop(config, nowMs(), stopFile)) {
        const didWork = await patrol();
        if (options.once) break;
        if (!didWork) await sleepFn(Math.min(config.PATROL_INTERVAL_SEC * 1000, 60000));
  }
    
  logger.info(`[Shift] stopping`);
  logger.event('shift.stopped', { nightId: config.NIGHT_ID });
    
  const events = readEvents(config.NIGHT_ID, root);
  const freshBoard = boardStore.load();
  const data = collectReportData({ board: freshBoard, events, policySnapshot: lastPolicySnapshot, startedAt: freshBoard.startedAt, endedAt: now(), targetRepo: `${config.GITHUB_OWNER}/${config.TARGET_REPO}`, sonarProject: config.SONAR_PROJECT_KEY, gateStatus: lastGateStatus, restarts: Math.max(0, events.filter((e:any)=>e.type==='process.started').length-1) });
  let prose; try { prose = await runScribe(data, runAgentFn, config.OMEGA_MODEL); } catch {}
  try { writeMorningReports(config.NIGHT_ID, data, prose, root); } catch (e:any) { logger.warn('report write failed: ' + e.message); }
  fs.mkdirSync(path.dirname(stopFile), { recursive: true }); fs.writeFileSync(stopFile, 'stopped at ' + now() + '\n');
    
  return { exitCode: 0, reason: 'clean stop' };
}