import { promisify } from 'node:util';
import { execFile as _execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const execFile = promisify(_execFile);

export async function run(cmd: string, args: string[], opts: any = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const timeout = opts.timeout ?? 120000;
    const execOpts = {
      maxBuffer: 32 * 1024 * 1024,
      encoding: 'utf8' as const,
      timeout,
      ...opts,
    };
    const { stdout, stderr } = await execFile(cmd, args, execOpts);
    return {
      code: 0,
      stdout: typeof stdout === 'string' ? stdout : String(stdout || ''),
      stderr: typeof stderr === 'string' ? stderr : String(stderr || ''),
    };
  } catch (e: any) {
    return {
      code: e.code ?? 1,
      stdout: typeof e.stdout === 'string' ? e.stdout : String(e.stdout || ''),
      stderr: typeof e.stderr === 'string' ? e.stderr : (e.message ?? 'Unknown error'),
    };
  }
}

export async function gitFetchMain(repoDir: string) {
  return run('git', ['fetch', 'origin', 'main'], { cwd: repoDir });
}

export async function ensureWorktree(repoDir: string, issueKey: string, branch: string) {
  const wtPath = path.join(repoDir, '.worktrees', issueKey);
  if (fs.existsSync(wtPath)) {
    const check = await run('git', ['worktree', 'list'], { cwd: repoDir });
    if (check.stdout.includes(wtPath)) {
      return { wtPath, reused: true };
    }
    await run('git', ['worktree', 'prune'], { cwd: repoDir });
  }

  // Ensure parent directory for worktrees exists
  const wtParent = path.dirname(wtPath);
  if (!fs.existsSync(wtParent)) {
    fs.mkdirSync(wtParent, { recursive: true });
  }

  // Check if branch exists locally or on origin
  const branchCheck = await run('git', ['rev-parse', '--verify', branch], { cwd: repoDir });
  if (branchCheck.code === 0) {
    const addRes = await run('git', ['worktree', 'add', wtPath, branch], { cwd: repoDir });
    if (addRes.code === 0) {
      await run('git', ['pull', 'origin', 'main'], { cwd: wtPath }).catch(() => {});
      return { wtPath, reused: false };
    }
  }

  const remoteCheck = await run('git', ['rev-parse', '--verify', `origin/${branch}`], { cwd: repoDir });
  if (remoteCheck.code === 0) {
    const addRes = await run('git', ['worktree', 'add', wtPath, `origin/${branch}`], { cwd: repoDir });
    if (addRes.code === 0) {
      await run('git', ['pull', 'origin', 'main'], { cwd: wtPath }).catch(() => {});
      return { wtPath, reused: false };
    }
  }

  await run('git', ['worktree', 'add', '-b', branch, wtPath, 'origin/main'], { cwd: repoDir });
  return { wtPath, reused: false };
}

export async function commitOnBranch(wtPath: string, rule: string, message: string) {
  await run('git', ['add', '-A'], { cwd: wtPath });
  const check = await run('git', ['diff', '--cached', '--quiet'], { cwd: wtPath });
  if (check.code === 0) return { noChanges: true };

  const res = await run('git', [
    '-c', 'user.name=Night Rounds',
    '-c', 'user.email=night-rounds@users.noreply.github.com',
    'commit',
    '-m', `fix(${rule}): ${message}`
  ], { cwd: wtPath });
  return { noChanges: false, ...res };
}

export async function getDiffStats(wtPath: string, base = 'origin/main') {
  const res = await run('git', ['diff', '--numstat', `${base}...HEAD`], { cwd: wtPath });
  return res.stdout;
}

export async function ensureTargetClone(opts: {
  targetDir: string;
  owner: string;
  repo: string;
  log?: (line: string) => void;
}): Promise<{ ok: boolean; targetDir: string; error?: string }> {
  const { targetDir, owner, repo, log = () => {} } = opts;
  const gitDir = path.join(targetDir, '.git');
  if (!fs.existsSync(gitDir)) {
    const parent = path.dirname(targetDir);
    if (!fs.existsSync(parent)) {
      fs.mkdirSync(parent, { recursive: true });
    }
    log(`Cloning https://github.com/${owner}/${repo}.git into ${targetDir}`);
    const cloneRes = await run('git', ['clone', `https://github.com/${owner}/${repo}.git`, targetDir]);
    if (cloneRes.code !== 0) {
      return { ok: false, targetDir, error: cloneRes.stderr };
    }
  } else {
    log(`Fetching latest main for ${targetDir}`);
    const fetchRes = await run('git', ['fetch', 'origin', 'main'], { cwd: targetDir });
    if (fetchRes.code !== 0) {
      return { ok: false, targetDir, error: fetchRes.stderr };
    }
    const checkoutRes = await run('git', ['checkout', 'main'], { cwd: targetDir });
    if (checkoutRes.code !== 0) {
      await run('git', ['checkout', '-B', 'main'], { cwd: targetDir });
    }
    const resetRes = await run('git', ['reset', '--hard', 'origin/main'], { cwd: targetDir });
    if (resetRes.code !== 0) {
      return { ok: false, targetDir, error: resetRes.stderr };
    }
  }

  // Configure repo-local identity
  await run('git', ['config', 'user.name', 'Night Rounds'], { cwd: targetDir });
  await run('git', ['config', 'user.email', 'night-rounds@users.noreply.github.com'], { cwd: targetDir });
  await run('git', ['worktree', 'prune'], { cwd: targetDir });

  return { ok: true, targetDir };
}

export async function pushBranch(wtPath: string, branch: string) {
  return run('git', ['push', '-u', 'origin', branch], { cwd: wtPath });
}

export async function removeWorktree(repoDir: string, wtPath: string) {
  const res = await run('git', ['worktree', 'remove', '--force', wtPath], { cwd: repoDir });
  if (res.code !== 0) {
    // fallback fs cleanup if git worktree remove fails
    try {
      if (fs.existsSync(wtPath)) {
        fs.rmSync(wtPath, { recursive: true, force: true });
      }
    } catch {}
  }
  await run('git', ['worktree', 'prune'], { cwd: repoDir });
}

export async function pruneWorktrees(repoDir: string) {
  return run('git', ['worktree', 'prune'], { cwd: repoDir });
}
