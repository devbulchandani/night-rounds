import * as fs from 'node:fs';
import * as path from 'node:path';

export type IssueStatus = 'pending' | 'in_flight' | 'merged' | 'needs_human' | 'skipped';

export interface BoardIssue {
  key: string;
  rule: string;
  component: string;
  line?: number;
  message: string;
  severity: string;
  status: IssueStatus;
  attempts: number;
  branch?: string;
  pr?: number;
  outcome?: string;
  lastFailure?: string;
  updatedAt: string;
  mergedAt?: string;
}

export interface Board {
  nightId: string;
  startedAt: string;
  updatedAt: string;
  issues: Record<string, BoardIssue>;
}

export class BoardStore {
  constructor(private nightId: string, private root: string = 'runs') {}

  getPath(): string {
    return path.join(this.root, this.nightId, 'board.json');
  }

  load(): Board {
    const p = this.getPath();
    if (!fs.existsSync(p)) {
      return {
        nightId: this.nightId,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        issues: {},
      };
    }
    return JSON.parse(fs.readFileSync(p, 'utf-8'));
  }

  save(board: Board): void {
    const p = this.getPath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${p}.tmp.${Math.random().toString(36).slice(2)}`;
    fs.writeFileSync(tmp, JSON.stringify(board, null, 2));
    fs.renameSync(tmp, p);
  }
}

export function recordIssue(board: Board, issue: any, now: string): Board {
  if (board.issues[issue.key]) {
    const existing = board.issues[issue.key];
    if (isTerminal(existing.status)) return board;
    return board; // Already present and not terminal, keep as is
  }
  board.issues[issue.key] = {
    key: issue.key,
    rule: issue.rule,
    component: issue.component,
    line: issue.line,
    message: issue.message,
    severity: issue.severity,
    status: 'pending',
    attempts: 0,
    updatedAt: now,
  };
  board.updatedAt = now;
  return board;
}

export function pickNext(board: Board): BoardIssue | null {
  const issues = Object.values(board.issues);
  if (issues.some((i) => i.status === 'in_flight')) return null;

  const pending = issues
    .filter((i) => i.status === 'pending')
    .sort((a, b) => {
      if (a.attempts !== b.attempts) return a.attempts - b.attempts;
      return a.key.localeCompare(b.key);
    });

  return pending[0] || null;
}

export function transition(board: Board, key: string, patch: Partial<BoardIssue>, now: string): Board {
  const issue = board.issues[key];
  if (!issue) return board;
  board.issues[key] = { ...issue, ...patch, updatedAt: now };
  board.updatedAt = now;
  return board;
}

export function markInFlight(board: Board, key: string, now: string): Board {
  return transition(board, key, { status: 'in_flight' }, now);
}

export function markMerged(board: Board, key: string, now: string): Board {
  return transition(board, key, { status: 'merged', mergedAt: now }, now);
}

export function markNeedsHuman(board: Board, key: string, now: string): Board {
  return transition(board, key, { status: 'needs_human' }, now);
}

export function recordFailure(board: Board, key: string, reason: string, now: string, maxAttempts = 2): Board {
  const issue = board.issues[key];
  if (!issue) return board;

  const newAttempts = issue.attempts + 1;
  let newStatus: IssueStatus = 'pending';
  if (newAttempts >= maxAttempts || reason.startsWith('policy:')) {
    newStatus = 'needs_human';
  }

  return transition(board, key, {
    status: newStatus,
    attempts: newAttempts,
    lastFailure: reason,
  }, now);
}

export function mergedInLastHour(board: Board, now: string): number {
  const hourAgo = new Date(new Date(now).getTime() - 3600000).getTime();
  return Object.values(board.issues).filter(
    (i) => i.status === 'merged' && i.mergedAt && new Date(i.mergedAt).getTime() > hourAgo
  ).length;
}

export function canMergeNow(board: Board, now: string, maxPerHour = 4): boolean {
  return mergedInLastHour(board, now) < maxPerHour;
}

export function isTerminal(status: IssueStatus): boolean {
  return ['merged', 'needs_human', 'skipped'].includes(status);
}
