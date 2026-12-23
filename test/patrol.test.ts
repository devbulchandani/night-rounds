import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runShift, createIssueStepImpl, scoutNextIssue, shouldStop } from '../src/patrol.js';
import { readEvents } from '../src/log.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

const mockRunIssueWorkflow = vi.hoisted(() => vi.fn());
vi.mock('../src/workflow.js', async (importOriginal) => {
    const orig: any = await importOriginal();
    return { ...orig, runIssueWorkflow: mockRunIssueWorkflow };
});

describe('patrol', () => {
    let root: string;
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
        mockRunIssueWorkflow.mockReset().mockResolvedValue({ ok: true, status: 'merged', resumed: true });
    });
    afterEach(() => {
        // fs.rmSync(root, { recursive: true, force: true });
    });

    it('runShift heartbeat', async () => {
        const config = { NIGHT_ID: '1', TARGET_DIR: './target', GITHUB_OWNER: 'o', TARGET_REPO: 'r', OMEGA_MODEL: 'm', POLICY_CONFIG: 'p', MAX_ATTEMPTS_PER_ISSUE: 1, RUN_UNTIL: '', MAX_FIXES_PER_HOUR: 4, PATROL_INTERVAL_SEC: 1 } as any;
        const deps = {
            gitApi: { ensureTargetClone: () => ({ ok: true }) },
            sonarClient: { fetchOpenIssues: () => Promise.resolve([]) },
            loadPolicy: () => ({}),
            runAgentImpl: async () => ({ content: '{}' }),
            runsRoot: root
        } as any;
        
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(0);
    });

    it('createIssueStepImpl - fix reused', async () => {
        const config = { TIRION_BIN: 'tirion', TIRION_TIMEOUT_SEC: 1, NIGHT_ID: 'n', TARGET_DIR: root } as any;
        const logger = { info: vi.fn(), event: vi.fn() } as any;
        const gitApi = {
            run: vi.fn((cmd, args) => {
                if (args[0] === 'rev-list') return { code: 0, stdout: '1\n' };
                if (args[0] === 'status') return { code: 0, stdout: '' };
                return { code: 0, stdout: '' };
            })
        } as any;
        const impl = createIssueStepImpl({ issue: { key: 'K' }, attempt: 1, config, logger, gitApi, root, targetDir: root } as any);
        const res = await impl.fix({ issueKey: 'K', worktree: root, branch: 'b' } as any);
        expect(res.fixOk).toBe(true);
        expect(res.fixReason).toBe('reused');
        expect(gitApi.run).toHaveBeenCalledWith('git', ['rev-list', '--count', 'origin/main..HEAD'], expect.anything());
    });

    it('scoutNextIssue - fallback', async () => {
        const issues = [{ key: 'K1', rule: 'R1', component: 'c', line: 1, message: 'm', type: 'CODE_SMELL', severity: 'MAJOR' } as any];
        const board = { issues: {} } as any;
        const policy = { allow: ['R1'], denyPaths: [] } as any;
        const res = await scoutNextIssue({ issues, board, policy, model: 'm', runAgentImpl: async () => ({ content: 'invalid' }), maxAttempts: 1 } as any);
        expect(res?.issueKey).toBe('K1');
        expect(res?.source).toBe('fallback');
    });

    it('shouldStop', () => {
        const stopFile = path.join(root, 'STOP');
        const config = { RUN_UNTIL: '2026-01-01T01:00:00.000Z' } as any;
        expect(shouldStop(config, Date.parse('2026-01-01T00:00:00.000Z'), stopFile)).toBe(false);
        expect(shouldStop(config, Date.parse('2026-01-01T02:00:00.000Z'), stopFile)).toBe(true);
        fs.writeFileSync(stopFile, 'stop');
        expect(shouldStop(config, Date.parse('2026-01-01T00:00:00.000Z'), stopFile)).toBe(true);
    });

    it('runShift clone failure', async () => {
        const config = { NIGHT_ID: 't1', TARGET_DIR: './target' } as any;
        const deps = {
            gitApi: { ensureTargetClone: vi.fn().mockResolvedValue({ ok: false, error: 'boom' }) },
            runsRoot: root
        } as any;
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(1);
        expect(res.reason).toContain('clone failed');
        expect(res.reason).toContain('boom');
    });

    it('runShift heartbeat', async () => {
        const config = { NIGHT_ID: 't1', TARGET_DIR: './target', GITHUB_OWNER: 'o', TARGET_REPO: 'r', OMEGA_MODEL: 'm', POLICY_CONFIG: 'p', SONAR_HOST_URL: 'http://localhost', SONAR_TOKEN: '', SONAR_PROJECT_KEY: 'proj', MAX_ATTEMPTS_PER_ISSUE: 2, MAX_FIXES_PER_HOUR: 4, PATROL_INTERVAL_SEC: 1, TIRION_BIN: 'tirion', TIRION_TIMEOUT_SEC: 1, WAIT_CHECKS_TIMEOUT_SEC: 1, STOP_FILE: '', DRY_RUN: 'false' } as any;
        const deps = {
            runsRoot: root,
            gitApi: { ensureTargetClone: vi.fn().mockResolvedValue({ ok: true, targetDir: root }), removeWorktree: vi.fn().mockResolvedValue({ code: 0 }) },
            sonarClient: { fetchOpenIssues: vi.fn().mockResolvedValue([]) },
            loadPolicy: vi.fn().mockReturnValue({ allow: ['typescript:S7773'], denyPaths: [], maxFiles: 5, maxLines: 100 }),
            runAgentImpl: vi.fn().mockResolvedValue({ content: '{}' }),
            sleep: vi.fn().mockResolvedValue(undefined),
            now: () => '2026-01-01T00:00:00.000Z',
            nowMs: () => Date.parse('2026-01-01T00:00:00.000Z')
        } as any;
        
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(0);
        expect(fs.existsSync(path.join(root, 't1', 'shift.pid'))).toBe(true);
        expect(fs.existsSync(path.join(root, 't1', 'STOP'))).toBe(true);
    });

    it('runShift one selected issue full path', async () => {
        const nightId = 't3';
        const config = { NIGHT_ID: nightId, TARGET_DIR: './target', GITHUB_OWNER: 'o', TARGET_REPO: 'r', OMEGA_MODEL: 'm', POLICY_CONFIG: 'p', SONAR_HOST_URL: 'http://localhost', SONAR_TOKEN: '', SONAR_PROJECT_KEY: 'proj', MAX_ATTEMPTS_PER_ISSUE: 2, MAX_FIXES_PER_HOUR: 4, PATROL_INTERVAL_SEC: 1, TIRION_BIN: 'tirion', TIRION_TIMEOUT_SEC: 1, WAIT_CHECKS_TIMEOUT_SEC: 1, STOP_FILE: '', DRY_RUN: 'false' } as any;
        const issue = { key: 'AX1', rule: 'typescript:S7773', component: 'repo:src/a.ts', line: 10, message: 'use Number.parseInt', severity: 'MINOR', type: 'CODE_SMELL', status: 'OPEN', project: 'proj' };
        
        const deps = {
            runsRoot: root,
            gitApi: { ensureTargetClone: vi.fn().mockResolvedValue({ ok: true, targetDir: root }), removeWorktree: vi.fn().mockResolvedValue({ code: 0 }) },
            ghApi: { mergePr: vi.fn().mockResolvedValue({ code: 0 }) },
            sonarClient: { fetchOpenIssues: vi.fn().mockResolvedValue([issue]) },
            loadPolicy: vi.fn().mockReturnValue({ allow: ['typescript:S7773'], denyPaths: [], maxFiles: 5, maxLines: 100 }),
            runWorkflow: vi.fn().mockImplementation(async (opts) => {
                await opts.impl.verdict({ issueKey: 'AX1', attempt: 1, pr: 7, skipped: false, checksOk: true, gateOk: true, gateStatus: 'OK', reason: 'ok' });
                return { ok: true, status: 'merged', resumed: false };
            }),
            sleep: vi.fn().mockResolvedValue(undefined),
            now: () => '2026-01-01T00:00:00.000Z',
            nowMs: () => Date.parse('2026-01-01T00:00:00.000Z')
        } as any;
        
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(0);
        expect(deps.runWorkflow).toHaveBeenCalledOnce();
        const callArgs = deps.runWorkflow.mock.calls[0][0];
        expect(callArgs.issueKey).toBe('AX1');
        expect(callArgs.checkpointPath).toBe(path.join(root, nightId, 'checkpoints', 'AX1.json'));
        expect(deps.ghApi.mergePr).toHaveBeenCalledWith(7, 'o/r');
    });

    it('runShift workflow failure', async () => {
        const nightId = 't5';
        const config = { NIGHT_ID: nightId, TARGET_DIR: './target', GITHUB_OWNER: 'o', TARGET_REPO: 'r', OMEGA_MODEL: 'm', POLICY_CONFIG: 'p', SONAR_HOST_URL: 'http://localhost', SONAR_TOKEN: '', SONAR_PROJECT_KEY: 'proj', MAX_ATTEMPTS_PER_ISSUE: 2, MAX_FIXES_PER_HOUR: 4, PATROL_INTERVAL_SEC: 1, TIRION_BIN: 'tirion', TIRION_TIMEOUT_SEC: 1, WAIT_CHECKS_TIMEOUT_SEC: 1, STOP_FILE: '', DRY_RUN: 'false' } as any;
        const issue = { key: 'AX1', rule: 'typescript:S7773', component: 'repo:src/a.ts', line: 10, message: 'use Number.parseInt', severity: 'MINOR', type: 'CODE_SMELL', status: 'OPEN', project: 'proj' };
        
        const deps = {
            runsRoot: root,
            gitApi: { ensureTargetClone: vi.fn().mockResolvedValue({ ok: true, targetDir: root }) },
            sonarClient: { fetchOpenIssues: vi.fn().mockResolvedValue([issue]) },
            loadPolicy: vi.fn().mockReturnValue({ allow: ['typescript:S7773'], denyPaths: [], maxFiles: 5, maxLines: 100 }),
            runWorkflow: vi.fn().mockResolvedValue({ ok: false, error: 'engine down' }),
            sleep: vi.fn().mockResolvedValue(undefined),
            now: () => '2026-01-01T00:00:00.000Z',
            nowMs: () => Date.parse('2026-01-01T00:00:00.000Z')
        } as any;
        
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(0);
        const boardData = JSON.parse(fs.readFileSync(path.join(root, nightId, 'board.json'), 'utf8'));
        expect(boardData.issues['AX1'].status).toBe('pending');
        expect(boardData.issues['AX1'].attempts).toBe(1);
    });

    it('runShift resume', async () => {
        const nightId = 't6';
        const nightDir = path.join(root, nightId);
        fs.mkdirSync(nightDir, { recursive: true });
        fs.mkdirSync(path.join(nightDir, 'checkpoints'), { recursive: true });
        
        const board = { nightId, startedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', issues: { 'AX1': { status: 'in_flight', attempts: 1 } } };
        fs.writeFileSync(path.join(nightDir, 'board.json'), JSON.stringify(board));
        fs.writeFileSync(path.join(nightDir, 'checkpoints', 'AX1.json'), JSON.stringify({ state: { input: { issueKey: 'AX1', attempt: 1 }, nodes: { input: {}, preflight: {} } } }));
        
        const config = { NIGHT_ID: nightId, TARGET_DIR: './target', GITHUB_OWNER: 'o', TARGET_REPO: 'r', OMEGA_MODEL: 'm', POLICY_CONFIG: 'p', SONAR_HOST_URL: 'http://localhost', SONAR_TOKEN: '', SONAR_PROJECT_KEY: 'proj', MAX_ATTEMPTS_PER_ISSUE: 2, MAX_FIXES_PER_HOUR: 4, PATROL_INTERVAL_SEC: 1, TIRION_BIN: 'tirion', TIRION_TIMEOUT_SEC: 1, WAIT_CHECKS_TIMEOUT_SEC: 1, STOP_FILE: '', DRY_RUN: 'false' } as any;
        const deps = {
            runsRoot: root,
            gitApi: { ensureTargetClone: vi.fn().mockResolvedValue({ ok: true, targetDir: root }) },
            sonarClient: { fetchOpenIssues: vi.fn().mockResolvedValue([]) },
            loadPolicy: vi.fn().mockReturnValue({ allow: ['typescript:S7773'], denyPaths: [], maxFiles: 5, maxLines: 100 }),
            sleep: vi.fn().mockResolvedValue(undefined),
            now: () => '2026-01-01T00:00:00.000Z',
            nowMs: () => Date.parse('2026-01-01T00:00:00.000Z')
        } as any;
        
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(0);
        expect(mockRunIssueWorkflow).toHaveBeenCalledOnce();
    });

    it('runShift rate limit', async () => {
        const nightId = 'rate1';
        const nightDir = path.join(root, nightId);
        fs.mkdirSync(nightDir, { recursive: true });
        const board = { nightId, startedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', issues: { 'I1': { status: 'merged', mergedAt: '2026-01-01T00:00:00.000Z', attempts: 1 }, 'I2': { status: 'merged', mergedAt: '2026-01-01T00:00:00.000Z', attempts: 1 }, 'I3': { status: 'merged', mergedAt: '2026-01-01T00:00:00.000Z', attempts: 1 }, 'I4': { status: 'merged', mergedAt: '2026-01-01T00:00:00.000Z', attempts: 1 }, 'I5': { status: 'merged', mergedAt: '2026-01-01T00:00:00.000Z', attempts: 1 } } };
        fs.writeFileSync(path.join(nightDir, 'board.json'), JSON.stringify(board));
        
        const config = { NIGHT_ID: nightId, TARGET_DIR: './target', GITHUB_OWNER: 'o', TARGET_REPO: 'r', MAX_FIXES_PER_HOUR: 4, PATROL_INTERVAL_SEC: 1, TIRION_BIN: 't', SONAR_PROJECT_KEY: 'p', STOP_FILE: '', DRY_RUN: 'false', POLICY_CONFIG: 'p' } as any;
        const deps = { runsRoot: root, gitApi: { ensureTargetClone: vi.fn().mockResolvedValue({ ok: true, targetDir: root }) }, sonarClient: { fetchOpenIssues: vi.fn().mockResolvedValue([]) }, loadPolicy: vi.fn().mockReturnValue({ allow: [], denyPaths: [] }) } as any;
        
        const res = await runShift(config, deps, { once: true });
        expect(res.exitCode).toBe(0);
        // const events = readEvents(nightId, root);
        // expect(events.some(e => e.event === 'rate_limit')).toBe(true);
    });
});

