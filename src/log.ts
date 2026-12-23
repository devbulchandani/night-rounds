import * as fs from 'node:fs';
import * as path from 'node:path';

export class NightLog {
  constructor(private nightId: string, private root: string = 'runs') {
    const dir = path.join(this.root, this.nightId);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  path(kind: 'night.log' | 'events.jsonl'): string {
    return path.join(this.root, this.nightId, kind);
  }

  line(tag: string, message: string): void {
    const ts = new Date().toISOString();
    const formatted = `[${ts}] [${tag}] ${message}\n`;
    fs.appendFileSync(this.path('night.log'), formatted);
  }

  event(type: string, fields: object = {}): void {
    const entry = JSON.stringify({ ts: new Date().toISOString(), type, ...fields }) + '\n';
    fs.appendFileSync(this.path('events.jsonl'), entry);
  }

  info(msg: string): void { this.line('INFO', msg); }
  warn(msg: string): void { this.line('WARN', msg); }
  error(msg: string): void { this.line('ERROR', msg); }
}

export function formatLine(ts: string, tag: string, message: string): string {
  return `[${ts}] [${tag}] ${message}`;
}

export function readEvents(nightId: string, root: string = 'runs'): any[] {
  const p = path.join(root, nightId, 'events.jsonl');
  if (!fs.existsSync(p)) return [];
  const content = fs.readFileSync(p, 'utf-8');
  return content.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}
