import { SonarIssue } from './policy.js';

export interface SonarClientOptions {
  hostUrl: string;
  token: string;
  projectKey: string;
  fetchImpl?: typeof fetch;
}

export interface SonarGateResult {
  ok: boolean;
  status: string;
  error?: string;
}

export function createSonarClient(opts: SonarClientOptions) {
  const fetcher = opts.fetchImpl || fetch;

  return {
    async fetchOpenIssues(): Promise<SonarIssue[]> {
      const url = `${opts.hostUrl}/api/issues/search?componentKeys=${opts.projectKey}&resolved=false&types=CODE_SMELL&ps=100&p=1`;
      const response = await fetcher(url, {
        headers: { Authorization: `Bearer ${opts.token}` },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        throw new Error(`Sonar API error: ${response.status} ${response.statusText}`);
      }
      const data = await response.json();
      return data.issues.map((i: any) => ({
        key: i.key,
        rule: i.rule,
        component: i.component,
        line: i.line,
        message: i.message,
        severity: i.severity,
        type: i.type,
        status: i.status,
        project: i.project,
      }));
    },

    async getPullRequestGateStatus(prNumber: number): Promise<SonarGateResult> {
      try {
        const url = `${opts.hostUrl}/api/qualitygates/project_status?projectKey=${opts.projectKey}&pullRequest=${prNumber}`;
        const response = await fetcher(url, {
          headers: { Authorization: `Bearer ${opts.token}` },
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) {
          return { ok: false, status: 'ERROR', error: `Sonar API error: ${response.status}` };
        }
        const data = await response.json();
        const status = data.projectStatus.status;
        return {
          ok: status === 'OK',
          status,
        };
      } catch (e: any) {
        return { ok: false, status: 'ERROR', error: e.message };
      }
    },
  };
}
