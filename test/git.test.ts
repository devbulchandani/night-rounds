import { describe, it, expect, vi, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { run, gitFetchMain, ensureWorktree, commitOnBranch, getDiffStats, pushBranch, pruneWorktrees, removeWorktree } from '../src/git.js';

describe('git.test.ts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-test-'));

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('run version, bad binary, timeout', async () => {
    const v = await run('git', ['--version']);
    expect(v.code).toBe(0);
    expect(v.stdout).toContain('git');

    const bad = await run('definitely-not-a-real-binary-xyz', []);
    expect(bad.code).not.toBe(0);

    const timedOut = await run('node', ['-e', 'setTimeout(()=>{},5000)'], { timeout: 100 });
    expect(timedOut.code).not.toBe(0);
  });

  it('git operations with real repo', async () => {
    const repoDir = path.join(tmpDir, 'repo');
    const originDir = path.join(tmpDir, 'origin');
    fs.mkdirSync(repoDir);
    fs.mkdirSync(originDir);

    await run('git', ['init', '-b', 'main'], { cwd: repoDir });
    await run('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
    await run('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    fs.writeFileSync(path.join(repoDir, 'file.txt'), 'content');
    await run('git', ['add', 'file.txt'], { cwd: repoDir });
    await run('git', ['commit', '-m', 'initial'], { cwd: repoDir });

    await run('git', ['init', '--bare'], { cwd: originDir });
    await run('git', ['remote', 'add', 'origin', originDir], { cwd: repoDir });
    await run('git', ['push', '-u', 'origin', 'main'], { cwd: repoDir });

    expect((await gitFetchMain(repoDir)).code).toBe(0);

    const { wtPath, reused } = await ensureWorktree(repoDir, 'ISSUE-1', 'main');
    expect(reused).toBe(false);
    expect(fs.existsSync(wtPath)).toBe(true);

    const { wtPath: wtPath2 } = await ensureWorktree(repoDir, 'ISSUE-1', 'main');
    expect(wtPath2).toBe(wtPath);

    fs.writeFileSync(path.join(wtPath, 'file.txt'), 'changed');
    const commitRes = await commitOnBranch(wtPath, 'typescript:S7773', 'use Number.parseInt');
    expect(commitRes.noChanges).toBe(false);

    const noChangeRes = await commitOnBranch(wtPath, 'typescript:S7773', 'use Number.parseInt');
    expect(noChangeRes.noChanges).toBe(true);

    const stats = await getDiffStats(wtPath);
    expect(stats).toContain('file.txt');

    const pushRes = await pushBranch(wtPath, 'main');
    expect(pushRes.code).toBe(0);

    await removeWorktree(repoDir, wtPath);
    expect(fs.existsSync(wtPath)).toBe(false);
  });
});
