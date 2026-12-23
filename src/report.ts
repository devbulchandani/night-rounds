import { Board, BoardIssue } from './board.js';

export interface ReportProse {
  opening?: string;
  closing?: string;
}

export interface ReportData {
  nightId: string;
  startedAt: string;
  endedAt: string;
  duration: string;
  targetRepo: string;
  sonarProject?: string;
  gateStatus?: string;
  restarts: number;
  shipped: BoardIssue[];
  triedNotShipped: BoardIssue[];
  skippedOnPurpose: { rule: string; count: number }[];
  needsYou: BoardIssue[];
  nightVitals: {
    picked: number;
    merged: number;
    closedOrNeedsHuman: number;
  };
  activityPerHour: { hour: string; count: number }[];
  resumes: { key: string; checkpoint: string }[];
  longestGapSeconds: number;
  crewLearned: { rule: string; component: string; reason: string }[];
}

export type PolicySnapshot =
  | { openTotal?: number; eligibleTotal?: number; excludedByRule?: Record<string, number>; excluded?: Record<string, number> }
  | Record<string, number>;

export function escapeHtml(value: unknown): string {
  if (typeof value !== 'string') return String(value);
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function summarizeHours(events: any[]): { hour: string; count: number }[] {
  const buckets: Record<string, number> = {};
  for (const e of events) {
    if (!e.ts) continue;
    const hour = e.ts.substring(0, 13);
    buckets[hour] = (buckets[hour] || 0) + 1;
  }
  return Object.entries(buckets)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, count]) => ({ hour, count }));
}

export function longestGapSeconds(events: any[]): number {
  if (events.length < 2) return 0;
  const times = events
    .map((e) => e.ts)
    .filter(Boolean)
    .map((ts) => new Date(ts).getTime())
    .sort((a, b) => a - b);

  let maxGap = 0;
  for (let i = 1; i < times.length; i++) {
    const gap = (times[i] - times[i - 1]) / 1000;
    if (gap > maxGap) maxGap = gap;
  }
  return maxGap;
}

export function summarizeReason(value: unknown): string {
  if (!value) return 'N/A';
  const str = String(value);
  const lines = str.split('\n');
  let selected = '';
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].toLowerCase();
    if (l.includes('error')) {
      selected = lines[i];
      break;
    }
  }
  if (!selected) {
    for (const l of lines) {
      if (l.trim()) {
        selected = l;
        break;
      }
    }
  }
  if (!selected) return 'N/A';
  let cleaned = selected.replace(/^warning:\s*/i, '').trim();
  if (cleaned.length > 160) {
    cleaned = cleaned.substring(0, 160) + '…';
  }
  return cleaned || 'N/A';
}

