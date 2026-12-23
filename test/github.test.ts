import { describe, it, expect, vi } from 'vitest';
import { openOrReusePr, getPrState, getChecks, mergePr, closePr } from '../src/github.js';

describe('github', () => {
  it('openOrReusePr should reuse open PR', async () => {
    const runImpl = vi.fn().mockResolvedValue({
      code: 0,
      stdout: JSON.stringify([{ number: 123, url: 'http://pr', state: 'OPEN' }]),
      stderr: ''
    });
    const res = await openOrReusePr({ repo: 'r', branch: 'b', title: 't', body: 'b' }, runImpl);
    expect(res.reused).toBe(true);
    expect(res.number).toBe(123);
  });

  it('openOrReusePr should create new PR if none exists', async () => {
    const runImpl = vi.fn()
        .mockResolvedValueOnce({ code: 0, stdout: '[]', stderr: '' }) // List
        .mockResolvedValueOnce({ code: 0, stdout: 'https://github.com/o/r/pull/77', stderr: '' }); // Create
    
    const res = await openOrReusePr({ repo: 'o/r', branch: 'branch', title: 't', body: 'b' }, runImpl);
    expect(res.reused).toBe(false);
    expect(res.number).toBe(77);
  });

  it('getPrState should return state', async () => {
    const runImpl = vi.fn().mockResolvedValue({
        code: 0,
        stdout: JSON.stringify({state:'OPEN',url:'u',mergeable:'MERGEABLE'}),
        stderr: ''
    });
    const res = await getPrState(1, 'o/r', runImpl);
    expect(res.state).toBe('OPEN');
  });

  it('getChecks should handle all passing', async () => {
    const runImpl = vi.fn().mockResolvedValue({
      code: 0,
      stdout: JSON.stringify([{ name: 'test', state: 'SUCCESS', bucket: 'pass' }]),
      stderr: ''
    });
    const res = await getChecks(123, 'o/r', runImpl);
    expect(res.allGreen).toBe(true);
  });

  it('getChecks should handle pending', async () => {
    const runImpl = vi.fn().mockResolvedValue({
      code: 8,
      stdout: JSON.stringify([{name:'ci',state:'IN_PROGRESS',bucket:'pending'}]),
      stderr: ''
    });
    const res = await getChecks(123, 'o/r', runImpl);
    expect(res.allGreen).toBe(false);
    expect(res.pending).toBe(true);
  });

  it('mergePr should call merge command', async () => {
      const runImpl = vi.fn().mockResolvedValue({ code: 0, stdout: '', stderr: '' });
      await mergePr(42, 'o/r', runImpl);
      expect(runImpl).toHaveBeenCalledWith('gh', expect.arrayContaining(['pr','merge','42','--repo','o/r','--squash','--delete-branch']));
  });

  it('closePr should call close command', async () => {
      const runImpl = vi.fn().mockResolvedValue({ code: 0, stdout: '', stderr: '' });
      await closePr(42, 'o/r', 'reason', runImpl);
      expect(runImpl).toHaveBeenCalledWith('gh', expect.arrayContaining(['pr','close','42','--repo','o/r','--comment','reason']));
  });
});
