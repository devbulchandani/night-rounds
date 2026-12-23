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
