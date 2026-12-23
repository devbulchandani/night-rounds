import { describe, it, expect, vi } from 'vitest';
import { localDateId, loadConfig } from '../src/config.js';
import * as fs from 'node:fs';

describe('config', () => {
  it('localDateId should format correctly', () => {
    const d = new Date(2023, 4, 15);
    expect(localDateId(d)).toBe('2023-05-15');
  });

  it('loadConfig should use defaults', () => {
    const config = loadConfig({});
    expect(config.GITHUB_OWNER).toBe('devbulchandani');
    expect(config.MAX_FIXES_PER_HOUR).toBe(4);
  });

  it('loadConfig should handle overrides', () => {
    const config = loadConfig({ MAX_FIXES_PER_HOUR: '10' });
    expect(config.MAX_FIXES_PER_HOUR).toBe(10);
  });
});
