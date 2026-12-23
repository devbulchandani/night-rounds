import { describe, it, expect, vi } from 'vitest';
import { createSonarClient } from '../src/sonar.js';

describe('sonar.test.ts', () => {
  it('fetchOpenIssues', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        issues: [{ key: '1', rule: 'rule1', component: 'src/a.ts', message: 'm', severity: 'MINOR', type: 'CODE_SMELL', status: 'OPEN' }]
      })
    });
    const client = createSonarClient({ hostUrl: 'http://h', token: 't', projectKey: 'p', fetchImpl: fakeFetch as any });
    const issues = await client.fetchOpenIssues();
    expect(issues[0].key).toBe('1');
    expect(fakeFetch).toHaveBeenCalledWith(expect.stringContaining('componentKeys=p'), expect.anything());
  });

  it('fetchOpenIssues error', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: false, status: 500, statusText: 'Err' });
    const client = createSonarClient({ hostUrl: 'http://h', token: 't', projectKey: 'p', fetchImpl: fakeFetch as any });
    await expect(client.fetchOpenIssues()).rejects.toThrow(/Sonar API error: 500/);
  });

  it('getPullRequestGateStatus', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ projectStatus: { status: 'OK' } })
    });
    const client = createSonarClient({ hostUrl: 'http://h', token: 't', projectKey: 'p', fetchImpl: fakeFetch as any });
    const res = await client.getPullRequestGateStatus(42);
    expect(res.ok).toBe(true);
    expect(res.status).toBe('OK');
  });

  it('getPullRequestGateStatus error', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    const client = createSonarClient({ hostUrl: 'http://h', token: 't', projectKey: 'p', fetchImpl: fakeFetch as any });
    const res = await client.getPullRequestGateStatus(42);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('500');
  });
});
