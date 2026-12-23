import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  buildRoadmapSyncPlan,
  createEmptyLoopLedger,
  createManualLoopIssue,
  renderBugLedgerMarkdown,
  renderPromptQueueMarkdown,
  renderScopedPromptMarkdown,
  summarizeLoopLedger,
  transitionLoopIssueStatus,
  upsertIssuesFromProbes,
  validateLoopLedgerDocument,
  type LoopProjectConfig,
} from '../src/lib/engineeringLoopCore.ts';
import { mapFaultReportToProbes } from '../src/lib/habinoEngineeringLoopAdapter.ts';
import type { AutonomousFaultAuditReport } from '../src/lib/autonomousFaultDetectionEngine.ts';

const TEST_CONFIG: LoopProjectConfig = {
  projectId: 'test-project',
  projectName: 'پروژه تست حلقه',
  language: 'fa',
  verifyCommand: 'npm run verify:release',
  ruleDocs: ['AGENTS.md', 'RESOLVED_ISSUES_LEDGER.md'],
  promptOutputDir: 'artifacts/test-loop/prompts',
  ledgerOutputPath: 'artifacts/test-loop/BUG_LEDGER.generated.md',
  roadmapSyncOutputPath: 'artifacts/test-loop/ROADMAP_SYNC.generated.json',
};

