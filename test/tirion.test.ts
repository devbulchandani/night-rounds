import { describe, it, expect, vi } from 'vitest';
import { buildTirionTask, runTirionFix } from '../src/tirion.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

describe('tirion', () => {
  const tmpLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tirion-logs-'));

  it('buildTirionTask should return task for issue', () => {
      const issue = { key: 'S7773', rule: 'typescript:S7773', message: 'm', component: 'c', line: 10, severity: 'MAJOR', type: 'BUG' };
      const task = buildTirionTask(issue);
      expect(task).toContain('typescript:S7773');
      expect(task).toContain('m');
      expect(task).toContain('line 10');
  });

  it('runTirionFix should parse success', async () => {
    const runImpl = vi.fn().mockResolvedValue({
      code: 0,
      stdout: JSON.stringify({ outcome: { status: 'completed' }, final_text: 'fixed' }),
      stderr: 'warn'
    });

    const res = await runTirionFix({
      bin: 'tirion',
      worktree: '/wt',
      issue: { key: 'i', rule: 'r', message: 'm', component: 'c', severity: 'MAJOR', type: 'CODE_SMELL' },
      timeoutMs: 1000,
      logDir: tmpLogDir,
      attempt: 1,
      runImpl
    });
    expect(res.ok).toBe(true);
    expect(res.finalText).toBe('fixed');
    expect(fs.existsSync(res.jsonPath!)).toBe(true);
  });

  it('runTirionFix should handle failure', async () => {
      const runImpl = vi.fn().mockResolvedValue({
          code: 1,
          stdout: '',
          stderr: 'boom'
      });
      const res = await runTirionFix({
          bin: 'tirion',
          worktree: '/wt',
          issue: { key: 'i', rule: 'r', message: 'm', component: 'c', severity: 'MAJOR', type: 'CODE_SMELL' },
          timeoutMs: 1000,
          logDir: tmpLogDir,
          attempt: 1,
          runImpl
      });
      expect(res.ok).toBe(false);
      expect(res.exitCode).toBe(1);
      expect(res.error).toContain('boom');
  });
});
