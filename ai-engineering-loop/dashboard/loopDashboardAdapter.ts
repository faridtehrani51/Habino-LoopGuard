import {
  buildRoadmapSyncPlan,
  createEmptyLoopLedger,
  renderBugLedgerMarkdown,
  renderPromptQueueMarkdown,
  renderScopedPromptMarkdown,
  validateLoopLedgerDocument,
  type ExternalFaultProbeInput,
  type LoopIssueRecord,
  type LoopLedgerDocument,
  type LoopProjectConfig,
  type LoopSeverity,
  type RoadmapSyncProposal,
} from '../src/engineeringLoopCore.ts';

export interface DashboardMilestone {
  id: string;
  title: string;
  status: 'planned' | 'in_progress' | 'blocked' | 'completed';
  severity: LoopSeverity;
  module: string;
  bugId?: string;
  updatedAt: string;
}

export interface CliRunResult {
  ok: boolean;
  command: string;
  output: string;
  timestamp: string;
}

export interface LoopExportsBundle {
  bugLedgerMd: string;
  promptQueueMd: string;
  roadmapSyncJson: string;
  ledgerJson: string;
  renderPromptFor: (issue: LoopIssueRecord) => string;
}

export const LOOP_UPDATED_EVENT = 'ai-eng-loop-updated';

const LEDGER_STORAGE_KEY = 'ai-eng-loop:ledger:v1';
const ROADMAP_STORAGE_KEY = 'ai-eng-loop:roadmap:v1';

export function createDefaultProjectConfig(
  language: 'fa' | 'en' = 'en',
  overrides: Partial<LoopProjectConfig> = {}
): LoopProjectConfig {
  return {
    projectId: 'my-project',
    projectName: language === 'fa' ? 'پروژه من' : 'My Project',
    language,
    verifyCommand: 'npm test',
    ruleDocs: ['AGENTS.md', 'README.md'],
    promptOutputDir: 'artifacts/engineering-loop/prompts',
    ledgerOutputPath: 'artifacts/engineering-loop/BUG_LEDGER.generated.md',
    roadmapSyncOutputPath: 'artifacts/engineering-loop/ROADMAP_SYNC.generated.json',
    ...overrides,
  };
}

export function createDefaultLoopLedger(
  language: 'fa' | 'en' = 'en',
  projectOverrides: Partial<LoopProjectConfig> = {}
): LoopLedgerDocument {
  return createEmptyLoopLedger(createDefaultProjectConfig(language, projectOverrides));
}

export function loadLoopLedger(
  storageKey = LEDGER_STORAGE_KEY,
  defaultLanguage: 'fa' | 'en' = 'en'
): LoopLedgerDocument {
  if (typeof window === 'undefined') {
    return createDefaultLoopLedger(defaultLanguage);
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createDefaultLoopLedger(defaultLanguage);
    const parsed = JSON.parse(raw);
    if (validateLoopLedgerDocument(parsed).ok) {
      return parsed as LoopLedgerDocument;
    }
  } catch {
    // Fall back to a clean empty ledger when storage is unavailable or invalid
  }
  return createDefaultLoopLedger(defaultLanguage);
}

export function saveLoopLedger(
  ledger: LoopLedgerDocument,
  storageKey = LEDGER_STORAGE_KEY
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ledger, null, 2));
    window.dispatchEvent(new CustomEvent(LOOP_UPDATED_EVENT, { detail: ledger }));
  } catch {
    // Ignore storage quota errors in browser environments
  }
}

export function loadStoredMilestones(storageKey = ROADMAP_STORAGE_KEY): DashboardMilestone[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DashboardMilestone[]) : [];
  } catch {
    return [];
  }
}

function saveStoredMilestones(milestones: DashboardMilestone[], storageKey = ROADMAP_STORAGE_KEY): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(milestones, null, 2));
  } catch {
    // Ignore storage quota errors
  }
}

function mapSeverityToProbeStatus(severity?: LoopSeverity): ExternalFaultProbeInput['status'] {
  if (severity === 'P0') return 'critical';
  if (severity === 'P1' || severity === 'P2') return 'warning';
  return 'warning';
}

/**
 * Parses common diagnostic / QA JSON report shapes into `ExternalFaultProbeInput[]`.
 * Supported shapes:
 *   1. Direct array: `ExternalFaultProbeInput[]`
 *   2. Layered audit report: `{ layers: [{ id, probes: [...] }] }`
 *   3. Findings list: `{ findings: [{ id?, title, severity?, module?, summary?, filePaths? }] }`
 *   4. Probes object: `{ probes: [...] }`
 *   5. QA checks list: `{ checks: [{ id?, name?, title?, passed?, status?, module?, summary?, error? }] }`
 */
