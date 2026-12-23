import * as fs from 'node:fs';
import * as path from 'node:path';
import { run as defaultRun } from './git.js';
import { SonarIssue } from './policy.js';

export interface TirionOptions {
  bin: string;
  worktree: string;
  issue: SonarIssue;
  timeoutMs: number;
  logDir: string;
  attempt: number;
  runImpl?: typeof defaultRun;
}

export interface TirionResult {
  ok: boolean;
  exitCode: number | null;
  outcome?: { status?: string; [key: string]: any } | string;
  finalText?: string;
  error?: string;
  jsonPath?: string;
}

export function buildTirionTask(issue: SonarIssue): string {
  const componentInfo = issue.component ? ` in ${issue.component}` : '';
  const lineInfo = issue.line ? ` at line ${issue.line}` : '';
  const ruleInfo = issue.rule ? ` (${issue.rule})` : '';

  if (issue.rule === 'typescript:S7773') {
    return `Fix SonarQube issue${ruleInfo}${componentInfo}${lineInfo}:
"${issue.message}"

Requirements:
Make the smallest safe mechanical edit that resolves this issue in this repository. Change only the file(s) needed for this issue; keep public behaviour identical; do not touch tests, configs, lockfiles, .github, or package.json; do not install anything. Do NOT run any shell commands, tests, typechecks, git commit or git push — the supervisor's CI verifies the change. End with one line: what you changed.`;
  }

  return `Fix SonarQube issue${ruleInfo}${componentInfo}${lineInfo}:
"${issue.message}"

Requirements:
1. Provide a safe mechanical fix for this exact issue.
2. Keep changes minimal and localized, public behaviour identical.
3. Do not change tests or other files unless required by the rule.
4. Verify that the code compiles and tests pass if possible; do not commit or push.`;
}

export async function runTirionFix(opts: TirionOptions): Promise<TirionResult> {
  const { bin, worktree, issue, timeoutMs, logDir, attempt, runImpl = defaultRun } = opts;
  const taskText = buildTirionTask(issue);

  const sanitizedKey = (issue.key || issue.rule || 'issue').replace(/[^A-Za-z0-9._-]/g, '_');
  const jsonPath = path.join(logDir, `${sanitizedKey}-a${attempt}.json`);
  const stderrPath = path.join(logDir, `${sanitizedKey}-a${attempt}.stderr.txt`);

  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const timeoutSec = Math.max(30, Math.floor(timeoutMs / 1000));
  const args = [
    '--prompt', taskText,
    '--cd', worktree,
    '--mode', 'build',
    '--access', 'workspace',
    '--allow-network',
    '--prompt-permission-mode', 'auto-approve-ask',
    '--timeout', String(timeoutSec),
    '--format', 'result-json',
  ];

  const execOpts = {
    cwd: worktree,
    timeout: timeoutMs + 30000,
  };

  const { code, stdout, stderr } = await runImpl(bin, args, execOpts);

  fs.writeFileSync(jsonPath, stdout || '');
  fs.writeFileSync(stderrPath, stderr || '');

  if (code !== 0 && !stdout.trim()) {
    return { ok: false, exitCode: code, error: stderr || `Exit code ${code}`, jsonPath };
  }

  try {
    const result = JSON.parse(stdout);
    // Top-level final_text, outcome: { status: 'completed' | ... }, exit_code, session_id, usage
    const status = result.outcome?.status || result.status;
    const ok = code === 0 && (status === 'completed' || status === 'successful');
    const finalText = result.final_text ?? result.outcome?.final_text;

    return {
      ok,
      exitCode: code,
      outcome: result.outcome || status,
      finalText,
      error: code !== 0 ? (stderr || `Exit code ${code}`) : undefined,
      jsonPath,
    };
  } catch (e: any) {
    return {
      ok: false,
      exitCode: code,
      error: `Failed to parse Tirion output JSON: ${e.message}. Raw stdout: ${stdout}`,
      jsonPath,
    };
  }
}
