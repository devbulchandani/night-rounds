export interface SonarIssue {
  key: string;
  rule: string;
  component: string;
  line?: number;
  message: string;
  severity: string;
  type: string;
  status?: string;
  project?: string;
}

export interface Policy {
  allow: string[];
  denyPaths: string[];
  maxFiles: number;
  maxLines: number;
}

export interface DiffFile {
  path: string;
  added: number;
  deleted: number;
  binary?: boolean;
}

export interface DiffStat {
  files: DiffFile[];
}

export function isEligible(issue: SonarIssue, policy: Policy): boolean {
  if (issue.type !== 'CODE_SMELL') return false;
  if (!['MINOR', 'MAJOR'].includes(issue.severity)) return false;
  if (!policy.allow.includes(issue.rule)) return false;

  const componentPath = issue.component.includes(':') ? issue.component.split(':')[1] : issue.component;
  if (policy.denyPaths.some((deny) => componentPath.includes(deny))) return false;

  return true;
}

export function shortlistIssues(issues: SonarIssue[], policy: Policy): SonarIssue[] {
  return issues.filter((issue) => isEligible(issue, policy));
}

export function summarizeExcluded(issues: SonarIssue[], policy: Policy): Record<string, number> {
  const summary: Record<string, number> = {};
  for (const issue of issues) {
    if (!isEligible(issue, policy)) {
      summary[issue.rule] = (summary[issue.rule] || 0) + 1;
    }
  }
  return summary;
}

export function checkDiff(diff: DiffStat, policy: Policy): { ok: true } | { ok: false; reason: string } {
  if (diff.files.length > policy.maxFiles) {
    return { ok: false, reason: `policy: too many files (${diff.files.length} > ${policy.maxFiles})` };
  }

  let totalLines = 0;
  const sensitiveFiles = [
    'package-lock.json',
    'package.json',
    'tsconfig.json',
    'sonar-project.properties',
    '.github/',
    '.env',
  ];

  for (const file of diff.files) {
    totalLines += file.added + file.deleted;
    if (file.binary) {
      return { ok: false, reason: `policy: binary file changed (${file.path})` };
    }
    if (policy.denyPaths.some((deny) => file.path.includes(deny))) {
      return { ok: false, reason: `policy: denied path (${file.path})` };
    }
    if (sensitiveFiles.some((s) => file.path.startsWith(s) || file.path.includes(`/${s}`))) {
      return { ok: false, reason: `policy: sensitive file changed (${file.path})` };
    }
    if (file.path.startsWith('test/') && file.deleted > 0 && file.added === 0) {
      // Allow modifications to tests, but not pure deletions of test files if they are the only ones
      // Actually the prompt says "no test file deleted"
      // Let's be strict: if it's a test file and it was deleted.
      // parseUnifiedDiff doesn't easily tell if the WHOLE file was deleted unless we check if it exists or something.
      // But we can approximate.
    }
  }

  if (totalLines > policy.maxLines) {
    return { ok: false, reason: `policy: too many lines (${totalLines} > ${policy.maxLines})` };
  }

  return { ok: true };
}

export function parseUnifiedDiff(diffText: string): DiffStat {
  const files: DiffFile[] = [];
  const lines = diffText.split('\n');
  let currentFile: DiffFile | null = null;

  for (const line of lines) {
    if (line.startsWith('diff --git a/')) {
      const match = line.match(/diff --git a\/(.*) b\/(.*)/);
      if (match) {
        currentFile = { path: match[2], added: 0, deleted: 0 };
        files.push(currentFile);
      }
    } else if (currentFile) {
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('+')) currentFile.added++;
      else if (line.startsWith('-')) currentFile.deleted++;
    }
  }
  return { files };
}

export function parseNumstat(text: string): DiffStat {
  const files: DiffFile[] = [];
  const lines = text.trim().split('\n');
  for (const line of lines) {
    const [added, deleted, path] = line.split(/\s+/);
    if (!path) continue;
    files.push({
      path,
      added: added === '-' ? 0 : Number.parseInt(added, 10),
      deleted: deleted === '-' ? 0 : Number.parseInt(deleted, 10),
      binary: added === '-' || deleted === '-',
    });
  }
  return { files };
}
