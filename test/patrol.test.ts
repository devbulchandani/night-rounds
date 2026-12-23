import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runShift, createIssueStepImpl, scoutNextIssue, shouldStop } from '../src/patrol.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

describe('patrol', () => {
    let root: string;
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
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
});
