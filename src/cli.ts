#!/usr/bin/env node
import { runShift } from './patrol.js';
import { loadConfig } from './config.js';
import { pathToFileURL } from 'url';
import * as fs from 'node:fs';

export function parseArgs(argv: string[]) {
    return { once: argv.includes('--once') };
}

export async function main(argv = process.argv, deps: any = {}): Promise<number> {
    try {
        if (!process.env.NIGHT_ROUNDS_NO_DOTENV && typeof (process as any).loadEnvFile === 'function' && fs.existsSync('.env')) {
            (process as any).loadEnvFile('.env');
        }
    } catch {}

    const config = loadConfig(process.env);
    const args = parseArgs(argv);
    const res = await runShift(config, deps, args.once ? { once: true } : {});
    return res.exitCode;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().then(c => process.exitCode = c).catch(e => { console.error(e); process.exitCode = 1; });
}