export function parseFaultReportJson(raw: unknown): ExternalFaultProbeInput[] {
  if (Array.isArray(raw)) {
    return raw as ExternalFaultProbeInput[];
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('Fault report must be a JSON array or object.');
  }

  const obj = raw as Record<string, unknown>;

  if (Array.isArray(obj.layers)) {
    const probes: ExternalFaultProbeInput[] = [];
    for (const layerRaw of obj.layers) {
      const layer = layerRaw as Record<string, unknown>;
      if (!Array.isArray(layer?.probes)) continue;
      for (const pRaw of layer.probes) {
        const p = pRaw as Record<string, unknown>;
        const probeId = String(p.id || p.probeId || '').trim();
        if (!probeId) continue;
        probes.push({
          probeId,
          title: String(p.title || p.titleFa || probeId),
          status: p.status === 'critical' || p.status === 'warning' ? p.status : 'pass',
          module: String(p.module || p.layer || layer.id || 'diagnostic'),
          layer: String(p.layer || layer.id || ''),
          summary: String(p.summary || p.summaryFa || ''),
          filePaths: Array.isArray(p.filePaths) ? p.filePaths.map(String) : undefined,
          lineRefs: Array.isArray(p.lineRefs) ? p.lineRefs.map(String) : undefined,
          rulesRef: Array.isArray(p.rulesRef) ? p.rulesRef.map(String) : undefined,
          roadmapMilestoneId: typeof p.roadmapMilestoneId === 'string' ? p.roadmapMilestoneId : undefined,
          reproductionBundle: p.reproductionBundle
            ? {
                summary:
                  typeof p.reproductionBundle === 'string'
                    ? p.reproductionBundle
                    : String(p.summary || p.summaryFa || ''),
                payload:
                  typeof p.reproductionBundle === 'object'
                    ? (p.reproductionBundle as Record<string, unknown>)
                    : undefined,
              }
            : undefined,
        });
      }
    }
    return probes;
  }

  if (Array.isArray(obj.findings)) {
    return obj.findings.map((fRaw, idx) => {
      const f = fRaw as Record<string, unknown>;
      const severityRaw = typeof f.severity === 'string' ? f.severity.toUpperCase() : 'P1';
      const severity: LoopSeverity =
        severityRaw === 'P0' || severityRaw === 'P2' ? severityRaw : 'P1';
      const status =
        f.status === 'pass' || f.status === 'warning' || f.status === 'critical'
          ? f.status
          : mapSeverityToProbeStatus(severity);
      return {
        probeId: String(f.id || f.probeId || `finding-${idx + 1}`),
        title: String(f.title || `Finding ${idx + 1}`),
        status,
        severityOverride: severity,
        module: String(f.module || 'diagnostic'),
        summary: String(f.summary || f.title || ''),
        filePaths: Array.isArray(f.filePaths) ? f.filePaths.map(String) : undefined,
        lineRefs: Array.isArray(f.lineRefs) ? f.lineRefs.map(String) : undefined,
        rulesRef: Array.isArray(f.rulesRef) ? f.rulesRef.map(String) : undefined,
        roadmapMilestoneId: typeof f.roadmapMilestoneId === 'string' ? f.roadmapMilestoneId : undefined,
      } satisfies ExternalFaultProbeInput;
    });
  }

  if (Array.isArray(obj.probes)) {
    return obj.probes as ExternalFaultProbeInput[];
  }

  if (Array.isArray(obj.checks)) {
    return obj.checks.map((cRaw, idx) => {
      const c = cRaw as Record<string, unknown>;
      const failed =
        c.passed === false ||
        c.status === 'failed' ||
        c.status === 'fail' ||
        c.status === 'critical';
      return {
        probeId: String(c.id || c.name || `qa-check-${idx + 1}`),
        title: String(c.title || c.name || `QA Check ${idx + 1}`),
        status: failed ? 'critical' : 'pass',
        module: String(c.module || 'qa'),
        summary: String(c.summary || c.error || (failed ? 'QA check failed' : 'QA check passed')),
      } satisfies ExternalFaultProbeInput;
    });
  }

  throw new Error('Unrecognized report shape. Expected array, layers[].probes[], findings[], probes[], or checks[].');
}

