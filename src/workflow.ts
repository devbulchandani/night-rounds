import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    defineWorkflow,
    inputStep,
    toolStep,
    outputStep,
    tool,
    createOmega,
    createProviderFromModel,
    AgentWorkflowRunner
} from '@future-agi/omega-core';

export interface IssueStepImpl {
  preflight(input: { issueKey: string }): Promise<any>;
  fix(input: { issueKey: string; worktree?: string; branch?: string }): Promise<any>;
  openPr(input: { issueKey: string; worktree?: string; branch?: string; fixOk?: boolean; changed?: boolean; fixReason?: string }): Promise<any>;
  awaitChecks(input: { issueKey: string; pr?: number; skipped?: boolean; skipReason?: string }): Promise<any>;
  verdict(input: { issueKey: string; attempt?: number; pr?: number; skipped?: boolean; skipReason?: string; checksOk?: boolean; gateOk?: boolean; gateStatus?: string; reason?: string }): Promise<any>;
}

export function createIssueWorkflow(impl: IssueStepImpl): { workflow: any; tools: any[] } {
  const preflightTool = tool({
    name: 'preflight',
    description: 'Preflight step for issue',
    inputSchema: { issueKey: 'string' },
    execute: async (input: any) => {
      const issueKey = String(input.issueKey || '');
      return await impl.preflight({ issueKey });
    }
  });

  const fixTool = tool({
    name: 'fix',
    description: 'Fix step using Tirion',
    inputSchema: { issueKey: 'string', worktree: 'string', branch: 'string' },
    execute: async (input: any) => {
      const issueKey = String(input.issueKey || '');
      const worktree = input.worktree !== undefined ? String(input.worktree) : undefined;
      const branch = input.branch !== undefined ? String(input.branch) : undefined;
      return await impl.fix({ issueKey, worktree, branch });
    }
  });

  const openPrTool = tool({
    name: 'open_pr',
    description: 'Open or reuse PR step',
    inputSchema: {
      issueKey: 'string',
      worktree: 'string',
      branch: 'string',
      fixOk: 'boolean',
      changed: 'boolean',
      fixReason: 'string'
    },
    execute: async (input: any) => {
      const issueKey = String(input.issueKey || '');
      const worktree = input.worktree !== undefined ? String(input.worktree) : undefined;
      const branch = input.branch !== undefined ? String(input.branch) : undefined;
      const fixOk = input.fixOk === true || String(input.fixOk) === 'true';
      const changed = input.changed === true || String(input.changed) === 'true';
      const fixReason = input.fixReason !== undefined ? String(input.fixReason) : undefined;
      return await impl.openPr({ issueKey, worktree, branch, fixOk, changed, fixReason });
    }
  });

  const awaitChecksTool = tool({
    name: 'await_checks',
    description: 'Wait for CI checks step',
    inputSchema: {
      issueKey: 'string',
      pr: 'number',
      skipped: 'boolean',
      skipReason: 'string'
    },
    execute: async (input: any) => {
      const issueKey = String(input.issueKey || '');
      const pr = input.pr !== undefined && input.pr !== '' ? Number(input.pr) : undefined;
      const skipped = input.skipped === true || String(input.skipped) === 'true';
      const skipReason = input.skipReason !== undefined ? String(input.skipReason) : undefined;
      return await impl.awaitChecks({ issueKey, pr, skipped, skipReason });
    }
  });

  const verdictTool = tool({
    name: 'verdict',
    description: 'Verdict step',
    inputSchema: {
      issueKey: 'string',
      attempt: 'number',
      pr: 'number',
      skipped: 'boolean',
      skipReason: 'string',
      checksOk: 'boolean',
      gateOk: 'boolean',
      gateStatus: 'string',
      reason: 'string'
    },
    execute: async (input: any) => {
      const issueKey = String(input.issueKey || '');
      const attempt = input.attempt !== undefined && input.attempt !== '' ? Number(input.attempt) : undefined;
      const pr = input.pr !== undefined && input.pr !== '' ? Number(input.pr) : undefined;
      const skipped = input.skipped === true || String(input.skipped) === 'true';
      const skipReason = input.skipReason !== undefined ? String(input.skipReason) : undefined;
      const checksOk = input.checksOk === true || String(input.checksOk) === 'true';
      const gateOk = input.gateOk === true || String(input.gateOk) === 'true';
      const gateStatus = input.gateStatus !== undefined ? String(input.gateStatus) : undefined;
      const reason = input.reason !== undefined ? String(input.reason) : undefined;
      return await impl.verdict({ issueKey, attempt, pr, skipped, skipReason, checksOk, gateOk, gateStatus, reason });
    }
  });

  const tools = [preflightTool, fixTool, openPrTool, awaitChecksTool, verdictTool];

  const wfResult = defineWorkflow({
    name: 'issue-workflow',
    steps: [
      inputStep('input'),
      toolStep('preflight', preflightTool, {
        arguments: { issueKey: '{{input.issueKey}}' }
      }),
      toolStep('fix', fixTool, {
        arguments: {
          issueKey: '{{input.issueKey}}',
          worktree: '{{nodes.preflight.content.worktree}}',
          branch: '{{nodes.preflight.content.branch}}'
        }
      }),
      toolStep('open_pr', openPrTool, {
        arguments: {
          issueKey: '{{input.issueKey}}',
          worktree: '{{nodes.fix.content.worktree}}',
          branch: '{{nodes.fix.content.branch}}',
          fixOk: '{{nodes.fix.content.fixOk}}',
          changed: '{{nodes.fix.content.changed}}',
          fixReason: '{{nodes.fix.content.fixReason}}'
        }
      }),
      toolStep('await_checks', awaitChecksTool, {
        arguments: {
          issueKey: '{{input.issueKey}}',
          pr: '{{nodes.open_pr.content.pr}}',
          skipped: '{{nodes.open_pr.content.skipped}}',
          skipReason: '{{nodes.open_pr.content.skipReason}}'
        }
      }),
      toolStep('verdict', verdictTool, {
        arguments: {
          issueKey: '{{input.issueKey}}',
          attempt: '{{input.attempt}}',
          pr: '{{nodes.await_checks.content.pr}}',
          skipped: '{{nodes.await_checks.content.skipped}}',
          skipReason: '{{nodes.await_checks.content.skipReason}}',
          checksOk: '{{nodes.await_checks.content.checksOk}}',
          gateOk: '{{nodes.await_checks.content.gateOk}}',
          gateStatus: '{{nodes.await_checks.content.gateStatus}}',
          reason: '{{nodes.await_checks.content.reason}}'
        }
      }),
      outputStep('final', { inputFrom: 'nodes.verdict.content' })
    ]
  });

  return {
    workflow: wfResult.workflow,
    tools
  };
}