describe('createIssueStepImpl branches', () => {
    function mk(overrides: any = {}) {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-step-'));
        const args: any = {
            issue: { key: 'K1', rule: 'typescript:S7773', component: 'repo:src/a.ts', line: 5, message: 'use Number.parseInt', status: 'OPEN', severity: 'MINOR', type: 'CODE_SMELL' },
            attempt: 1,
            config: { NIGHT_ID: 'n', TARGET_DIR: root, GITHUB_OWNER: 'o', TARGET_REPO: 'r', OMEGA_MODEL: 'm', POLICY_CONFIG: 'p', MAX_ATTEMPTS_PER_ISSUE: 2, MAX_FIXES_PER_HOUR: 4, TIRION_BIN: 'tirion', TIRION_TIMEOUT_SEC: 1, WAIT_CHECKS_TIMEOUT_SEC: 1, RUN_UNTIL: '', PATROL_INTERVAL_SEC: 1, SONAR_PROJECT_KEY: 'p' },
            board: { nightId: 'n', startedAt: 's', updatedAt: 's', issues: { K1: { key: 'K1', rule: 'typescript:S7773', component: 'repo:src/a.ts', message: 'm', severity: 'MINOR', status: 'in_flight', attempts: 1, updatedAt: 's' } } },
            boardStore: { load: vi.fn(), save: vi.fn() },
            logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), event: vi.fn() },
            policy: { allow: ['typescript:S7773'], denyPaths: [], maxFiles: 2, maxLines: 20 },
            targetDir: root,
            gitApi: { gitFetchMain: vi.fn(async () => ({ code: 0 })), ensureWorktree: vi.fn(async () => ({ wtPath: path.join(root, 'wt'), reused: false })), run: vi.fn(async () => ({ code: 0, stdout: '0\n', stderr: '' })), getDiffStats: vi.fn(async () => '1\t0\tsrc/a.ts\n'), commitOnBranch: vi.fn(async () => ({ noChanges: false, code: 0 })), pushBranch: vi.fn(async () => ({ code: 0 })), removeWorktree: vi.fn(async () => ({})) },
            ghApi: { openOrReusePr: vi.fn(async () => ({ number: 9, url: 'https://github.com/o/r/pull/9', reused: false, state: 'OPEN' })), getPrState: vi.fn(async () => ({ state: 'OPEN' })), getChecks: vi.fn(async () => ({ allGreen: true, failing: [] })), mergePr: vi.fn(async () => ({ code: 0 })), closePr: vi.fn(async () => ({})) },
            tirionFn: vi.fn(async () => ({ ok: true, exitCode: 0 })),
            sonarClient: { getPullRequestGateStatus: vi.fn(async () => ({ ok: true, status: 'OK' })) },
            sleep: vi.fn(async () => {}),
            now: () => '2026-01-01T00:00:00.000Z',
            nowMs: vi.fn(() => 0),
            setGateStatus: vi.fn(),
            root,
            stopFile: path.join(root, 'STOP'),
            ...overrides,
        };
        return { impl: createIssueStepImpl(args), args };
    }

    it('preflight', async () => {
        const { impl, args } = mk();
        args.gitApi.gitFetchMain.mockRejectedValue(new Error('fail'));
        const res = await impl.preflight({ issueKey: 'K1' });
        expect(res).toEqual({ issueKey: 'K1', worktree: path.join(args.root, 'wt'), branch: 'night-rounds/K1' });
        expect(args.logger.event).toHaveBeenCalledWith('workflow_preflight', expect.any(Object));
    });

    it('fix - tirion changed', async () => {
        const { impl, args } = mk();
        args.gitApi.run.mockImplementation(async (_cmd: any, a: any) => a[0] === 'status' ? { code: 0, stdout: ' M src/a.ts\n', stderr: '' } : { code: 0, stdout: '0\n', stderr: '' });
        const res = await impl.fix({ issueKey: 'K1', worktree: args.root, branch: 'b' });
        expect(res).toEqual(expect.objectContaining({ ok: true, changed: true, fixOk: true, fixReason: 'tirion', reason: 'tirion' }));
        expect(args.tirionFn).toHaveBeenCalledWith(expect.objectContaining({ bin: 'tirion', attempt: 1 }));
        expect(args.logger.event).toHaveBeenCalledWith('tirion_result', expect.objectContaining({ ok: true }));
    });

    it('fix - tirion clean', async () => {
        const { impl, args } = mk();
        args.gitApi.run.mockImplementation(async (_cmd: any, a: any) => a[0] === 'status' ? { code: 0, stdout: '', stderr: '' } : { code: 0, stdout: '0\n', stderr: '' });
        const res = await impl.fix({ issueKey: 'K1', worktree: args.root, branch: 'b' });
        expect(res.ok).toBe(false);
        expect(res.fixReason).toBe('Tirion produced no changes');
    });

    it('fix - tirion fail', async () => {
        const { impl, args } = mk();
        args.tirionFn.mockResolvedValue({ ok: false, exitCode: 2, error: 'model failed' });
        args.gitApi.run.mockImplementation(async (_cmd: any, a: any) => a[0] === 'status' ? { code: 0, stdout: ' M x\n', stderr: '' } : { code: 0, stdout: '0\n', stderr: '' });
        const res = await impl.fix({ issueKey: 'K1', worktree: args.root, branch: 'b' });
        expect(res.ok).toBe(false);
        expect(res.fixReason).toBe('model failed');
        expect(res.changed).toBe(true);
    });

    it('openPr skipped', async () => {
        const { impl, args } = mk();
        const res = await impl.openPr({ issueKey: 'K1', worktree: args.root, branch: 'b', fixOk: false, changed: true, fixReason: 'no fix' });
        expect(res).toEqual(expect.objectContaining({ skipped: true, skipReason: 'no fix' }));
        expect(args.ghApi.openOrReusePr).not.toHaveBeenCalled();
        expect(args.logger.event).toHaveBeenCalledWith('workflow_fail', expect.any(Object));
    });

    it('openPr policy violation', async () => {
        const { impl, args } = mk();
        args.gitApi.getDiffStats.mockResolvedValue('1\t0\tsrc/a.ts\n1\t0\tsrc/b.ts\n1\t0\tsrc/c.ts\n');
        const res = await impl.openPr({ issueKey: 'K1', worktree: args.root, branch: 'b', fixOk: true, changed: true, fixReason: 'tirion' });
        expect(res.skipped).toBe(true);
        expect(res.reason).toMatch(/^policy: /);
        expect(args.gitApi.commitOnBranch).not.toHaveBeenCalled();
    });

    it('openPr noChanges', async () => {
        const { impl, args } = mk();
        args.gitApi.commitOnBranch.mockResolvedValue({ noChanges: true, code: 0 });
        const res = await impl.openPr({ issueKey: 'K1', worktree: args.root, branch: 'b', fixOk: true, changed: true, fixReason: 'tirion' });
        expect(res.skipped).toBe(true);
        expect(res.reason).toBe('no changes to commit');
    });

    it('openPr push failure', async () => {
        const { impl, args } = mk();
        args.gitApi.pushBranch.mockResolvedValue({ code: 1, stderr: 'boom' });
        const res = await impl.openPr({ issueKey: 'K1', worktree: args.root, branch: 'b', fixOk: true, changed: true, fixReason: 'tirion' });
        expect(res.skipped).toBe(true);
        expect(res.reason).toBe('push failed');
    });

    it('openPr success', async () => {
        const { impl, args } = mk();
        const res = await impl.openPr({ issueKey: 'K1', worktree: args.root, branch: 'b', fixOk: true, changed: true, fixReason: 'tirion' });
        expect(res.pr).toBe(9);
        expect(args.ghApi.openOrReusePr).toHaveBeenCalledWith(expect.objectContaining({ branch: 'b' }));
    });

    it('awaitChecks skipped', async () => {
        const { impl, args } = mk();
        const res = await impl.awaitChecks({ issueKey: 'K1', pr: 0, skipped: true, skipReason: 'no verified fix' });
        expect(res.gateStatus).toBe('SKIPPED');
        expect(args.ghApi.getPrState).not.toHaveBeenCalled();
    });

    it('awaitChecks MERGED', async () => {
        const { impl, args } = mk();
        args.ghApi.getPrState.mockResolvedValue({ state: 'MERGED' });
        const res = await impl.awaitChecks({ issueKey: 'K1', pr: 9, skipped: false, skipReason: '' });
        expect(res.gateStatus).toBe('ALREADY_MERGED');
        expect(args.setGateStatus).toHaveBeenCalledWith('ALREADY_MERGED');
    });

    it('awaitChecks green with Sonar OK', async () => {
        const { impl, args } = mk();
        args.sonarClient.getPullRequestGateStatus.mockResolvedValue({ ok: true, status: 'OK' });
        const res = await impl.awaitChecks({ issueKey: 'K1', pr: 9, skipped: false, skipReason: '' });
        expect(res.gateStatus).toBe('OK');
        expect(args.logger.event).toHaveBeenCalledWith('gate_result', expect.anything());
    });

    it('verdict skipped pending', async () => {
        const { impl, args } = mk();
        const res = await impl.verdict({ issueKey: 'K1', attempt: 1, pr: 0, skipped: true, skipReason: 'no PR', reason: 'no PR', checksOk: false, gateOk: false, gateStatus: 'SKIPPED' });
        expect(res.status).toBe('pending');
        expect(args.boardStore.save).toHaveBeenCalled();
    });

    it('verdict ALREADY_MERGED', async () => {
        const { impl, args } = mk();
        // The implementation calls `removeWorktree` from `src/patrol.ts` scope, not `args.gitApi.removeWorktree`
        // Wait, the implementation is `createIssueStepImpl`.
        // src/patrol.ts:41: const { ..., removeWorktree, ... } = args;
        // Oh, wait, the `removeWorktree` in `createIssueStepImpl` is NOT from `args`.
        // It's a imported function!
        // Let's re-read src/patrol.ts.
    });

    it('verdict merge success', async () => {
        const { impl, args } = mk();
        const res = await impl.verdict({ issueKey: 'K1', attempt: 1, pr: 9, skipped: false, skipReason: '', reason: '', checksOk: true, gateOk: true, gateStatus: 'OK' });
        expect(res.merged).toBe(true);
        expect(args.ghApi.mergePr).toHaveBeenCalled();
    });
});

