import type { AutonomousFaultAuditReport, FaultLayerId } from './autonomousFaultDetectionEngine';
import {
  createEmptyLoopLedger,
  renderBugLedgerMarkdown,
  renderPromptQueueMarkdown,
  renderScopedPromptMarkdown,
  buildRoadmapSyncPlan,
  validateLoopLedgerDocument,
  type ExternalFaultProbeInput,
  type LoopIssueRecord,
  type LoopLedgerDocument,
  type LoopProjectConfig,
  type RoadmapSyncProposal,
} from './engineeringLoopCore';
import {
  ROADMAP_PHASES,
  addCustomMilestone,
  getStoredRoadmapMilestones,
  updateMilestoneStatus,
  type Milestone,
  type MilestoneCategory,
  type MilestoneStatus,
} from './roadmapEngine';

export const HABINO_LOOP_STORAGE_KEY = 'habino_engineering_loop_ledger_v1';
export const HABINO_LAST_FAULT_REPORT_KEY = 'habino_last_fault_audit_report_v1';

export const HABINO_LOOP_CONFIG: LoopProjectConfig = {
  projectId: 'habino-accounting',
  projectName: 'هابینو حسابداری',
  language: 'fa',
  verifyCommand: 'npm run verify:release',
  ruleDocs: [
    'AGENTS.md',
    'HABINO_KNOWLEDGE_BASE.md',
    'RESOLVED_ISSUES_LEDGER.md',
    'docs/BUG_NOTEBOOK.md',
  ],
  promptOutputDir: 'artifacts/engineering-loop/prompts',
  ledgerOutputPath: 'artifacts/engineering-loop/BUG_LEDGER.generated.md',
  roadmapSyncOutputPath: 'artifacts/engineering-loop/ROADMAP_SYNC.generated.json',
};

interface LayerDefaultMapping {
  module: string;
  filePaths: string[];
  rulesRef: string[];
  category: MilestoneCategory;
}

const LAYER_MAPPINGS: Record<FaultLayerId, LayerDefaultMapping> = {
  layer1_sync_roundtrip: {
    module: 'sync-engine',
    filePaths: ['src/lib/supabaseSyncEngine.ts', 'src/lib/conflictResolutionEngine.ts'],
    rulesRef: ['RESOLVED_ISSUES_LEDGER.md'],
    category: 'multitenancy',
  },
  layer2_formula_fuzz: {
    module: 'accounting-core',
    filePaths: ['src/lib/store.tsx', 'src/lib/bankCardexEngine.ts'],
    rulesRef: ['HABINO_KNOWLEDGE_BASE.md', 'RESOLVED_ISSUES_LEDGER.md'],
    category: 'accounting_ledger',
  },
  layer3_cross_module_watchdog: {
    module: 'cross-module-audit',
    filePaths: ['src/lib/autonomousFaultDetectionEngine.ts', 'src/lib/store.tsx'],
    rulesRef: ['AGENTS.md', 'RESOLVED_ISSUES_LEDGER.md'],
    category: 'accounting_ledger',
  },
  layer4_roles_and_viewport: {
    module: 'roles-and-ui',
    filePaths: ['src/App.tsx', 'src/components/SecurityGate.tsx'],
    rulesRef: ['AGENTS.md', 'RESOLVED_ISSUES_LEDGER.md'],
    category: 'architecture',
  },
};

export function mapFaultReportToProbes(report: AutonomousFaultAuditReport): ExternalFaultProbeInput[] {
  const probes: ExternalFaultProbeInput[] = [];
  for (const layer of report.layers) {
    const mapping = LAYER_MAPPINGS[layer.id];
    for (const probe of layer.probes) {
      probes.push({
        probeId: probe.id,
        title: probe.titleFa,
        status: probe.status,
        module: mapping?.module || layer.id,
        layer: layer.id,
        summary: [probe.summaryFa, ...probe.details.slice(0, 3)].filter(Boolean).join(' | '),
        filePaths: mapping?.filePaths || [],
        rulesRef: mapping?.rulesRef || [],
        reproductionBundle: probe.reproductionBundle
          ? {
              summary: probe.summaryFa,
              steps: probe.details,
              payload: probe.reproductionBundle,
            }
          : undefined,
      });
    }
  }
  return probes;
}

export function loadHabinoLoopLedger(): LoopLedgerDocument {
  if (typeof window === 'undefined') {
    return createEmptyLoopLedger(HABINO_LOOP_CONFIG);
  }
  try {
    const raw = window.localStorage.getItem(HABINO_LOOP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (validateLoopLedgerDocument(parsed).ok) {
        return parsed as LoopLedgerDocument;
      }
    }
  } catch (err) {
    console.warn('Could not load engineering loop ledger from localStorage:', err);
  }
  return createEmptyLoopLedger(HABINO_LOOP_CONFIG);
}