export function lastFinishedNode(checkpoint: any): string {
  if (!checkpoint || !checkpoint.state || !checkpoint.state.nodes) {
    return 'none';
  }
  const keys = Object.keys(checkpoint.state.nodes);
  if (keys.length === 0) {
    return 'none';
  }
  return keys[keys.length - 1];
}

export async function runIssueWorkflow(opts: {
  issueKey: string;
  attempt: number;
  impl: IssueStepImpl;
  checkpointPath: string;
  model: string;
  onCheckpoint?: (event: any) => void;
  log?: (line: string) => void;
}): Promise<{ ok: boolean; status: string; output?: any; resumed: boolean; error?: string }> {
  const { issueKey, attempt, impl, checkpointPath, model, onCheckpoint = () => {}, log = () => {} } = opts;

  const { workflow, tools } = createIssueWorkflow(impl);
  const provider = createProviderFromModel(model);
  const app = createOmega({
    providers: [provider],
    tools
  });

  let lastCheckpoint: any = null;
  const runner = new AgentWorkflowRunner({
    runtime: app.runtime,
    agents: [],
    onEvent: async (event: any) => {
      if (event && event.kind === 'workflow.checkpointed') {
        lastCheckpoint = event.checkpoint;
        try {
          const dir = path.dirname(checkpointPath);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          const tmpPath = `${checkpointPath}.tmp`;
          fs.writeFileSync(tmpPath, JSON.stringify(event.checkpoint, null, 2));
          fs.renameSync(tmpPath, checkpointPath);
        } catch (e: any) {
          log(`Failed to write checkpoint: ${e.message}`);
        }
        onCheckpoint(event);
      }
    }
  });

  const hasCheckpoint = fs.existsSync(checkpointPath);
  let resumed = false;

  try {
    let runResult: any;
    if (hasCheckpoint) {
      try {
        const rawCp = fs.readFileSync(checkpointPath, 'utf8');
        const cp = JSON.parse(rawCp);
        resumed = true;
        const lastNode = lastFinishedNode(cp);
        log(`[Resume] ${issueKey} continues after "${lastNode}" (finished steps not repeated)`);
        runResult = await runner.resume(workflow, { input: cp.state.input || { issueKey, attempt } }, { checkpoint: cp });
      } catch (e: any) {
        log(`Failed to load checkpoint ${checkpointPath}, running fresh: ${e.message}`);
        resumed = false;
        runResult = await runner.run(workflow, { input: { issueKey, attempt } });
      }
    } else {
      resumed = false;
      runResult = await runner.run(workflow, { input: { issueKey, attempt } });
    }

    const status = String(runResult?.status ?? runResult?.result?.status ?? 'succeeded');
    const output = runResult?.output ?? runResult?.result?.output ?? runResult;
    const failed = /fail|error|cancel/.test(status) || (output && typeof output === 'object' && 'error' in output && output.error);
    return {
      ok: !failed,
      status,
      output,
      resumed
    };
  } catch (e: any) {
    return {
      ok: false,
      status: 'failed',
      resumed,
      error: e.message || String(e)
    };
  }
}