export function collectReportData(input: {
  board: Board;
  events: any[];
  policySnapshot?: PolicySnapshot;
  startedAt: string;
  endedAt: string;
  targetRepo: string;
  sonarProject?: string;
  gateStatus?: string;
  restarts?: number;
}): ReportData {
  const prMap = new Map<string, number>();
  for (const e of input.events) {
    if ((e.type === 'pr_opened' || e.type === 'issue_merged') && e.key && e.pr) {
      prMap.set(e.key, e.pr);
    }
  }

  const issues = Object.values(input.board.issues);
  const shipped = issues.filter((i) => i.status === 'merged').map(i => ({
    ...i,
    pr: i.pr ?? prMap.get(i.key)
  }));
  
  const triedNotShipped = issues.filter((i) => i.status !== 'merged' && i.attempts > 0 && (i.lastFailure || i.status === 'needs_human')).map(i => ({
    ...i,
    pr: i.pr ?? prMap.get(i.key)
  }));
  
  const needsYou = issues.filter((i) => i.status === 'needs_human').map(i => ({
    ...i,
    pr: i.pr ?? prMap.get(i.key)
  }));

  let excluded: Record<string, number> = {};
  if (input.policySnapshot) {
    if (typeof input.policySnapshot === 'object') {
      const ps = input.policySnapshot as any;
      if (ps.excludedByRule) {
        excluded = ps.excludedByRule;
      } else if (ps.excluded) {
        excluded = ps.excluded;
      } else {
        for (const [key, val] of Object.entries(ps)) {
          if (key.includes(':') && typeof val === 'number') {
            excluded[key] = val;
          }
        }
      }
    }
  }
  const skippedOnPurpose = Object.entries(excluded).map(([rule, count]) => ({ rule, count }));

  const picked = issues.filter((i) => i.attempts > 0 || i.status !== 'pending').length;
  const merged = shipped.length;
  const closedOrNeedsHuman = needsYou.length;

  const start = new Date(input.startedAt);
  const end = new Date(input.endedAt);
  const durationMs = end.getTime() - start.getTime();
  const duration = `${Math.floor(durationMs / 3600000)}h ${Math.floor((durationMs % 3600000) / 60000)}m`;

  const activityPerHour = summarizeHours(input.events);
  const restarts = input.restarts ?? input.events.filter((e) => e.type === 'process.started').length - 1;

  const resumes = input.events
    .filter((e) => e.type === 'resume')
    .map((e) => ({ 
      key: e.key ?? '?', 
      checkpoint: e.checkpoint ?? e.after ?? e.lastFinishedStep ?? '?' 
    }));

  const crewLearnedRaw = input.events
    .filter((e) => {
      const t = e.type;
      return t === 'workflow_fail' || t === 'policy_violation' || t === 'pr_closed' || 
             t === 'issue_failed' || t === 'issue_closed' || 
             t.toLowerCase().includes('fail') || t.toLowerCase().includes('closed');
    })
    .map((e) => {
      const reasonRaw = e.reason ?? e.lastFailure ?? e.error ?? e.message ?? '?';
      const boardIssue = e.key ? input.board.issues[e.key] : undefined;
      const rule = boardIssue?.rule ?? e.rule ?? e.component ?? e.file ?? '?';
      const component = boardIssue?.component ?? '?';
      return { rule, component, reason: summarizeReason(reasonRaw) };
    });
    
  const crewLearned: { rule: string; component: string; reason: string }[] = [];
  const seenLearned = new Set<string>();
  for (const entry of crewLearnedRaw) {
    const sig = `${entry.rule}|${entry.component}|${entry.reason}`;
    if (!seenLearned.has(sig)) {
      crewLearned.push(entry);
      seenLearned.add(sig);
    }
  }

  return {
    nightId: input.board.nightId,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    duration,
    targetRepo: input.targetRepo,
    sonarProject: input.sonarProject,
    gateStatus: input.gateStatus,
    restarts: Math.max(0, restarts),
    shipped,
    triedNotShipped,
    skippedOnPurpose,
    needsYou,
    nightVitals: { picked, merged, closedOrNeedsHuman },
    activityPerHour,
    resumes,
    longestGapSeconds: longestGapSeconds(input.events),
    crewLearned,
  };
}

