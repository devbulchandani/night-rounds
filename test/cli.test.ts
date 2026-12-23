import { parseArgs, main } from '../src/cli.js';
import { describe, it, expect } from 'vitest';

describe('cli', () => {
    it('parses args', () => {
        expect(parseArgs(['--once'])).toEqual({ once: true });
        expect(parseArgs([])).toEqual({ once: false });
        expect(parseArgs(['node', 'cli.ts', '--once', '--other'])).toEqual({ once: true });
    });

    it('rejects invalid RUN_UNTIL', async () => {
        process.env.RUN_UNTIL = 'not-a-date';
        try {
            await expect(main(['node', 'cli.ts', '--once'])).rejects.toThrow(/Invalid RUN_UNTIL/);
        } finally {
            delete process.env.RUN_UNTIL;
        }
    });
});
