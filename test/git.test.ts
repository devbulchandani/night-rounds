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
    expect((await run('git', ['commit', '-m', 'initial'], { cwd: repoDir })).code).toBe(0);

    await run('git', ['init', '--bare', '-b', 'main'], { cwd: originDir });
    await run('git', ['remote', 'add', 'origin', originDir], { cwd: repoDir });
    expect((await run('git', ['push', '-u', 'origin', 'main'], { cwd: repoDir })).code).toBe(0);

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

  it('ensureTargetClone existing-clone path', async () => {
    const root = fs.mkdtempSync(path.join(tmpDir, 'test-ensure-'));
    const originDir = path.join(root, 'origin');
    const targetDir = path.join(root, 'target');
    const secondClone = path.join(root, 'second');

    // Create bare origin
    fs.mkdirSync(originDir);
    await run('git', ['init', '--bare', '-b', 'main'], { cwd: originDir });

    // Initial clone
    await run('git', ['clone', originDir, targetDir]);
    await run('git', ['config', 'user.name', 'Test'], { cwd: targetDir });
    await run('git', ['config', 'user.email', 't@e.com'], { cwd: targetDir });
    fs.writeFileSync(path.join(targetDir, 'file.txt'), 'base');
    await run('git', ['add', 'file.txt'], { cwd: targetDir });
    expect((await run('git', ['commit', '-m', 'init'], { cwd: targetDir })).code).toBe(0);
    expect((await run('git', ['push', 'origin', 'main'], { cwd: targetDir })).code).toBe(0);

    // Second clone to push a new commit
    await run('git', ['clone', originDir, secondClone]);
    await run('git', ['config', 'user.name', 'Test'], { cwd: secondClone });
    await run('git', ['config', 'user.email', 't@e.com'], { cwd: secondClone });
    fs.writeFileSync(path.join(secondClone, 'file.txt'), 'new');
    expect((await run('git', ['commit', '-am', 'new'], { cwd: secondClone })).code).toBe(0);
    expect((await run('git', ['push', 'origin', 'main'], { cwd: secondClone })).code).toBe(0);

    // Call ensureTargetClone
    const { ensureTargetClone } = await import('../src/git.js');
    const log = vi.fn();
    const res = await ensureTargetClone({ targetDir, owner: 'o', repo: 'r', log });
    expect(res.ok).toBe(true);

    const content = fs.readFileSync(path.join(targetDir, 'file.txt'), 'utf-8');
    expect(content).toBe('new');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Fetching latest main'));
  });

  it('ensureTargetClone failure paths', async () => {
    const root = fs.mkdtempSync(path.join(tmpDir, 'test-fail-'));
    const targetDir = path.join(root, 'target');
    const { ensureTargetClone } = await import('../src/git.js');

    // (a) bad origin URL
    fs.mkdirSync(targetDir);
    await run('git', ['init'], { cwd: targetDir });
    await run('git', ['remote', 'add', 'origin', '/nonexistent'], { cwd: targetDir });
    const res1 = await ensureTargetClone({ targetDir, owner: 'o', repo: 'r' });
    expect(res1.ok).toBe(false);
    expect(res1.error).toBeDefined();

    // (b) index.lock failure
    const targetDir2 = path.join(root, 'target2');
    const origin2 = path.join(root, 'origin2');
    fs.mkdirSync(origin2);
    await run('git', ['init', '--bare', '-b', 'main'], { cwd: origin2 });
    await run('git', ['clone', origin2, targetDir2]);
    
    // Create commit so reset path is hit
    await run('git', ['config', 'user.name', 'Test'], { cwd: targetDir2 });
    await run('git', ['config', 'user.email', 't@e.com'], { cwd: targetDir2 });
    fs.writeFileSync(path.join(targetDir2, 'file.txt'), 'init');
    await run('git', ['add', 'file.txt'], { cwd: targetDir2 });
    await run('git', ['commit', '-m', 'init'], { cwd: targetDir2 });
    await run('git', ['push', 'origin', 'main'], { cwd: targetDir2 });
    
    // Create lock
    const lockFile = path.join(targetDir2, '.git', 'index.lock');
    fs.writeFileSync(lockFile, '');
    
    // ensureTargetClone will fail on reset/checkout due to lock
    const res2 = await ensureTargetClone({ targetDir: targetDir2, owner: 'o', repo: 'r' });
    expect(res2.ok).toBe(false);
    expect(res2.error).toBeDefined();
    
    fs.unlinkSync(lockFile); // cleanup
  });

  it('ensureTargetClone missing-clone path failure', async () => {
    const root = fs.mkdtempSync(path.join(tmpDir, 'test-missing-'));
    const targetDir = path.join(root, 'nonexistent', 'nested');
    const configFile = path.join(root, 'gitconfig');
    fs.writeFileSync(configFile, '[url "file:///nonexistent-repo/"]\n  insteadOf = https://github.com/');

    const originalConfig = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = configFile;
    
    try {
      const { ensureTargetClone } = await import('../src/git.js');
      const log = vi.fn();
      const res = await ensureTargetClone({ targetDir, owner: 'o', repo: 'r', log });
      expect(res.ok).toBe(false);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('Cloning https://github.com/o/r.git'));
    } finally {
      if (originalConfig === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
      } else {
        process.env.GIT_CONFIG_GLOBAL = originalConfig;
      }
    }
  });

  it('ensureWorktree remote-only branch and stale dir', async () => {
    const repoDir = path.join(tmpDir, 'wt-test');
    const originDir = path.join(tmpDir, 'wt-origin');
    fs.mkdirSync(repoDir);
    fs.mkdirSync(originDir);
    await run('git', ['init', '-b', 'main'], { cwd: repoDir });
    await run('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
    await run('git', ['config', 'user.email', 't@e.com'], { cwd: repoDir });
    await run('git', ['init', '--bare', '-b', 'main'], { cwd: originDir });
    await run('git', ['remote', 'add', 'origin', originDir], { cwd: repoDir });
    
    // Create remote branch
    const branch = 'remote-only-branch';
    expect((await run('git', ['commit', '--allow-empty', '-m', 'remote'], { cwd: repoDir })).code).toBe(0);
    expect((await run('git', ['push', 'origin', `HEAD:${branch}`], { cwd: repoDir })).code).toBe(0);
    expect((await run('git', ['push', 'origin', 'main'], { cwd: repoDir })).code).toBe(0);
    
    // (a) remote-only
    const { ensureWorktree } = await import('../src/git.js');
    const res1 = await ensureWorktree(repoDir, 'ISSUE-REMOTE', branch);
    expect(res1.reused).toBe(false);
    
    // (b) stale directory
    const stalePath = path.join(repoDir, '.worktrees', 'ISSUE-STALE');
    fs.mkdirSync(path.dirname(stalePath), { recursive: true });
    fs.mkdirSync(stalePath);
    
    const res2 = await ensureWorktree(repoDir, 'ISSUE-STALE', 'night-rounds/ISSUE-STALE');
    expect(res2.reused).toBe(false);
  });

  it('removeWorktree fallback and prune', async () => {
    const repoDir = path.join(tmpDir, 'remove-test');
    fs.mkdirSync(repoDir);
    await run('git', ['init', '-b', 'main'], { cwd: repoDir });
    
    const fakePath = path.join(repoDir, '.worktrees', 'fake');
    fs.mkdirSync(fakePath, { recursive: true });
    
    const { removeWorktree, pruneWorktrees } = await import('../src/git.js');
    await removeWorktree(repoDir, fakePath);
    expect(fs.existsSync(fakePath)).toBe(false);
    
    await removeWorktree(repoDir, '/nonexistent-path');
    
    const res = await pruneWorktrees(repoDir);
    expect(res.code).toBe(0);
  });

  it('run non-zero exit', async () => {
    const repoDir = path.join(tmpDir, 'run-test');
    fs.mkdirSync(repoDir);
    await run('git', ['init'], { cwd: repoDir });
    
    const res = await run('git', ['rev-parse', '--verify', 'no-such-ref'], { cwd: repoDir });
    expect(res.code).not.toBe(0);
    expect(res.stderr).toBeDefined();
  });
});