export function renderMorningMarkdown(data: ReportData, prose?: ReportProse): string {
  let md = `# Night Rounds — Morning Report
Start: ${data.startedAt}, End: ${data.endedAt}, Duration: ${data.duration}
Target Repo: ${data.targetRepo}
SonarQube Project: ${data.sonarProject || 'None'}
Gate Status: ${data.gateStatus || 'None'}\n\n`;

  if (prose?.opening) md += `> ${prose.opening}\n\n`;

  md += `## Shipped
${data.shipped.length === 0 ? 'None' : data.shipped.map(i => `- ${i.rule} in ${i.component} ${i.pr ? `— PR #${i.pr}` : ''}`).join('\n')}\n\n`;

  md += `## Tried, not shipped
${data.triedNotShipped.length === 0 ? 'None' : data.triedNotShipped.map(i => `- ${i.rule} in ${i.component} — ${summarizeReason(i.lastFailure)}`).join('\n')}\n\n`;

  md += `## Skipped on purpose
${data.skippedOnPurpose.length === 0 ? 'None' : data.skippedOnPurpose.map(i => `- ${i.rule}: ${i.count}`).join('\n')}\n\n`;

  md += `## Needs you
${data.needsYou.length === 0 ? 'None' : data.needsYou.map(i => `- ${i.rule} in ${i.component}`).join('\n')}\n\n`;

  md += `## Night vitals
- Issues picked: ${data.nightVitals.picked}
- Merged: ${data.nightVitals.merged}
- Closed/Needs Human: ${data.nightVitals.closedOrNeedsHuman}
- Restarts: ${data.restarts}
- Longest idle gap: ${data.longestGapSeconds}s
- Resumes: ${data.resumes.length}
${data.resumes.map(r => `- Resume: ${r.key} (${r.checkpoint})`).join('\n')}
${data.activityPerHour.length > 0 ? `- Activity by hour: ${data.activityPerHour.map(a => `${a.hour.split('T')[1] || a.hour}:00=${a.count}`).join(', ')}` : ''}\n\n`;

  md += `## What the crew learned
${data.crewLearned.length === 0 ? 'None' : data.crewLearned.map(i => `- ${i.rule} in ${i.component}: ${i.reason}`).join('\n')}\n\n`;

  if (prose?.closing) md += `${prose.closing}\n`;

  return md.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderMorningHtml(data: ReportData, prose?: ReportProse): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Night Rounds Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background-color: #0f1720; color: #e6edf3; max-width: 820px; margin: auto; padding: 2rem; }
    h1 { color: #7ee2b8; }
    .section { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 1.5rem; margin-bottom: 1.5rem; }
    h2 { color: #7ee2b8; margin-top: 0; }
    code { font-family: monospace; }
    .vitals-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .vital-card { background: #0f1720; border: 1px solid #30363d; padding: 1rem; border-radius: 6px; text-align: center; }
    .vital-value { font-size: 1.5rem; font-weight: bold; color: #7ee2b8; }
    .prose { border-left: 4px solid #7ee2b8; padding-left: 1rem; font-style: italic; }
  </style>
</head>
<body>
  <h1>Night Rounds — Morning Briefing</h1>
  
  ${prose?.opening ? `<blockquote class="prose">${escapeHtml(prose.opening)}</blockquote>` : ''}

  <div class="vitals-grid">
    <div class="vital-card"><div>Merged</div><div class="vital-value">${data.nightVitals.merged}</div></div>
    <div class="vital-card"><div>Picked</div><div class="vital-value">${data.nightVitals.picked}</div></div>
    <div class="vital-card"><div>Restarts</div><div class="vital-value">${data.restarts}</div></div>
    <div class="vital-card"><div>Longest Gap</div><div class="vital-value">${data.longestGapSeconds}s</div></div>
  </div>

  <div class="section">
    <h2>Shipped</h2>
    ${data.shipped.length === 0 ? '<p>None</p>' : `<ul>${data.shipped.map(i => `<li><code>${escapeHtml(i.rule)}</code> in <code>${escapeHtml(i.component)}</code> ${i.pr ? `— PR #${escapeHtml(String(i.pr))}` : ''}</li>`).join('')}</ul>`}
  </div>

  <div class="section">
    <h2>Tried, not shipped</h2>
    ${data.triedNotShipped.length === 0 ? '<p>None</p>' : `<ul>${data.triedNotShipped.map(i => `<li><code>${escapeHtml(i.rule)}</code> in <code>${escapeHtml(i.component)}</code> — ${escapeHtml(summarizeReason(i.lastFailure))}</li>`).join('')}</ul>`}
  </div>

  <div class="section">
    <h2>Skipped on purpose</h2>
    ${data.skippedOnPurpose.length === 0 ? '<p>None</p>' : `<ul>${data.skippedOnPurpose.map(i => `<li><code>${escapeHtml(i.rule)}</code>: ${escapeHtml(String(i.count))}</li>`).join('')}</ul>`}
  </div>

  <div class="section">
    <h2>Needs you</h2>
    ${data.needsYou.length === 0 ? '<p>None</p>' : `<ul>${data.needsYou.map(i => `<li><code>${escapeHtml(i.rule)}</code> in <code>${escapeHtml(i.component)}</code></li>`).join('')}</ul>`}
  </div>

  <div class="section">
    <h2>Night vitals</h2>
    <p>Start: ${escapeHtml(data.startedAt)}</p>
    <p>End: ${escapeHtml(data.endedAt)}</p>
    <p>Duration: ${escapeHtml(data.duration)}</p>
    <p>Resumes: ${data.resumes.length > 0 ? `<ul>${data.resumes.map(r => `<li>${escapeHtml(r.key)}: ${escapeHtml(r.checkpoint)}</li>`).join('')}</ul>` : 'None'}</p>
    <p>Activity: ${data.activityPerHour.length > 0 ? data.activityPerHour.map(a => `${a.hour.split('T')[1] || a.hour}:00=${a.count}`).join(', ') : 'None'}</p>
  </div>

  <div class="section">
    <h2>What the crew learned</h2>
    ${data.crewLearned.length === 0 ? '<p>None</p>' : `<ul>${data.crewLearned.map(i => `<li><code>${escapeHtml(i.rule)}</code> in <code>${escapeHtml(i.component)}</code>: ${escapeHtml(i.reason)}</li>`).join('')}</ul>`}
  </div>

  ${prose?.closing ? `<p class="prose">${escapeHtml(prose.closing)}</p>` : ''}
</body>
</html>`;
}

import * as fs from 'node:fs';
import * as path from 'node:path';

export function writeMorningReports(nightId: string, data: ReportData, prose?: ReportProse, root = 'runs'): { markdownPath: string; htmlPath: string } {
  const dir = path.join(root, nightId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const mdPath = path.join(dir, 'MORNING.md');
  const htmlPath = path.join(dir, 'morning-report.html');

  const mdContent = renderMorningMarkdown(data, prose);
  const htmlContent = renderMorningHtml(data, prose);

  const writeAtomic = (p: string, content: string) => {
    const tmp = `${p}.${Math.random().toString(36).slice(2)}.tmp`;
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, p);
  };

  writeAtomic(mdPath, mdContent);
  writeAtomic(htmlPath, htmlContent);

  return { markdownPath: mdPath, htmlPath: htmlPath };
}

export async function runScribe(
  data: ReportData,
  runAgentImpl: ((agent: any, prompt: string) => Promise<any>) | undefined,
  model: string
): Promise<ReportProse | undefined> {
  if (!runAgentImpl) return undefined;
  try {
    const prompt = `Ledger: ${JSON.stringify(data)}`;
    const res = await runAgentImpl(
      {
        name: 'Scribe',
        instructions: 'You write a short opening and optional closing for a night-shift report. Use ONLY facts and numbers present in the JSON ledger. Do not invent numbers, issues, links or outcomes. Mention failures honestly. Reply as JSON: {"opening":"2-4 sentences","closing":"optional one sentence"}',
        model,
        tools: [],
      },
      prompt
    );

    let content: any;
    if (res?.content) content = res.content;
    else if (res?.text) content = res.text;
    else content = String(res);

    if (typeof content === 'string') {
      const trimmed = content.trim();
      const first = trimmed.indexOf('{');
      const last = trimmed.lastIndexOf('}');
      if (first !== -1 && last !== -1) {
        try {
          const jsonStr = trimmed.substring(first, last + 1);
          const parsed = JSON.parse(jsonStr);
          return {
            opening: String(parsed.opening || '').substring(0, 700),
            closing: String(parsed.closing || '').substring(0, 300)
          };
        } catch {
          return { opening: trimmed.substring(0, 700) };
        }
      }
      return { opening: trimmed.substring(0, 700) };
    }
    return content;
  } catch (e) {
    return undefined;
  }
}
