import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { NightLog, formatLine, readEvents } from '../src/log.js';

describe('log.test.ts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-log-'));
  const nightId = 'test-night';

  it('formatLine exact shape', () => {
    expect(formatLine('2023-01-01T00:00:00Z', 'INFO', 'msg')).toBe('[2023-01-01T00:00:00Z] [INFO] msg');
  });

  it('NightLog accumulates lines', () => {
    const log = new NightLog(nightId, tmpDir);
    log.info('line1');
    log.warn('line2');
    const content = fs.readFileSync(log.path('night.log'), 'utf-8');
    expect(content.split('\n').filter(Boolean)).toHaveLength(2);
  });

  it('event logs JSON correctly', () => {
    const log = new NightLog(nightId, tmpDir);
    log.event('test-type', { val: 1, bool: true });
    const events = readEvents(nightId, tmpDir);
    expect(events[0]).toMatchObject({ type: 'test-type', val: 1, bool: true });
  });
});
