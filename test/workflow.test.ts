import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { createIssueWorkflow, runIssueWorkflow, lastFinishedNode } from '../src/workflow.js';

describe('workflow', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-wf-'));
  const checkpointPath = path.join(tmpDir, 'checkpoint.json');

  it('createIssueWorkflow should define tools', () => {
    const impl = {
      preflight: vi.fn(),
      fix: vi.fn(),
      openPr: vi.fn(),
      awaitChecks: vi.fn(),
      verdict: vi.fn(),
    };
    const { tools } = createIssueWorkflow(impl);
    expect(tools.length).toBe(5);
    expect(tools.map(t => t.name)).toEqual(['preflight', 'fix', 'open_pr', 'await_checks', 'verdict']);
  });

  it('createIssueWorkflow should handle input properly', async () => {
    const impl = {
      preflight: vi.fn(),
      fix: vi.fn(),
      openPr: vi.fn(),
      awaitChecks: vi.fn(),
      verdict: vi.fn(),
    };
    const { tools } = createIssueWorkflow(impl);
    const fixTool = tools.find(t => t.name === 'fix');
    
    await fixTool.execute({ issueKey: 123, worktree: 'wt', branch: 'br' });
    expect(impl.fix).toHaveBeenCalledWith({ issueKey: '123', worktree: 'wt', branch: 'br' });
  });

  it('lastFinishedNode should return none for empty/invalid checkpoint', () => {
      expect(lastFinishedNode(null)).toBe('none');
      expect(lastFinishedNode({})).toBe('none');
      expect(lastFinishedNode({ state: { nodes: {} } })).toBe('none');
  });

  it('should run a successful workflow', async () => {
      const impl = {
          preflight: vi.fn().mockResolvedValue({ worktree: '/tmp/wt', branch: 'night-rounds/k1', ok: true }),
          fix: vi.fn().mockResolvedValue({ ok: true, changed: true, reason: 'fixed', worktree: '/tmp/wt', branch: 'night-rounds/k1', fixOk: true, fixReason: 'fixed' }),
          openPr: vi.fn().mockResolvedValue({ pr: 42, url: 'https://github.com/o/r/pull/42', skipped: false, reason: '', skipReason: '' }),
          awaitChecks: vi.fn().mockResolvedValue({ checksOk: true, gateOk: true, gateStatus: 'OK', reason: '', pr: 42, skipped: false, skipReason: '' }),
          verdict: vi.fn().mockResolvedValue({ merged: true, status: 'merged', reason: '' })
      };

      const res = await runIssueWorkflow({ issueKey: 'k1', attempt: 1, impl, checkpointPath, model: 'gemini:gemini-2.5-flash' });
      
      expect(res.ok).toBe(true);
      expect(res.status).toBe('succeeded');
      expect(res.resumed).toBe(false);
      expect(impl.preflight).toHaveBeenCalledTimes(1);
      
      expect(fs.existsSync(checkpointPath)).toBe(true);
  });

  it('should crash and resume', async () => {
      const checkpointPath2 = path.join(tmpDir, 'checkpoint2.json');
      
      const impl1 = {
          preflight: vi.fn().mockResolvedValue({ worktree: '/tmp/wt', branch: 'night-rounds/k1', ok: true }),
          fix: vi.fn().mockRejectedValue(new Error('boom')),
          openPr: vi.fn(),
          awaitChecks: vi.fn(),
          verdict: vi.fn()
      };

      await runIssueWorkflow({ issueKey: 'k1', attempt: 1, impl: impl1, checkpointPath: checkpointPath2, model: 'gemini:gemini-2.5-flash' });

      const impl2 = {
          preflight: vi.fn().mockResolvedValue({ worktree: '/tmp/wt', branch: 'night-rounds/k1', ok: true }),
          fix: vi.fn().mockResolvedValue({ ok: true, changed: true, reason: 'fixed', worktree: '/tmp/wt', branch: 'night-rounds/k1', fixOk: true, fixReason: 'fixed' }),
          openPr: vi.fn().mockResolvedValue({ pr: 42, url: 'https://github.com/o/r/pull/42', skipped: false, reason: '', skipReason: '' }),
          awaitChecks: vi.fn().mockResolvedValue({ checksOk: true, gateOk: true, gateStatus: 'OK', reason: '', pr: 42, skipped: false, skipReason: '' }),
          verdict: vi.fn().mockResolvedValue({ merged: true, status: 'merged', reason: '' })
      };
      
      const res2 = await runIssueWorkflow({ 
          issueKey: 'k1', 
          attempt: 1, 
          impl: impl2, 
          checkpointPath: checkpointPath2, 
          model: 'gemini:gemini-2.5-flash'
      });

      expect(res2.ok).toBe(true);
      expect(res2.resumed).toBe(true);
      expect(impl2.preflight).toHaveBeenCalledTimes(0);
      expect(impl2.fix).toHaveBeenCalledTimes(1);
  });
});