function runCoreTests() {
  let ledger = createEmptyLoopLedger(TEST_CONFIG, '2026-12-20T00:00:00.000Z');
  assert.equal(validateLoopLedgerDocument(ledger).ok, true);
  assert.equal(summarizeLoopLedger(ledger).releaseGate, 'pass');

  // 1. Idempotent probe ingestion
  const firstIngest = upsertIssuesFromProbes(
    ledger,
    [
      {
        probeId: 'probe-trial-balance',
        title: 'عدم تراز آزمایشی',
        status: 'critical',
        module: 'accounting-core',
        layer: 'layer2_formula_fuzz',
        summary: 'اختلاف بدهکار و بستانکار در سناریوی تست',
        filePaths: ['src/lib/store.tsx'],
      },
      {
        probeId: 'probe-ok',
        title: 'سلامت چک',
        status: 'pass',
        module: 'checks',
        summary: 'بدون خطا',
      },
    ],
    { nowIso: '2026-12-20T01:00:00.000Z' }
  );
  assert.deepEqual(firstIngest.created, ['BUG-0001']);
  ledger = firstIngest.ledger;
  assert.equal(summarizeLoopLedger(ledger).releaseGate, 'blocked');
  assert.equal(summarizeLoopLedger(ledger).openP0, 1);

  const secondIngest = upsertIssuesFromProbes(
    ledger,
    [
      {
        probeId: 'probe-trial-balance',
        title: 'عدم تراز آزمایشی',
        status: 'critical',
        module: 'accounting-core',
        summary: 'اختلاف تکراری',
      },
    ],
    { nowIso: '2026-12-20T01:05:00.000Z' }
  );
  assert.deepEqual(secondIngest.created, []);
  assert.deepEqual(secondIngest.updated, ['BUG-0001']);
  assert.equal(secondIngest.ledger.issues[0].occurrenceCount, 2);
  ledger = secondIngest.ledger;

  // 2. Hard gate: cannot resolve without test + pass + human approval + rootCause + fixSummary
  const blockedNoEvidence = transitionLoopIssueStatus(ledger, 'BUG-0001', 'resolved', {});
  assert.equal(blockedNoEvidence.ok, false);
  assert.ok(blockedNoEvidence.errors.length >= 4);

  const blockedNoHumanApproval = transitionLoopIssueStatus(ledger, 'BUG-0001', 'resolved', {
    rootCause: 'خطای گرد کردن اعشار',
    fixSummary: 'استفاده از round2 واحد',
    regressionTestRef: 'npm run test:accounting',
    regressionTestPassed: true,
    humanApproved: false,
  });
  assert.equal(blockedNoHumanApproval.ok, false);
  assert.ok(blockedNoHumanApproval.errors.some((e) => e.toLowerCase().includes('human')));

  // 3. Passing probe while fix_in_progress nudges to awaiting_test (never auto-closes)
  const inProgress = transitionLoopIssueStatus(ledger, 'BUG-0001', 'fix_in_progress');
  assert.equal(inProgress.ok, true);
  const nudged = upsertIssuesFromProbes(inProgress.ledger, [
    {
      probeId: 'probe-trial-balance',
      title: 'عدم تراز آزمایشی',
      status: 'pass',
      module: 'accounting-core',
      summary: 'پاس شد',
    },
  ]);
  assert.deepEqual(nudged.autoAwaitingTest, ['BUG-0001']);
  assert.equal(nudged.ledger.issues[0].status, 'awaiting_test');
  ledger = nudged.ledger;

  // 4. Proper gated resolution succeeds
  const resolved = transitionLoopIssueStatus(ledger, 'BUG-0001', 'resolved', {
    rootCause: 'خطای گرد کردن اعشار',
    fixSummary: 'استفاده از round2 واحد',
    regressionTestRef: 'npm run test:accounting',
    regressionTestPassed: true,
    humanApproved: true,
    approvedBy: 'Farid Tehrani',
  });
  assert.equal(resolved.ok, true);
  ledger = resolved.ledger;
  assert.equal(summarizeLoopLedger(ledger).releaseGate, 'pass');

  // 5. Regression reopen when previously resolved probe fails again
  const reopened = upsertIssuesFromProbes(ledger, [
    {
      probeId: 'probe-trial-balance',
      title: 'عدم تراز آزمایشی',
      status: 'warning',
      module: 'accounting-core',
      summary: 'هشدار بازگشت',
    },
  ]);
  assert.deepEqual(reopened.reopened, ['BUG-0001']);
  assert.equal(reopened.ledger.issues[0].status, 'detected');
  assert.equal(reopened.ledger.issues[0].reopenCount, 1);
  assert.equal(reopened.ledger.issues[0].humanApproved, false);
  ledger = reopened.ledger;

  // 6. Manual issue + deterministic Markdown & Roadmap sync outputs
  const added = createManualLoopIssue(ledger, {
    title: 'بررسی عنوان صفحه کدینگ',
    severity: 'P2',
    module: 'ledger-ui',
    summary: 'هماهنگی عنوان هدر',
    filePaths: ['src/components/ChartOfAccountsView.tsx'],
    roadmapMilestoneId: 'm-10',
  });
  ledger = added.ledger;
  const promptMd = renderScopedPromptMarkdown(added.issue, ledger.project);
  assert.ok(promptMd.includes('BUG-0002'));
  assert.ok(promptMd.includes('src/components/ChartOfAccountsView.tsx'));
  assert.ok(promptMd.includes('No Test, No Close'));

  const bugMd = renderBugLedgerMarkdown(ledger);
  assert.ok(bugMd.includes('BUG-0001'));
  assert.ok(bugMd.includes('BUG-0002'));

  const queueMd = renderPromptQueueMarkdown(ledger);
  assert.ok(queueMd.includes('BUG-0001'));
  assert.ok(queueMd.includes('BUG-0002'));

  const syncPlan = buildRoadmapSyncPlan(ledger);
  const linked = syncPlan.find((p) => p.bugId === 'BUG-0002');
  assert.equal(linked?.action, 'update_status');
  assert.equal(linked?.roadmapMilestoneId, 'm-10');

  // 7. Habino adapter maps AutonomousFaultAuditReport correctly
  const fakeReport = {
    runId: 'run-test',
    generatedAt: '2026-12-20T02:00:00.000Z',
    tenantId: 't1',
    overallStatus: 'warning',
    totalProbes: 1,
    passedProbes: 0,
    warningProbes: 1,
    criticalProbes: 0,
    fuzzIterationsExecuted: 10,
    fuzzSeed: 42,
    durationMs: 12,
    layers: [
      {
        id: 'layer1_sync_roundtrip',
        titleFa: 'لایه ۱',
        subtitleFa: 'همگام‌سازی',
        status: 'warning',
        passedCount: 0,
        warningCount: 1,
        criticalCount: 0,
        durationMs: 12,
        probes: [
          {
            id: 'sync-roundtrip-1',
            layer: 'layer1_sync_roundtrip',
            titleFa: 'تأخیر تبدیل رکورد ابری',
            status: 'warning',
            durationMs: 12,
            summaryFa: 'تبدیل ناقص یک فیلد اختیاری',
            details: ['فیلد note تهی بود'],
            reproductionBundle: { rowId: 'r-1' },
          },
        ],
      },
    ],
    liveCrossModuleReport: {} as AutonomousFaultAuditReport['liveCrossModuleReport'],
    watchdogHistory: [],
    severityTier: 'P1',
    releaseGateSummary: { tier: 'P1', blocked: false, criticalCount: 0, warningCount: 1 },
  } satisfies AutonomousFaultAuditReport;

  const mapped = mapFaultReportToProbes(fakeReport);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].module, 'sync-engine');
  assert.ok(mapped[0].filePaths?.includes('src/lib/supabaseSyncEngine.ts'));
}

