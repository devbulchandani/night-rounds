import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  escapeHtml,
  collectReportData,
  renderMorningMarkdown,
  renderMorningHtml,
  writeMorningReports,
  runScribe,
  summarizeHours,
  longestGapSeconds,
  summarizeReason,
  ReportData,
  PolicySnapshot,
} from '../src/report.js';
import { Board } from '../src/board.js';

describe('report', () => {
  it('escapes html', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(escapeHtml('&')).toBe('&amp;');
  });

  it('collects report data', () => {
    const board: Board = {
      nightId: '123',
      startedAt: '2023-01-01T00:00:00Z',
      updatedAt: '2023-01-01T02:00:00Z',
      issues: {
        'a': { key: 'a', rule: 'R1', component: 'C1', status: 'merged', attempts: 1, updatedAt: '2023-01-01T01:00:00Z', mergedAt: '2023-01-01T01:00:00Z', message: 'M1', severity: 'S1' },
        'b': { key: 'b', rule: 'R2', component: 'C2', status: 'needs_human', attempts: 2, lastFailure: 'F1', updatedAt: '2023-01-01T01:30:00Z', message: 'M2', severity: 'S2' },
        'c': { key: 'c', rule: 'R3', component: 'C3', status: 'pending', attempts: 0, updatedAt: '2023-01-01T01:45:00Z', message: 'M3', severity: 'S3' }
      }
    };
    const events = [
      { ts: '2023-01-01T00:00:00Z', type: 'process.started' },
      { ts: '2023-01-01T00:30:00Z', type: 'resume', key: 'x', checkpoint: 'fix' },
      { ts: '2023-01-01T01:00:00Z', type: 'pr_opened', key: 'a', pr: 1 },
      { ts: '2023-01-01T01:00:00Z', type: 'workflow_fail', key: 'b', reason: 'warning: F1' }
    ];
    const data = collectReportData({
      board,
      events,
      policySnapshot: { openTotal: 10, eligibleTotal: 3, excludedByRule: { 'typescript:S7773': 7 } },
      startedAt: '2023-01-01T00:00:00Z',
      endedAt: '2023-01-01T02:00:00Z',
      targetRepo: 'owner/repo'
    });

    expect(data.shipped[0].pr).toBe(1);
    expect(data.triedNotShipped[0].lastFailure).toBe('F1');
    expect(data.crewLearned[0].reason).toBe('F1');
    expect(data.resumes).toContainEqual({ key: 'x', checkpoint: 'fix' });
  });

  it('summarizeReason', () => {
    expect(summarizeReason('warning: error occurred')).toBe('error occurred');
    expect(summarizeReason('foo\nbar\nerror: baz')).toBe('error: baz');
    expect(summarizeReason('long '.repeat(50))).toBe('long '.repeat(32).trim() + ' …');
  });

  it('runScribe parses fenced JSON', async () => {
    const fakeRunAgent = vi.fn().mockResolvedValue({ content: '```json\n{"opening":"hi","closing":"bye"}\n```' });
    const data = {} as ReportData;
    const res = await runScribe(data, fakeRunAgent, 'model');
    expect(res).toEqual({ opening: 'hi', closing: 'bye' });
  });

  it('xss escapes in html', () => {
    const data = { shipped: [], triedNotShipped: [], skippedOnPurpose: [], needsYou: [], nightVitals: { picked: 0, merged: 0, closedOrNeedsHuman: 0 }, activityPerHour: [], resumes: [], longestGapSeconds: 0, crewLearned: [] } as any;
    const html = renderMorningHtml(data, { opening: '<script>alert(1)</script>' });
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('renders markdown', () => {
    const data = {
      nightId: '123', startedAt: 'S', endedAt: 'E', duration: '2h', targetRepo: 'T', restarts: 0,
      shipped: [{ rule: 'R', component: 'C', pr: 123 } as any],
      triedNotShipped: [], skippedOnPurpose: [], needsYou: [],
      nightVitals: { picked: 1, merged: 1, closedOrNeedsHuman: 0 },
      activityPerHour: [], resumes: [], longestGapSeconds: 0, crewLearned: []
    } as ReportData;
    const md = renderMorningMarkdown(data);
    expect(md).toContain('## Shipped');
    expect(md).toContain('PR #123');
    expect(md).not.toContain('<script>');
  });

  it('renders html', () => {
    const data = {
      nightId: '123', startedAt: 'S', endedAt: 'E', duration: '2h', targetRepo: 'T', restarts: 0,
      shipped: [], triedNotShipped: [], skippedOnPurpose: [], needsYou: [],
      nightVitals: { picked: 0, merged: 0, closedOrNeedsHuman: 0 },
      activityPerHour: [], resumes: [], longestGapSeconds: 0, crewLearned: []
    } as ReportData;
    const html = renderMorningHtml(data, { opening: '<script>alert(1)</script>' });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('writes reports', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-report-'));
    const data = {
      nightId: '123', startedAt: 'S', endedAt: 'E', duration: '2h', targetRepo: 'T', restarts: 0,
      shipped: [], triedNotShipped: [], skippedOnPurpose: [], needsYou: [],
      nightVitals: { picked: 0, merged: 0, closedOrNeedsHuman: 0 },
      activityPerHour: [], resumes: [], longestGapSeconds: 0, crewLearned: []
    } as ReportData;
    const { markdownPath, htmlPath } = writeMorningReports('123', data, undefined, tmp);
    expect(fs.existsSync(markdownPath)).toBe(true);
    expect(fs.existsSync(htmlPath)).toBe(true);
  });

  it('runScribe', async () => {
    const fakeRunAgent = vi.fn().mockResolvedValue({ content: '{"opening":"Hello"}' });
    const data = {} as ReportData;
    const res = await runScribe(data, fakeRunAgent, 'model');
    expect(res).toEqual({ opening: 'Hello', closing: '' });

    const fail = await runScribe(data, vi.fn().mockRejectedValue('error'), 'model');
    expect(fail).toBeUndefined();
  });

  it('summarizeHours', () => {
    const events = [{ ts: '2023-01-01T01:30:00Z' }, { ts: '2023-01-01T01:45:00Z' }, { ts: '2023-01-01T02:30:00Z' }];
    const summary = summarizeHours(events);
    expect(summary).toEqual([{ hour: '2023-01-01T01', count: 2 }, { hour: '2023-01-01T02', count: 1 }]);
  });

  it('longestGapSeconds', () => {
    const events = [{ ts: '2023-01-01T00:00:00Z' }, { ts: '2023-01-01T00:01:00Z' }];
    expect(longestGapSeconds(events)).toBe(60);
  });
});