export function buildLoopExports(ledger: LoopLedgerDocument): LoopExportsBundle {
  const proposals = buildRoadmapSyncPlan(ledger);
  return {
    bugLedgerMd: renderBugLedgerMarkdown(ledger),
    promptQueueMd: renderPromptQueueMarkdown(ledger),
    roadmapSyncJson: `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        projectId: ledger.project.projectId,
        proposals,
      },
      null,
      2
    )}\n`,
    ledgerJson: `${JSON.stringify(ledger, null, 2)}\n`,
    renderPromptFor: (issue: LoopIssueRecord) => renderScopedPromptMarkdown(issue, ledger.project),
  };
}

export function syncIssueToLocalRoadmap(
  issue: LoopIssueRecord,
  project: LoopProjectConfig,
  storageKey = ROADMAP_STORAGE_KEY
): {
  action: 'created' | 'updated';
  milestoneId: string;
  milestones: DashboardMilestone[];
  proposal: RoadmapSyncProposal;
} {
  const current = loadStoredMilestones(storageKey);
  const proposal = buildRoadmapSyncPlan({
    schemaVersion: '1.0.0',
    project,
    updatedAt: issue.updatedAt,
    sequence: 1,
    issues: [issue],
  })[0];

  const targetId = issue.roadmapMilestoneId || proposal.roadmapMilestoneId;
  const existingIdx = current.findIndex((m) => m.id === targetId);
  const nextMilestone: DashboardMilestone = {
    id: targetId,
    title: proposal.title,
    status: proposal.proposedStatus,
    severity: issue.severity,
    module: issue.module,
    bugId: issue.bugId,
    updatedAt: new Date().toISOString(),
  };

  const next = [...current];
  if (existingIdx >= 0) {
    next[existingIdx] = nextMilestone;
  } else {
    next.unshift(nextMilestone);
  }
  saveStoredMilestones(next, storageKey);

  return {
    action: existingIdx >= 0 ? 'updated' : 'created',
    milestoneId: targetId,
    milestones: next,
    proposal,
  };
}

/**
 * Optional bridge to a local backend exposing:
 *   - POST `${apiBasePath}/run`    -> `{ ok: boolean, output?: string }`
 *   - GET  `${apiBasePath}/ledger` -> `LoopLedgerDocument`
 *   - PUT  `${apiBasePath}/ledger` -> saves `LoopLedgerDocument`
 * Gracefully degrades to offline/browser mode when no backend is running.
 */
export async function runEngineeringLoopCommand(
  script: 'init' | 'typecheck' | 'eng-loop' | 'test',
  apiBasePath = '/api/eng-loop'
): Promise<CliRunResult> {
  const commandMap: Record<typeof script, string> = {
    init: 'npm run eng-loop -- init',
    typecheck: 'npm run typecheck',
    'eng-loop': 'npm run eng-loop -- sync',
    test: 'npm test',
  };
  const command = commandMap[script];
  const timestamp = new Date().toISOString();

  try {
    const res = await fetch(`${apiBasePath}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script }),
    });
    if (!res.ok) {
      return {
        ok: false,
        command,
        output: `Local bridge returned HTTP ${res.status}. Ensure ${apiBasePath}/run is enabled.`,
        timestamp,
      };
    }
    const data = (await res.json()) as { ok?: boolean; output?: string };
    return {
      ok: Boolean(data.ok),
      command,
      output: data.output || 'Command finished without text output.',
      timestamp,
    };
  } catch {
    return {
      ok: false,
      command,
      output: [
        `Optional local CLI bridge (${apiBasePath}/run) is not connected.`,
        `Run directly in your project terminal:`,
        `  ${command}`,
      ].join('\n'),
      timestamp,
    };
  }
}

export async function readDiskLedgerIfAvailable(
  apiBasePath = '/api/eng-loop'
): Promise<LoopLedgerDocument | null> {
  try {
    const res = await fetch(`${apiBasePath}/ledger`, { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = await res.json();
    if (!validateLoopLedgerDocument(parsed).ok) return null;
    return parsed as LoopLedgerDocument;
  } catch {
    return null;
  }
}

export async function writeDiskLedgerIfAvailable(
  ledger: LoopLedgerDocument,
  apiBasePath = '/api/eng-loop'
): Promise<boolean> {
  try {
    const res = await fetch(`${apiBasePath}/ledger`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ledger, null, 2),
    });
    return res.ok;
  } catch {
    return false;
  }
}
