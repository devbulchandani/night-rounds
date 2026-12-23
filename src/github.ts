import { run as defaultRun } from './git.js';

export interface GithubCheck {
  name: string;
  state: string;
  bucket: string;
}

export interface ChecksResult {
  allGreen: boolean;
  pending: boolean;
  failing: string[];
  raw: any[];
}

export async function openOrReusePr(
  opts: {
    repo: string;
    branch: string;
    title: string;
    body: string;
    base?: string;
  },
  runImpl = defaultRun
) {
  const { repo, branch, title, body, base = 'main' } = opts;

  // List PRs for the branch in all states via gh pr list --head <branch> --state all
  const listRes = await runImpl('gh', [
    'pr', 'list',
    '--head', branch,
    '--state', 'all',
    '--json', 'number,url,state',
    '--repo', repo
  ]);

  if (listRes.code === 0 && listRes.stdout.trim()) {
    try {
      const prs = JSON.parse(listRes.stdout);
      // Check for OPEN or MERGED
      for (const pr of prs) {
        if (pr.state === 'OPEN') {
          return { number: pr.number, url: pr.url, reused: true, state: 'OPEN' };
        }
      }
      for (const pr of prs) {
        if (pr.state === 'MERGED') {
          return { number: pr.number, url: pr.url, reused: true, state: 'MERGED' };
        }
      }
    } catch {}
  }

  // Create PR
  const createRes = await runImpl('gh', [
    'pr', 'create',
    '--head', branch,
    '--base', base,
    '--title', title,
    '--body', body,
    '--repo', repo
  ]);

  if (createRes.code !== 0) {
    throw new Error(`Failed to create PR: ${createRes.stderr || createRes.stdout}`);
  }

  const url = createRes.stdout.trim();
  const numMatch = url.match(/\/pull\/(\d+)$/);
  const number = numMatch ? Number.parseInt(numMatch[1], 10) : 0;

  return { number, url, reused: false, state: 'OPEN' };
}

export async function getPrState(prNumber: number, repo: string, runImpl = defaultRun): Promise<{ state: string; url?: string; mergeable?: string }> {
  const res = await runImpl('gh', [
    'pr', 'view', String(prNumber),
    '--repo', repo,
    '--json', 'state,url,mergeable'
  ]);
  if (res.code !== 0 || !res.stdout.trim()) {
    return { state: 'UNKNOWN' };
  }
  try {
    const data = JSON.parse(res.stdout);
    return {
      state: data.state || 'UNKNOWN',
      url: data.url,
      mergeable: data.mergeable,
    };
  } catch {
    return { state: 'UNKNOWN' };
  }
}

export async function getChecks(prNumber: number, repo: string, runImpl = defaultRun): Promise<ChecksResult> {
  const res = await runImpl('gh', [
    'pr', 'checks', String(prNumber),
    '--repo', repo,
    '--json', 'name,state,bucket'
  ]);

  let checks: GithubCheck[] = [];
  try {
    if (res.stdout.trim()) {
      checks = JSON.parse(res.stdout);
    }
  } catch {
    return { allGreen: false, pending: true, failing: [], raw: [] };
  }

  if (!Array.isArray(checks) || checks.length === 0) {
    return { allGreen: false, pending: true, failing: [], raw: [] };
  }

  // Bucket values: pass, fail, pending, skipping, cancel
  // Treat pass + skipping as ok; fail / cancel as failing; pending as pending
  // Require at least one pass and at least one check for allGreen.
  let hasPass = false;
  const failing: string[] = [];
  let pending = false;

  for (const c of checks) {
    const bucket = (c.bucket || '').toLowerCase();
    const state = (c.state || '').toUpperCase();

    if (bucket === 'pass' || state === 'SUCCESS' || state === 'PASSED') {
      hasPass = true;
    } else if (bucket === 'skipping' || state === 'SKIPPED' || state === 'NEUTRAL') {
      // ignored
    } else if (bucket === 'fail' || bucket === 'cancel' || state === 'FAILURE' || state === 'ERROR' || state === 'CANCELLED' || state === 'TIMED_OUT') {
      failing.push(c.name || 'unknown');
    } else if (bucket === 'pending' || ['PENDING', 'QUEUED', 'IN_PROGRESS', 'EXPECTED'].includes(state)) {
      pending = true;
    } else {
      // default unrecognized as pending or failing? Treat unknown as pending if non-terminal, or failing if error.
      pending = true;
    }
  }

  const allGreen = !pending && failing.length === 0 && hasPass;

  return { allGreen, pending, failing, raw: checks };
}

export async function mergePr(prNumber: number, repo: string, runImpl = defaultRun) {
  return runImpl('gh', [
    'pr', 'merge', String(prNumber),
    '--repo', repo,
    '--squash',
    '--delete-branch'
  ]);
}

export async function closePr(prNumber: number, repo: string, comment: string, runImpl = defaultRun) {
  return runImpl('gh', [
    'pr', 'close', String(prNumber),
    '--repo', repo,
    '--comment', comment
  ]);
}
