import type {
  LoopIssueRecord,
  LoopLedgerDocument,
  LoopSeverity,
} from './engineeringLoopCore';
import type { Milestone } from './roadmapEngine';

export interface FaultAuditReport {
  generatedAt: string;
  findings: Array<{
    id?: string;
    title: string;
    severity?: LoopSeverity;
    module?: string;
    summary?: string;
    filePaths?: string[];
  }>;
}

export interface CliRunResult {
  ok: boolean;
  command: string;
  output: string;
  timestamp: string;
}

export interface LoopExportsBundle {
  bugLedgerMd: string;
  ledgerJson: string;
}

const LEDGER_STORAGE_KEY = 'habino:engineering-loop-ledger:v1';
const FAULT_REPORT_STORAGE_KEY = 'habino:last-fault-audit-report:v1';
const ROADMAP_STORAGE_KEY = 'habino:roadmap-milestones:v1';

export const LOOP_UPDATED_EVENT = 'habino-engineering-loop-updated';
export const FAULT_AUDIT_UPDATED_EVENT = 'habino-fault-audit-updated';

function createDefaultLedger(): LoopLedgerDocument {
  const now = new Date().toISOString();
  return {
    project: 'habino-accounting',
    version: 1,
    updatedAt: now,
    issues: [],
  };
}

export function loadHabinoLoopLedger(): LoopLedgerDocument {
  try {
    const raw = window.localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return createDefaultLedger();
    const parsed = JSON.parse(raw) as LoopLedgerDocument;
    if (!Array.isArray(parsed.issues)) return createDefaultLedger();
    return {
      project: parsed.project || 'habino-accounting',
      version: parsed.version || 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      issues: parsed.issues,
    };
  } catch {
    return createDefaultLedger();
  }
}

export function saveHabinoLoopLedger(ledger: LoopLedgerDocument): void {
  const normalized: LoopLedgerDocument = {
    ...ledger,
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(normalized, null, 2));
    window.dispatchEvent(new CustomEvent(LOOP_UPDATED_EVENT, { detail: normalized }));
  } catch {
    // در صورت محدودیت فضای ذخیره‌سازی، خطا را خاموش نگه می‌داریم
  }
}

export function loadLastFaultAuditReport(): FaultAuditReport | null {
  try {
    const raw = window.localStorage.getItem(FAULT_REPORT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as FaultAuditReport;
  } catch {
    return null;
  }
}

export function mapFaultReportToProbes(report: FaultAuditReport) {
  return (report.findings || []).map((f, idx) => ({
    probeId: f.id || `probe-${idx + 1}`,
    title: f.title,
    severity: (f.severity || 'P1') as LoopSeverity,
    module: f.module || 'diagnostic',
    summary: f.summary || f.title,
    filePaths: f.filePaths || [],
  }));
}

export function buildHabinoLoopExports(ledger: LoopLedgerDocument): LoopExportsBundle {
  const lines: string[] = [
    `# BUG_LEDGER — ${ledger.project}`,
    '',
    `آخرین بروزرسانی: ${ledger.updatedAt}`,
    '',
    '| شناسه | شدت | وضعیت | ماژول | عنوان | تست رگرسیون | تأیید انسانی |',
    '| :--- | :--- | :--- | :--- | :--- | :---: | :---: |',
  ];

  for (const issue of ledger.issues) {
    lines.push(
      `| ${issue.bugId} | ${issue.severity} | ${issue.status} | ${issue.module} | ${issue.title.replace(/\|/g, '\\|')} | ${issue.regressionTestPassed ? '✅' : '❌'} | ${issue.humanApproved ? '✅' : '❌'} |`
    );
  }

  return {
    bugLedgerMd: lines.join('\n'),
    ledgerJson: JSON.stringify(ledger, null, 2),
  };
}

export function syncIssueToHabinoRoadmap(issue: LoopIssueRecord): {
  action: 'created' | 'updated';
  milestoneId: string;
  milestones: Milestone[];
} {
  let milestones: Milestone[] = [];
  try {
    const raw = window.localStorage.getItem(ROADMAP_STORAGE_KEY);
    if (raw) milestones = JSON.parse(raw) as Milestone[];
  } catch {
    milestones = [];
  }

  const targetId = issue.roadmapMilestoneId || `loop-${issue.bugId.toLowerCase()}`;
  const existingIdx = milestones.findIndex((m) => m.id === targetId);

  const nextMilestone: Milestone = {
    ...(existingIdx >= 0 ? milestones[existingIdx] : ({} as Milestone)),
    id: targetId,
    title: `[${issue.severity}] ${issue.title}`,
    status: issue.status === 'resolved' ? 'done' : 'in_progress',
    updatedAt: new Date().toISOString(),
  } as Milestone;

  if (existingIdx >= 0) {
    milestones[existingIdx] = nextMilestone;
  } else {
    milestones.push(nextMilestone);
  }

  try {
    window.localStorage.setItem(ROADMAP_STORAGE_KEY, JSON.stringify(milestones));
  } catch {
    // ignore storage errors
  }

  return {
    action: existingIdx >= 0 ? 'updated' : 'created',
    milestoneId: targetId,
    milestones,
  };
}

/**
 * پل اختیاری برای اجرای واقعی اسکریپت‌های ai-engineering-loop از طریق بک‌اند/میدل‌ور محلی.
 * اگر endpoint در دسترس نباشد، پیام راهنمای دقیق برمی‌گرداند.
 */
export async function runEngineeringLoopCommand(
  script: 'init' | 'typecheck' | 'eng-loop' | 'test'
): Promise<CliRunResult> {
  const commandMap: Record<typeof script, string> = {
    init: 'npm run eng-loop -- init',
    typecheck: 'npm run typecheck',
    'eng-loop': 'npm run eng-loop',
    test: 'npm test',
  };
  const command = commandMap[script];
  const timestamp = new Date().toISOString();

  try {
    const res = await fetch('/api/eng-loop/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script }),
    });

    if (!res.ok) {
      return {
        ok: false,
        command,
        output: `پاسخ ناموفق از پل محلی (HTTP ${res.status}). مطمئن شوید سرویس /api/eng-loop/run در مسیر ai-engineering-loop فعال است.`,
        timestamp,
      };
    }

    const data = (await res.json()) as { ok?: boolean; output?: string };
    return {
      ok: Boolean(data.ok),
      command,
      output: data.output || 'اجرا بدون خروجی متنی پایان یافت.',
      timestamp,
    };
  } catch {
    return {
      ok: false,
      command,
      output: [
        `پل اجرای مستقیم CLI (/api/eng-loop/run) در این محیط متصل نیست.`,
        `برای اجرای واقعی در PowerShell دستور زیر را بزنید:`,
        `cd "D:\\New folder (3)\\habino-accounting\\ai-engineering-loop"`,
        command,
      ].join('\n'),
      timestamp,
    };
  }
}

export async function readDiskLedgerIfAvailable(): Promise<LoopLedgerDocument | null> {
  try {
    const res = await fetch('/api/eng-loop/ledger', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as LoopLedgerDocument;
    if (!Array.isArray(data.issues)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function writeDiskLedgerIfAvailable(ledger: LoopLedgerDocument): Promise<boolean> {
  try {
    const res = await fetch('/api/eng-loop/ledger', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ledger, null, 2),
    });
    return res.ok;
  } catch {
    return false;
  }
}