export function saveHabinoLoopLedger(ledger: LoopLedgerDocument): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HABINO_LOOP_STORAGE_KEY, JSON.stringify(ledger));
    window.dispatchEvent(new CustomEvent('habino-engineering-loop-updated'));
  } catch (err) {
    console.warn('Could not save engineering loop ledger to localStorage:', err);
  }
}

export function saveLastFaultAuditReport(report: AutonomousFaultAuditReport): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HABINO_LAST_FAULT_REPORT_KEY, JSON.stringify(report));
    window.dispatchEvent(new CustomEvent('habino-fault-audit-updated'));
  } catch (err) {
    console.warn('Could not cache last fault audit report:', err);
  }
}

export function loadLastFaultAuditReport(): AutonomousFaultAuditReport | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(HABINO_LAST_FAULT_REPORT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.layers) && parsed.runId) {
      return parsed as AutonomousFaultAuditReport;
    }
  } catch {
    // ignore corrupted cache
  }
  return null;
}

function mapProposedStatusToMilestoneStatus(status: RoadmapSyncProposal['proposedStatus']): MilestoneStatus {
  if (status === 'completed') return 'completed';
  if (status === 'in_progress') return 'in_progress';
  if (status === 'blocked') return 'under_review';
  return 'planned';
}

function inferMilestoneCategory(issue: LoopIssueRecord): MilestoneCategory {
  if (issue.layer && issue.layer in LAYER_MAPPINGS) {
    return LAYER_MAPPINGS[issue.layer as FaultLayerId].category;
  }
  if (issue.module.includes('ledger') || issue.module.includes('accounting')) return 'accounting_ledger';
  if (issue.module.includes('sync') || issue.module.includes('tenant')) return 'multitenancy';
  return 'architecture';
}

export function syncIssueToHabinoRoadmap(issue: LoopIssueRecord): {
  milestones: Milestone[];
  milestoneId: string;
  action: 'updated' | 'created';
} {
  const current = getStoredRoadmapMilestones();
  const plan = buildRoadmapSyncPlan({
    schemaVersion: '1.0.0',
    project: HABINO_LOOP_CONFIG,
    updatedAt: issue.updatedAt,
    sequence: 1,
    issues: [issue],
  })[0];

  const mappedStatus = mapProposedStatusToMilestoneStatus(plan.proposedStatus);
  const existing = issue.roadmapMilestoneId
    ? current.find((m) => m.id === issue.roadmapMilestoneId)
    : current.find((m) => m.title.startsWith(`${issue.bugId}:`));

  if (existing) {
    const updated = updateMilestoneStatus(existing.id, mappedStatus, undefined, current);
    return { milestones: updated, milestoneId: existing.id, action: 'updated' };
  }

  const defaultPhaseId = ROADMAP_PHASES[ROADMAP_PHASES.length - 1]?.id || 'phase-v1';
  const created = addCustomMilestone({
    title: `${issue.bugId}: ${issue.title}`,
    phaseId: defaultPhaseId,
    category: inferMilestoneCategory(issue),
    priority: issue.severity,
    complexity: issue.severity === 'P0' ? 'high' : 'medium',
    description: issue.summary || issue.title,
    rationale: plan.reason,
    kpiTarget: issue.regressionTestRef ? `تست رگرسیون: ${issue.regressionTestRef}` : 'ثبت و پاس شدن تست رگرسیون',
    techStack: issue.filePaths.slice(0, 4),
    assignee: 'تیم مهندسی / حلقه عیب‌یابی',
  });

  const synced =
    mappedStatus === 'planned'
      ? getStoredRoadmapMilestones()
      : updateMilestoneStatus(created.id, mappedStatus);

  return { milestones: synced, milestoneId: created.id, action: 'created' };
}

export function buildHabinoLoopExports(ledger: LoopLedgerDocument) {
  return {
    ledgerJson: `${JSON.stringify(ledger, null, 2)}\n`,
    bugLedgerMd: renderBugLedgerMarkdown(ledger),
    promptQueueMd: renderPromptQueueMarkdown(ledger),
    roadmapSyncJson: `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        projectId: ledger.project.projectId,
        proposals: buildRoadmapSyncPlan(ledger),
      },
      null,
      2
    )}\n`,
    renderPromptFor: (issue: LoopIssueRecord) => renderScopedPromptMarkdown(issue, ledger.project),
  };
}