function runCliSmokeTest() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'habino-eng-loop-'));
  const ledgerPath = path.join(tmpDir, 'ledger.json');
  const outDir = path.join(tmpDir, 'out');
  const faultInput = path.join(tmpDir, 'fault.json');
  fs.writeFileSync(
    faultInput,
    JSON.stringify({
      layers: [
        {
          id: 'layer2_formula_fuzz',
          probes: [
            {
              id: 'cli-probe-1',
              layer: 'layer2_formula_fuzz',
              titleFa: 'خطای آزمایشی CLI',
              status: 'critical',
              summaryFa: 'بررسی گیت CLI',
            },
          ],
        },
      ],
    }),
    'utf8'
  );

  const runCli = (args: string[]) =>
    spawnSync(process.execPath, [
      path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'scripts/eng-loop.ts',
      ...args,
    ], {
      encoding: 'utf8',
      cwd: process.cwd(),
    });

  try {
    const initRes = runCli(['init', '--ledger', ledgerPath, '--out-dir', outDir]);
    assert.equal(initRes.status, 0, initRes.stderr);

    const ingestRes = runCli(['ingest-qa', '--ledger', ledgerPath, '--out-dir', outDir, '--input', faultInput]);
    assert.equal(ingestRes.status, 0, ingestRes.stderr);
    assert.ok(ingestRes.stdout.includes('BUG-0001'));

    // Strict status must exit non-zero with open P0
    const strictBlocked = runCli(['status', '--ledger', ledgerPath, '--strict']);
    assert.equal(strictBlocked.status, 2);

    // Resolve without approval must fail (exit 2)
    const blockedResolve = runCli([
      'resolve',
      '--ledger', ledgerPath,
      '--out-dir', outDir,
      '--bug', 'BUG-0001',
      '--root-cause', 'cause',
      '--fix', 'fix',
      '--test', 'npm run test:eng-loop',
      '--passed', 'true',
    ]);
    assert.equal(blockedResolve.status, 2);

    // Resolve with full gate evidence must pass
    const okResolve = runCli([
      'resolve',
      '--ledger', ledgerPath,
      '--out-dir', outDir,
      '--bug', 'BUG-0001',
      '--root-cause', 'cause',
      '--fix', 'fix',
      '--test', 'npm run test:eng-loop',
      '--passed', 'true',
      '--approved', 'true',
      '--approved-by', 'Test Reviewer',
    ]);
    assert.equal(okResolve.status, 0, okResolve.stderr);

    // Strict status must pass now
    const strictPass = runCli(['status', '--ledger', ledgerPath, '--strict']);
    assert.equal(strictPass.status, 0, strictPass.stderr);

    // Generated Markdown artifacts exist
    assert.equal(fs.existsSync(path.join(outDir, 'BUG_LEDGER.generated.md')), true);
    assert.equal(fs.existsSync(path.join(outDir, 'PROMPT_QUEUE.generated.md')), true);
    assert.equal(fs.existsSync(path.join(outDir, 'ROADMAP_SYNC.generated.json')), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runCoreTests();
runCliSmokeTest();
console.log('ALL ENGINEERING LOOP CORE + CLI TESTS PASSED.');
