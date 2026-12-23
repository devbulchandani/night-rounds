import { describe, it, expect, vi } from 'vitest';
import { runShift } from '../src/patrol.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

describe('patrol', () => {
    it('runShift heartbeat', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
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
    }, 30000);
});
