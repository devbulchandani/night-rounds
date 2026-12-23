import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Policy } from './policy.js';

export interface Config {
  GITHUB_OWNER: string;
  TARGET_REPO: string;
  SONAR_TOKEN: string;
  SONAR_HOST_URL: string;
  SONAR_PROJECT_KEY: string;
  OMEGA_MODEL: string;
  TIRION_BIN: string;
  TIRION_TIMEOUT_SEC: number;
  RUN_UNTIL: string;
  MAX_FIXES_PER_HOUR: number;
  MAX_ATTEMPTS_PER_ISSUE: number;
  MAX_DIFF_FILES: number;
  MAX_DIFF_LINES: number;
  POLICY_CONFIG: string;
  PATROL_INTERVAL_SEC: number;
  WAIT_CHECKS_TIMEOUT_SEC: number;
  NIGHT_ID: string;
  DRY_RUN: boolean;
  STOP_FILE: string;
  TARGET_DIR: string;
}

export function localDateId(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function loadPolicy(filePath: string): Policy {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const getNum = (key: string, def: number): number => {
    const val = env[key];
    if (val === undefined || val === '') return def;
    const n = Number.parseInt(val, 10);
    if (Number.isNaN(n)) throw new Error(`Invalid number for ${key}: ${val}`);
    return n;
  };

  const getBool = (key: string, def: boolean): boolean => {
    const val = env[key];
    if (val === undefined || val === '') return def;
    return val === '1' || val.toLowerCase() === 'true';
  };

  const nightId = env.NIGHT_ID || localDateId();
  const stopFile = env.STOP_FILE || path.join('runs', nightId, 'STOP');
  const targetDir = env.TARGET_DIR || path.join('.target', 'night-rounds-demo-app');

  const runUntil = env.RUN_UNTIL || '';
  if (runUntil && Number.isNaN(Date.parse(runUntil))) {
    throw new Error(`Invalid RUN_UNTIL: ${runUntil}`);
  }

  return {
    GITHUB_OWNER: env.GITHUB_OWNER || 'devbulchandani',
    TARGET_REPO: env.TARGET_REPO || 'night-rounds-demo-app',
    SONAR_TOKEN: env.SONAR_TOKEN || '',
    SONAR_HOST_URL: env.SONAR_HOST_URL || 'https://sonarcloud.io',
    SONAR_PROJECT_KEY: env.SONAR_PROJECT_KEY || 'devbulchandani_night-rounds-demo-app',
    OMEGA_MODEL: env.OMEGA_MODEL || 'gemini:gemini-2.5-flash',
    TIRION_BIN: env.TIRION_BIN || 'tirion',
    TIRION_TIMEOUT_SEC: getNum('TIRION_TIMEOUT_SEC', 900),
    RUN_UNTIL: runUntil,
    MAX_FIXES_PER_HOUR: getNum('MAX_FIXES_PER_HOUR', 4),
    MAX_ATTEMPTS_PER_ISSUE: getNum('MAX_ATTEMPTS_PER_ISSUE', 2),
    MAX_DIFF_FILES: getNum('MAX_DIFF_FILES', 5),
    MAX_DIFF_LINES: getNum('MAX_DIFF_LINES', 200),
    POLICY_CONFIG: env.POLICY_CONFIG || 'config/rules.json',
    PATROL_INTERVAL_SEC: getNum('PATROL_INTERVAL_SEC', 300),
    WAIT_CHECKS_TIMEOUT_SEC: getNum('WAIT_CHECKS_TIMEOUT_SEC', 900),
    NIGHT_ID: nightId,
    DRY_RUN: getBool('DRY_RUN', false),
    STOP_FILE: stopFile,
    TARGET_DIR: targetDir,
  };
}
