import { describe, it, expect } from 'vitest';
import { isEligible, checkDiff, parseUnifiedDiff, parseNumstat, summarizeExcluded } from '../src/policy.js';

describe('policy-extra.test.ts', () => {
  it('isEligible checks', () => {
    const policy = { allow: ['rule1'], denyPaths: ['denied/'], maxFiles: 10, maxLines: 100 };
    const issue = { key: '1', rule: 'rule1', component: 'src/main.ts', message: 'm', severity: 'MINOR', type: 'CODE_SMELL' };
    expect(isEligible(issue as any, policy)).toBe(true);

    const badIssue = { ...issue, type: 'BUG' };
    expect(isEligible(badIssue as any, policy)).toBe(false);
  });

  it('checkDiff constraints', () => {
    const policy = { allow: [], denyPaths: ['denied/'], maxFiles: 2, maxLines: 10 };
    const diff = { files: [{ path: 'src/a.ts', added: 5, deleted: 0 }] };
    expect(checkDiff(diff as any, policy).ok).toBe(true);

    const badDiff = { files: [{ path: 'denied/a.ts', added: 1, deleted: 0 }] };
    expect(checkDiff(badDiff as any, policy).ok).toBe(false);
  });

  it('parseUnifiedDiff', () => {
    const diffText = `diff --git a/a.ts b/a.ts
+++ b/a.ts
@@ -1 +1 @@
+added
-deleted`;
    const stat = parseUnifiedDiff(diffText);
    expect(stat.files[0].path).toBe('a.ts');
    expect(stat.files[0].added).toBe(1);
    expect(stat.files[0].deleted).toBe(1);
  });

  it('isEligible complex', () => {
    const policy = { allow: ['rule1'], denyPaths: ['denied/'], maxFiles: 10, maxLines: 100 };
    expect(isEligible({ type: 'BUG', rule: 'rule1', component: 'src/x.ts', severity: 'MAJOR' } as any, policy)).toBe(false);
    expect(isEligible({ type: 'CODE_SMELL', rule: 'rule2', component: 'src/x.ts', severity: 'MAJOR' } as any, policy)).toBe(false);
    expect(isEligible({ type: 'CODE_SMELL', rule: 'rule1', component: 'denied/x.ts', severity: 'MAJOR' } as any, policy)).toBe(false);
  });

  it('summarizeExcluded', () => {
    const policy = { allow: ['rule1'], denyPaths: [], maxFiles: 10, maxLines: 100 };
    const issues = [
      { rule: 'rule2', type: 'CODE_SMELL', component: 'x', severity: 'MAJOR' },
      { rule: 'rule3', type: 'CODE_SMELL', component: 'x', severity: 'MAJOR' }
    ];
    const sum = summarizeExcluded(issues as any, policy);
    expect(sum).toEqual({ rule2: 1, rule3: 1 });
  });

  it('checkDiff sensitive files', () => {
    const policy = { allow: [], denyPaths: [], maxFiles: 10, maxLines: 100 };
    const sensitive = ['package-lock.json', 'tsconfig.json', '.env'];
    for (const file of sensitive) {
      expect(checkDiff({ files: [{ path: file, added: 1, deleted: 0 }] } as any, policy).ok).toBe(false);
    }
  });

  it('parseNumstat', () => {
    const text = `3\t1\tsrc/a.ts
-\t-\tassets/logo.png`;
    const stat = parseNumstat(text);
    expect(stat.files[0]).toEqual({ path: 'src/a.ts', added: 3, deleted: 1, binary: false });
    expect(stat.files[1]).toEqual({ path: 'assets/logo.png', added: 0, deleted: 0, binary: true });
  });
});

