import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { BoardStore, recordIssue, pickNext, transition, markInFlight, markMerged, markNeedsHuman, recordFailure, mergedInLastHour, canMergeNow, isTerminal } from '../src/board.js';
import { Board } from '../src/board.js';

describe('board.test.ts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-board-'));
  const nightId = 'test-night';

  it('BoardStore save/load round-trip', () => {
    const store = new BoardStore(nightId, tmpDir);
    const board = { nightId, startedAt: '2023-01-01T00:00:00Z', updatedAt: '2023-01-01T00:00:00Z', issues: {} };
    store.save(board);
    const loaded = store.load();
    expect(loaded).toEqual(board);
    expect(fs.existsSync(path.join(tmpDir, nightId, 'board.json'))).toBe(true);
  });

  it('load on missing file yields empty board', () => {
    const store = new BoardStore('missing', tmpDir);
    const board = store.load();
    expect(board.issues).toEqual({});
  });

  it('recordIssue adds pending issue and never changes existing', () => {
    const board: Board = { nightId, startedAt: '2023-01-01T00:00:00Z', updatedAt: '2023-01-01T00:00:00Z', issues: {} };
    const issue = { key: 'i1', rule: 'r1', component: 'c1', message: 'm1', severity: 's1' };
    recordIssue(board, issue, '2023-01-01T01:00:00Z');
    expect(board.issues['i1']).toBeDefined();
    expect(board.issues['i1'].status).toBe('pending');
    
    // Attempt update
    recordIssue(board, { ...issue, message: 'updated' }, '2023-01-01T02:00:00Z');
    expect(board.issues['i1'].message).toBe('m1');
  });

  it('pickNext behavior', () => {
    const board: Board = { nightId, startedAt: '2023-01-01T00:00:00Z', updatedAt: '2023-01-01T00:00:00Z', issues: {
      i1: { key: 'i1', rule: 'r1', component: 'c1', status: 'pending', attempts: 1, updatedAt: '2023-01-01T00:00:00Z', message: 'm1', severity: 's1' },
      i2: { key: 'i2', rule: 'r2', component: 'c2', status: 'pending', attempts: 0, updatedAt: '2023-01-01T00:00:00Z', message: 'm2', severity: 's2' },
      i3: { key: 'i3', rule: 'r3', component: 'c3', status: 'in_flight', attempts: 0, updatedAt: '2023-01-01T00:00:00Z', message: 'm3', severity: 's3' }
    }};
    expect(pickNext(board)).toBeNull();
    delete board.issues['i3'];
    const next = pickNext(board);
    expect(next?.key).toBe('i2');
  });

  it('recordFailure max attempts', () => {
    const board: Board = { nightId, startedAt: '2023-01-01T00:00:00Z', updatedAt: '2023-01-01T00:00:00Z', issues: {
      i1: { key: 'i1', rule: 'r1', component: 'c1', status: 'pending', attempts: 0, updatedAt: '2023-01-01T00:00:00Z', message: 'm1', severity: 's1' }
    }};
    recordFailure(board, 'i1', 'fail1', '2023-01-01T01:00:00Z', 2);
    expect(board.issues['i1'].attempts).toBe(1);
    expect(board.issues['i1'].status).toBe('pending');
    recordFailure(board, 'i1', 'fail2', '2023-01-01T02:00:00Z', 2);
    expect(board.issues['i1'].status).toBe('needs_human');
  });

  it('isTerminal', () => {
    expect(isTerminal('merged')).toBe(true);
    expect(isTerminal('needs_human')).toBe(true);
    expect(isTerminal('skipped')).toBe(true);
    expect(isTerminal('pending')).toBe(false);
  });
});
