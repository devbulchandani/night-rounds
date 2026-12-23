import { describe, it, expect } from 'vitest';
import { isEligible, checkDiff } from '../src/policy.js';

describe('policy', () => {
    it('should be eligible for code smell minor', () => {
        const issue = { key: '1', rule: 'typescript:S1128', component: 'src/file.ts', message: 'msg', severity: 'MINOR' as const, type: 'CODE_SMELL' as const };
        const policy = { allow: ['typescript:S1128'], denyPaths: [], maxFiles: 5, maxLines: 200 };
        expect(isEligible(issue, policy)).toBe(true);
    });

    it('should not be eligible for bug', () => {
        const issue = { key: '1', rule: 'typescript:S1128', component: 'src/file.ts', message: 'msg', severity: 'MINOR' as const, type: 'BUG' as const };
        const policy = { allow: ['typescript:S1128'], denyPaths: [], maxFiles: 5, maxLines: 200 };
        expect(isEligible(issue, policy)).toBe(false);
    });

    it('should check diff correctly', () => {
        const diff = { files: [{ path: 'src/file.ts', added: 10, deleted: 0 }] };
        const policy = { allow: [], denyPaths: [], maxFiles: 5, maxLines: 200 };
        expect(checkDiff(diff as any, policy).ok).toBe(true);
    });
});
