import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from './engineeringLoopCore.ts';
import {
  createDefaultLoopLedger,
  parseFaultReportJson,
} from '../dashboard/loopDashboardAdapter.ts';
import { runUiAudits } from './uiAudits.ts';
import {
  createSeededRng,
  formatScenarioReportMarkdown,
  runScenarioSuite,
  scenarioFailuresToFindings,
  type ScenarioDefinition,
} from './scenarioRunner.ts';
import {
  approveLearnedRule,
  captureDiscoveryRule,
  createEmptyLearnedRulesStore,
  deprecateLearnedRule,
  dryRunLearnedRules,
  exportPortableRulesPack,
  promoteBugToDraftRule,
  recordLearnedRuleFeedback,
  summarizeLearnedRules,
} from './learningEngine.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const tsxCliPath = path.resolve(testDir, '../node_modules/tsx/dist/cli.mjs');
const runTsxCli = (args: string[], cwd = process.cwd()) =>
  spawnSync(process.execPath, [tsxCliPath, ...args], { cwd, encoding: 'utf8' });

const TEST_CONFIG: LoopProjectConfig = {
  projectId: 'sample-app',
  projectName: 'Sample App',
  language: 'en',
  verifyCommand: 'npm test',
  ruleDocs: ['AGENTS.md', 'README.md'],
  promptOutputDir: 'artifacts/test-loop/prompts',
  ledgerOutputPath: 'artifacts/test-loop/BUG_LEDGER.generated.md',
  roadmapSyncOutputPath: 'artifacts/test-loop/ROADMAP_SYNC.generated.json',
};

function runCoreTests() {
  let ledger = createEmptyLoopLedger(TEST_CONFIG, '2026-12-20T00:00:00.000Z');
  assert.equal(validateLoopLedgerDocument(ledger).ok, true);
  assert.equal(summarizeLoopLedger(ledger).releaseGate, 'pass');

  const first = upsertIssuesFromProbes(ledger, [
    {
      probeId: 'probe-auth-timeout',
      title: 'Refresh token timeout',
      status: 'critical',
      module: 'auth',
      summary: 'Exceeded 5000ms threshold',
      filePaths: ['src/auth.ts'],
    },
    {
      probeId: 'probe-health-ok',
      title: 'Health ok',
      status: 'pass',
      module: 'api',
      summary: 'Healthy',
    },
  ]);
  assert.deepEqual(first.created, ['BUG-0001']);
  ledger = first.ledger;
  assert.equal(summarizeLoopLedger(ledger).releaseGate, 'blocked');

  const second = upsertIssuesFromProbes(ledger, [
    {
      probeId: 'probe-auth-timeout',
      title: 'Refresh token timeout',
      status: 'critical',
      module: 'auth',
      summary: 'Still timing out',
    },
  ]);
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.updated, ['BUG-0001']);
  assert.equal(second.ledger.issues[0].occurrenceCount, 2);
  ledger = second.ledger;

  const blocked = transitionLoopIssueStatus(ledger, 'BUG-0001', 'resolved', {});
  assert.equal(blocked.ok, false);

  const inProgress = transitionLoopIssueStatus(ledger, 'BUG-0001', 'fix_in_progress');
  assert.equal(inProgress.ok, true);
  const nudged = upsertIssuesFromProbes(inProgress.ledger, [
    {
      probeId: 'probe-auth-timeout',
      title: 'Refresh token timeout',
      status: 'pass',
      module: 'auth',
      summary: 'Passed now',
    },
  ]);
  assert.equal(nudged.ledger.issues[0].status, 'awaiting_test');
  ledger = nudged.ledger;

  const resolved = transitionLoopIssueStatus(ledger, 'BUG-0001', 'resolved', {
    rootCause: 'Missing AbortController timeout',
    fixSummary: 'Added request timeout and backoff',
    regressionTestRef: 'npm test -- auth',
    regressionTestPassed: true,
    humanApproved: true,
    approvedBy: 'Maintainer',
  });
  assert.equal(resolved.ok, true);
  assert.equal(summarizeLoopLedger(resolved.ledger).releaseGate, 'pass');

  const reopened = upsertIssuesFromProbes(resolved.ledger, [
    {
      probeId: 'probe-auth-timeout',
      title: 'Refresh token timeout',
      status: 'warning',
      module: 'auth',
      summary: 'Latency regressed',
    },
  ]);
  assert.deepEqual(reopened.reopened, ['BUG-0001']);
  assert.equal(reopened.ledger.issues[0].reopenCount, 1);

  const manual = createManualLoopIssue(reopened.ledger, {
    title: 'Missing aria-label',
    severity: 'P2',
    module: 'ui',
    summary: 'Add accessible label to search input',
    filePaths: ['src/Header.tsx'],
    roadmapMilestoneId: 'm-ui-1',
  });

  assert.ok(renderScopedPromptMarkdown(manual.issue, TEST_CONFIG).includes('BUG-0002'));
  assert.ok(renderBugLedgerMarkdown(manual.ledger).includes('BUG-0001'));
  assert.ok(renderPromptQueueMarkdown(manual.ledger).includes('BUG-0002'));
  assert.equal(buildRoadmapSyncPlan(manual.ledger).find((p) => p.bugId === 'BUG-0002')?.action, 'update_status');
}

function runCliSmokeTest() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-eng-loop-'));
  const ledgerPath = path.join(tmpDir, 'ledger.json');
  const outDir = path.join(tmpDir, 'out');
  const sampleReport = path.resolve(testDir, '../examples/sample-fault-report.json');
  const cliPath = path.resolve(testDir, './cli.ts');

  const runCli = (args: string[]) => runTsxCli([cliPath, ...args]);

  try {
    const initRes = runCli(['init', '--ledger', ledgerPath, '--out-dir', outDir, '--lang', 'en']);
    assert.equal(initRes.status, 0, initRes.stderr);

    const ingestRes = runCli(['ingest-qa', '--ledger', ledgerPath, '--out-dir', outDir, '--input', sampleReport]);
    assert.equal(ingestRes.status, 0, ingestRes.stderr);
    assert.ok(ingestRes.stdout.includes('BUG-0001'));

    const strictBlocked = runCli(['status', '--ledger', ledgerPath, '--strict']);
    assert.equal(strictBlocked.status, 2);

    const okResolve = runCli([
      'resolve',
      '--ledger', ledgerPath,
      '--out-dir', outDir,
      '--bug', 'BUG-0001',
      '--root-cause', 'Unbounded retry loop',
      '--fix', 'Added bounded backoff',
      '--test', 'npm test',
      '--passed', 'true',
      '--approved', 'true',
      '--approved-by', 'Reviewer',
    ]);
    assert.equal(okResolve.status, 0, okResolve.stderr);

    const strictPass = runCli(['status', '--ledger', ledgerPath, '--strict']);
    assert.equal(strictPass.status, 0, strictPass.stderr);

    assert.equal(fs.existsSync(path.join(outDir, 'BUG_LEDGER.generated.md')), true);
    assert.equal(fs.existsSync(path.join(outDir, 'PROMPT_QUEUE.generated.md')), true);
    assert.equal(fs.existsSync(path.join(outDir, 'ROADMAP_SYNC.generated.json')), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runDashboardAdapterTests() {
  const def = createDefaultLoopLedger('en', { projectId: 'demo', projectName: 'Demo' });
  assert.equal(validateLoopLedgerDocument(def).ok, true);
  assert.equal(def.project.projectId, 'demo');

  // findings[] shape
  const fromFindings = parseFaultReportJson({
    findings: [
      { id: 'f-1', title: 'Crash on empty input', severity: 'P0', module: 'parser', filePaths: ['src/parse.ts'] },
    ],
  });
  assert.equal(fromFindings.length, 1);
  assert.equal(fromFindings[0].status, 'critical');
  assert.equal(fromFindings[0].probeId, 'f-1');

  // layers[].probes[] shape
  const fromLayers = parseFaultReportJson({
    layers: [{ id: 'api', probes: [{ id: 'p-1', title: 'Slow', status: 'warning', summary: '800ms' }] }],
  });
  assert.equal(fromLayers.length, 1);
  assert.equal(fromLayers[0].status, 'warning');

  // checks[] shape
  const fromChecks = parseFaultReportJson({
    checks: [{ id: 'c-1', name: 'Lint', passed: false, error: 'syntax error' }],
  });
  assert.equal(fromChecks.length, 1);
  assert.equal(fromChecks[0].status, 'critical');
}

function runUiAuditTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'loopguard-ui-audit-'));
  const compDir = path.join(tmpDir, 'components');
  fs.mkdirSync(compDir, { recursive: true });
  const cssPath = path.join(tmpDir, 'styles.css');
  const cliPath = path.resolve(testDir, './cli.ts');

  try {
    // 1. Bad fixtures: mislabeled buyPrice, sr-only buy input, printable bg-white without dark text, bare <td>, unguarded CSS exclusion.
    fs.writeFileSync(
      path.join(compDir, 'BadForm.tsx'),
      `export function BadForm() {
        return (
          <>
            <label htmlFor="item-buy-price">قیمت فروش</label>
            <input id="item-buy-price" value={buyPrice} onChange={() => {}} />
            <label htmlFor="unit-cost-price" className="sr-only">Unit Cost</label>
            <input id="unit-cost-price" value={unitCost} onChange={() => {}} />
          </>
        );
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadPrint.tsx'),
      `export function BadPrint() {
        return (
          <div id="printable-receipt" data-invoice-isolated="true" className="bg-white p-4">
            <table><tbody><tr><td className="p-2 font-mono">120</td></tr></tbody></table>
          </div>
        );
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadTable.tsx'),
      `export function BadTable() {
        return <table><thead><tr><th className="p-2">شرح سند</th><th className="p-2">Description</th></tr></thead></table>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadMenu.tsx'),
      `export function BadMenu() {
        return <details><summary>Menu</summary><div className="absolute left-0 top-full shadow-xl"><button>PDF</button></div></details>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadExport.ts'),
      `export function badExport(canvas: HTMLCanvasElement, blob: Blob) {
        const opts = { allowTaint: true, useCORS: true };
        const imgData = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = 'out.png';
        link.href = imgData;
        const url = URL.createObjectURL(blob);
        link.click();
        URL.revokeObjectURL(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        return opts;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadModalForm.tsx'),
      `export function BadModalForm({ onClose }: { onClose: () => void }) {
        const saveNote = async (e: any) => {
          e.preventDefault();
          return onClose ? undefined : null;
        };
        return <ModalPortal onClose={onClose}><form onSubmit={saveNote}><button type="submit">Save</button></form></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BatchModalForm.tsx'),
      `export function BatchModalForm({ onClose }: { onClose: () => void }) {
        const addNext = async (e: any) => {
          e.preventDefault();
          return true;
        };
        return <ModalPortal onClose={onClose}><form data-keep-open-on-submit="true" onSubmit={addNext}><button type="submit">Add</button></form></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadButton.tsx'),
      `export function BadButton() {
        return <button onClick={() => 1 > 0} className="px-4 py-2.5 text-sm rounded-xl bg-blue-600">Create</button>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadTablePill.tsx'),
      `export function BadTablePill() {
        return <table><tbody><tr><td><span className="inline-flex px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700">Pending</span></td></tr></tbody></table>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'HeroButton.tsx'),
      `export function HeroButton() {
        return <button data-hero-cta="true" className="px-6 py-3.5 rounded-2xl shadow-lg">Start</button>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadModalPortal.tsx'),
      `export function ModalPortal({ children }: { children: any }) {
        return createPortal(<div data-modal-portal="true" data-allow-raw-portal="true">{children}</div>, document.body);
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadBodyOnlyLock.tsx'),
      `export function BadBodyOnlyLock() {
        document.body.style.overflow = 'hidden';
        return <div className="fixed inset-0 bg-slate-900/60" />;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadRawBackdrop.tsx'),
      `export function BadRawBackdrop() {
        return <div className="fixed inset-0 z-50 bg-slate-950/60"><p>Hi</p></div>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadFullscreenPortal.tsx'),
      `export function BadFullscreenPortal({ isMaximized }: { isMaximized: boolean }) {
        return <ModalPortal className="fixed inset-0 z-[90] p-4 sm:p-6"><div>{isMaximized ? 'full' : 'normal'}</div></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadPaddingConflict.tsx'),
      `export function BadPaddingConflict({ isMaximized }: { isMaximized: boolean }) {
        return <ModalPortal className={\`fixed inset-0 z-[90] bg-slate-900/60 p-4 sm:p-6 \${isMaximized ? 'p-0' : ''}\`}><div /></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadSurface.tsx'),
      `export function BadSurface() {
        return <article className="bg-white shadow-2xl rounded-3xl animate-ping">Card</article>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'GoodSurfaceOverride.tsx'),
      `export function GoodSurfaceOverride() {
        return <article data-allow-surface-override="true" className="bg-white">Paper</article>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadDialogs.tsx'),
      `export function BadDialogs() {
        window.confirm('Delete?');
        return createPortal(<div>Toast</div>, document.body);
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'GoodRawPortal.tsx'),
      `export function GoodRawPortal() {
        return createPortal(<div data-allow-raw-portal="true">Print</div>, document.body);
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadDelete.tsx'),
      `export function BadDelete() {
        const handleDeleteRecord = () => deleteRecord('record');
        return <button onClick={() => handleDeleteRecord()}>Delete</button>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'GoodDelete.tsx'),
      `export function GoodDelete() {
        const handleDeleteRecord = () => deleteRecord('record');
        return <><button onClick={() => setPendingDelete('record')}>Delete</button><ConfirmDialog onConfirm={handleDeleteRecord} /></>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      cssPath,
      `:root[data-view='app'] :where(.text-slate-900):not([data-invoice-isolated="true"] *) { color: var(--ink) !important; }
       .legacy-card { background: linear-gradient(135deg, #fff, #eee); box-shadow: 0 16px 34px rgb(0 0 0 / 15%) inset; }`,
      'utf8'
    );

    const badReport = runUiAudits({ rootDir: tmpDir, targetDir: 'components', cssFiles: ['styles.css'] });
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-form-price-label-integrity' && f.message.includes('mislabeled')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-form-price-label-integrity' && f.message.includes('sr-only')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-isolated-paper-dark-contrast' && f.message.includes('bg-white')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-isolated-paper-dark-contrast' && f.message.includes('<td>')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-isolated-paper-dark-contrast' && f.message.includes('CSS')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-table-description-horizontal-width' && f.message.includes('شرح سند')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-table-description-horizontal-width' && f.message.includes('Description')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-floating-dropdown-auto-close' && f.message.includes('<details>')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-floating-dropdown-auto-close' && f.message.includes('outside-click')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-floating-dropdown-auto-close' && f.message.includes('Escape')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-export-download-hygiene' && f.message.includes('allowTaint')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-export-download-hygiene' && f.message.includes('URL.revokeObjectURL')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-export-download-hygiene' && f.message.includes('1500ms')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-export-download-hygiene' && f.message.includes('data-URL')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-modal-form-close-on-submit' && f.file.includes('BadModalForm.tsx')));
    assert.ok(!badReport.findings.some((f) => f.ruleId === 'ui-modal-form-close-on-submit' && f.file.includes('BatchModalForm.tsx')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-oversized-action-button' && f.file.includes('BadButton.tsx')));
    assert.ok(!badReport.findings.some((f) => f.ruleId === 'ui-oversized-action-button' && f.file.includes('HeroButton.tsx')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-table-status-highlight-pill' && f.file.includes('BadTablePill.tsx')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-modal-background-scroll-lock' && f.file.includes('BadModalPortal.tsx') && f.message.includes('documentElement')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-modal-background-scroll-lock' && f.file.includes('BadModalPortal.tsx') && f.message.includes('ref-counted')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-modal-background-scroll-lock' && f.file.includes('BadBodyOnlyLock.tsx')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-modal-background-scroll-lock' && f.file.includes('BadRawBackdrop.tsx')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-modal-background-scroll-lock' && f.file.includes('styles.css')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-fullscreen-modal-isolation' && f.file.includes('BadFullscreenPortal.tsx') && f.message.includes('bg-*')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-fullscreen-modal-isolation' && f.file.includes('BadFullscreenPortal.tsx') && f.message.includes('static non-zero padding')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-fullscreen-modal-isolation' && f.file.includes('BadPaddingConflict.tsx') && f.message.includes('overrides p-0')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-minimal-surface-token-alignment' && f.file.includes('BadSurface.tsx')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-minimal-surface-token-alignment' && f.file.includes('styles.css')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-native-dialog-and-raw-portal' && f.file.includes('BadDialogs.tsx') && f.message.includes('Native browser dialog')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-native-dialog-and-raw-portal' && f.file.includes('BadDialogs.tsx') && f.message.includes('Direct createPortal')));
    assert.ok(badReport.findings.some((f) => f.ruleId === 'ui-unconfirmed-destructive-delete' && f.file.includes('BadDelete.tsx')));
    assert.ok(!badReport.findings.some((f) => f.file.includes('GoodSurfaceOverride.tsx') && f.ruleId === 'ui-minimal-surface-token-alignment'));
    assert.ok(!badReport.findings.some((f) => f.file.includes('GoodRawPortal.tsx') && f.ruleId === 'ui-native-dialog-and-raw-portal'));
    assert.ok(!badReport.findings.some((f) => f.file.includes('GoodDelete.tsx') && f.ruleId === 'ui-unconfirmed-destructive-delete'));
    assert.equal(
      badReport.layers.flatMap((layer) => layer.probes).find((probe) => probe.probeId === 'ui-minimal-surface-token-alignment')?.status,
      'warning'
    );
    const criticalReport = runUiAudits({
      rootDir: tmpDir,
      targetDir: 'components',
      cssFiles: ['styles.css'],
      newRuleSeverity: 'critical',
    });
    assert.ok(criticalReport.findings.some((f) => f.ruleId === 'ui-minimal-surface-token-alignment' && f.severity === 'critical'));
    assert.equal(
      criticalReport.layers.flatMap((layer) => layer.probes).find((probe) => probe.probeId === 'ui-native-dialog-and-raw-portal')?.status,
      'critical'
    );
    const criticalReportPath = path.join(tmpDir, 'critical-ui-report.json');
    const criticalScan = runTsxCli(
      [cliPath, 'scan-ui', '--dir', 'components', '--css', 'styles.css', '--new-ui-audit-severity', 'critical', '--out', criticalReportPath],
      tmpDir
    );
    assert.equal(criticalScan.status, 0, criticalScan.stderr);
    const criticalCliReport = JSON.parse(fs.readFileSync(criticalReportPath, 'utf8')) as ReturnType<typeof runUiAudits>;
    assert.equal(
      criticalCliReport.layers.flatMap((layer) => layer.probes).find((probe) => probe.probeId === 'ui-minimal-surface-token-alignment')?.status,
      'critical'
    );

    // CLI scan-ui --strict exits with code 2 when issues exist and ingests cleanly into ledger.json
    const ledgerPath = path.join(tmpDir, 'ledger.json');
    const outDir = path.join(tmpDir, 'out');
    runTsxCli([cliPath, 'init', '--ledger', ledgerPath, '--out-dir', outDir, '--lang', 'en'], tmpDir);
    const strictFail = runTsxCli(
      [cliPath, 'scan-ui', '--dir', 'components', '--css', 'styles.css', '--ingest', '--strict', '--ledger', ledgerPath, '--out-dir', outDir],
      tmpDir
    );
    assert.equal(strictFail.status, 2);
    assert.ok(strictFail.stdout.includes('BUG-0001'));

    // 2. Fixed fixtures: zero findings & CLI --strict passes.
    fs.writeFileSync(
      path.join(compDir, 'BadForm.tsx'),
      `export function GoodForm() {
        return (
          <>
            <label htmlFor="item-buy-price">قیمت خرید هر واحد</label>
            <input id="item-buy-price" value={buyPrice} onChange={() => {}} />
            <label htmlFor="unit-cost-price">Unit Cost</label>
            <input id="unit-cost-price" value={unitCost} onChange={() => {}} />
          </>
        );
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadPrint.tsx'),
      `export function GoodPrint() {
        return (
          <div id="printable-receipt" data-invoice-isolated="true" data-allow-surface-override="true" className="bg-white text-slate-900 p-4">
            <table><tbody><tr><td className="p-2 font-mono text-slate-800">120</td></tr></tbody></table>
          </div>
        );
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadTable.tsx'),
      `export function GoodTable() {
        return <table><thead><tr><th className="p-2 min-w-[260px]">شرح سند</th><th className="p-2 min-w-[240px]">Description</th></tr></thead></table>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadMenu.tsx'),
      `export function GoodMenu() {
        document.addEventListener('pointerdown', () => {});
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') {} };
        return <div className="relative"><div className="absolute left-0 top-full border border-[var(--habino-border)] bg-[var(--habino-surface)]"><button onClick={() => onKey}>PDF</button></div></div>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadExport.ts'),
      `export function goodExport(blob: Blob) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Habino-Invoice-1.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 120_000);
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadModalForm.tsx'),
      `export function GoodModalForm({ onClose }: { onClose: () => void }) {
        const saveNote = async (e: any) => {
          e.preventDefault();
          onClose();
        };
        return <ModalPortal onClose={onClose}><form onSubmit={saveNote}><button type="submit">Save</button></form></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadButton.tsx'),
      `export function GoodButton() {
        return <button onClick={() => 1 > 0} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white shadow-xs">Create</button>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadTablePill.tsx'),
      `export function GoodTableText() {
        return <table><tbody><tr><td><span className="text-xs font-semibold text-amber-700">Pending</span></td></tr></tbody></table>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadSurface.tsx'),
      `export function GoodSurface() {
        return <article className="rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-surface)]">Card</article>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadDialogs.tsx'),
      `export function GoodDialogs() {
        return <button type="button">Continue</button>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadDelete.tsx'),
      `export function GoodDelete() {
        const handleDeleteRecord = () => deleteRecord('record');
        return <><button onClick={() => setPendingDelete('record')}>Delete</button><ConfirmDialog onConfirm={handleDeleteRecord} /></>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadModalPortal.tsx'),
      `let activeScrollLocks = 0;
      export function ModalPortal({ children }: { children: any }) {
        activeScrollLocks += 1;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        return createPortal(<div data-modal-portal="true" data-allow-raw-portal="true">{children}</div>, document.body);
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadBodyOnlyLock.tsx'),
      `export function GoodBothLock() {
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        return <div data-allow-surface-override="true" className="fixed inset-0 bg-slate-900/60" />;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadRawBackdrop.tsx'),
      `export function GoodBackdrop() {
        return <div data-allow-surface-override="true" className="fixed inset-0 z-50 bg-slate-950/60"><p>Hi</p></div>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadFullscreenPortal.tsx'),
      `export function GoodFullscreenPortal({ isMaximized }: { isMaximized: boolean }) {
        return <ModalPortal data-allow-surface-override="true" className={\`fixed inset-0 z-[90] overflow-hidden \${isMaximized ? 'p-0 bg-white' : 'p-4 sm:p-6 bg-slate-950/60'}\`}><div /></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadPaddingConflict.tsx'),
      `export function GoodNoConflict({ isMaximized }: { isMaximized: boolean }) {
        return <ModalPortal data-allow-surface-override="true" className={\`fixed inset-0 z-[90] \${isMaximized ? 'p-0 bg-white' : 'p-4 sm:p-6 bg-slate-900/60'}\`}><div /></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      cssPath,
      `:root[data-view='app'] :where(.text-slate-900):not([data-invoice-isolated="true"] *) { color: var(--ink) !important; }
       :root[data-view='app'] [data-invoice-isolated='true'].bg-white { color: #0f172a !important; }
       @media screen {
         html:has([data-modal-portal='true']),
         html:has(.fixed.inset-0:is([class*='bg-slate-900/'], [class*='bg-slate-950/'], [class*='bg-black/'])) {
           overflow: hidden !important;
         }
       }`,
      'utf8'
    );

    const goodReport = runUiAudits({ rootDir: tmpDir, targetDir: 'components', cssFiles: ['styles.css'] });
    assert.deepEqual(goodReport.findings, []);
    const strictOk = runTsxCli(
      [cliPath, 'scan-ui', '--dir', 'components', '--css', 'styles.css', '--strict'],
      tmpDir
    );
    assert.equal(strictOk.status, 0, strictOk.stderr);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runLearningEngineTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-eng-learn-'));
  const compDir = path.join(tmpDir, 'src');
  const rulesFile = path.join(tmpDir, 'learned-rules.json');
  const cliPath = path.resolve(testDir, './cli.ts');
  fs.mkdirSync(compDir, { recursive: true });
  fs.writeFileSync(
    path.join(compDir, 'LegacyModal.tsx'),
    `export function LegacyModal() { return <button onClick={() => window.confirm('Sure?')}>Del</button>; }\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(compDir, 'SafeModal.tsx'),
    `export function SafeModal() { return <button onClick={() => openConfirm()}>Del</button>; }\n`,
    'utf8'
  );

  try {
    let store = createEmptyLearnedRulesStore('test-store', '2026-12-22T00:00:00.000Z');

    // Secret / local path leak check
    const secretRejected = captureDiscoveryRule(store, {
      title: 'Leaky rule',
      symptom: 'Bad token',
      rootCause: 'Hardcoded sk_live_secretvalue123',
      badExample: 'const k = "sk_live_abc"',
      goodExample: 'process.env.KEY',
      genericPattern: true,
    });
    assert.equal(secretRejected.ok, false);

    // ReDoS regex check
    const redosRejected = captureDiscoveryRule(store, {
      title: 'Unsafe regex',
      symptom: 'Catastrophic backtrack',
      rootCause: 'Nested quantifier',
      badExample: 'aaa',
      goodExample: 'bbb',
      detectorPattern: '(a+)+$',
    });
    assert.equal(redosRejected.ok, false);

    // Valid capture starts strictly as draft (inactive)
    const captured = captureDiscoveryRule(store, {
      title: 'Disallow window.confirm in UI',
      category: 'ui',
      severity: 'P1',
      symptom: 'Native browser confirm dialog breaks iframe UX',
      rootCause: 'Developer called window.confirm instead of ConfirmDialog',
      badExample: "window.confirm('Delete?')",
      goodExample: 'openConfirmDialog({ title })',
      detectorPattern: 'window\\.confirm\\s*\\(',
      excludePattern: 'data-allow-native-confirm',
      fileExtensions: ['.tsx'],
      tags: ['ui', 'modal'],
    });
    assert.equal(captured.ok, true);
    assert.equal(captured.rule?.status, 'draft');
    store = captured.store;

    // Draft rule must NOT trigger scan-ui yet (even while built-in Audit #12 flags window.confirm)
    const draftScan = runUiAudits({ rootDir: tmpDir, targetDir: 'src', learnedRules: store.rules });
    assert.equal(draftScan.findings.filter((f) => f.ruleId === 'LRN-0001').length, 0);

    // Cannot approve before dry-run
    const blockedApprove = approveLearnedRule(store, 'LRN-0001', {
      humanApproved: true,
      approvedBy: 'Founder',
    });
    assert.equal(blockedApprove.ok, false);

    // Dry-run records hit stats and moves status to awaiting_approval
    const dryRun = dryRunLearnedRules(store, { rootDir: tmpDir, targetDir: 'src' });
    assert.equal(dryRun.results.length, 1);
    assert.equal(dryRun.results[0].totalHits, 1);
    assert.equal(dryRun.store.rules[0].status, 'awaiting_approval');
    store = dryRun.store;

    // Cannot approve without humanApproved=true
    const unapproved = approveLearnedRule(store, 'LRN-0001', {
      humanApproved: false,
      approvedBy: 'Founder',
    });
    assert.equal(unapproved.ok, false);

    // Explicit approval activates the rule in scan-ui
    const approved = approveLearnedRule(store, 'LRN-0001', {
      humanApproved: true,
      approvedBy: 'Founder',
    });
    assert.equal(approved.ok, true);
    store = approved.store;

    const activeScan = runUiAudits({ rootDir: tmpDir, targetDir: 'src', learnedRules: store.rules });
    const activeLearnedHits = activeScan.findings.filter((f) => f.ruleId === 'LRN-0001');
    assert.equal(activeLearnedHits.length, 1);
    assert.equal(activeLearnedHits[0].ruleId, 'LRN-0001');
    assert.equal(activeScan.layers.some((l) => l.id === 'learned-rules'), true);

    // Promote from ledger bug
    const ledger = createEmptyLoopLedger(TEST_CONFIG, '2026-12-22T00:00:00.000Z');
    const manual = createManualLoopIssue(ledger, {
      title: 'Private bug pattern',
      severity: 'P2',
      module: 'internal',
      summary: 'Internal note',
    });
    const promoted = promoteBugToDraftRule(store, manual.issue, {
      genericPattern: false,
      badExample: 'old code',
      goodExample: 'new code',
    });
    assert.equal(promoted.ok, true);
    assert.equal(promoted.rule?.sourceBugId, 'BUG-0001');
    store = promoted.store;

    // Feedback scoring & noise/review recommendation
    store = recordLearnedRuleFeedback(store, 'LRN-0001', 'tp').store;
    store = recordLearnedRuleFeedback(store, 'LRN-0001', 'fp').store;
    store = recordLearnedRuleFeedback(store, 'LRN-0001', 'fp').store;
    assert.equal(store.rules[0].metrics.reviewRecommended, false);
    store = recordLearnedRuleFeedback(store, 'LRN-0001', 'fp').store;
    assert.equal(store.rules[0].metrics.precisionScore, 0.25);
    assert.equal(store.rules[0].metrics.reviewRecommended, true);
    assert.equal(summarizeLearnedRules(store).reviewRecommendedCount, 1);

    // Portable export includes ONLY approved + generic rules without sourceBugId/approvedBy
    const pack = exportPortableRulesPack(store);
    assert.equal(pack.rulesCount, 1);
    assert.equal(pack.rules[0].ruleId, 'LRN-0001');
    assert.equal('approvedBy' in pack.rules[0], false);

    // Deprecating disables the rule in scan-ui
    const deprecated = deprecateLearnedRule(store, 'LRN-0001', { reason: 'Replaced by AST audit' });
    assert.equal(deprecated.ok, true);
    const afterDeprecate = runUiAudits({ rootDir: tmpDir, targetDir: 'src', learnedRules: deprecated.store.rules });
    assert.equal(afterDeprecate.findings.filter((f) => f.ruleId === 'LRN-0001').length, 0);

    // End-to-end CLI smoke test for learn + scan-ui --learned-rules
    const runCli = (args: string[]) => runTsxCli([cliPath, ...args], tmpDir);
    assert.equal(
      runCli([
        'learn', 'capture',
        '--rules-file', rulesFile,
        '--title', 'No window.alert',
        '--symptom', 'Blocks UI thread',
        '--root-cause', 'Raw alert call',
        '--bad-example', 'window.confirm("x")',
        '--good-example', 'ConfirmDialog',
        '--pattern', 'window\\.confirm\\(',
        '--ext', '.tsx',
      ]).status,
      0
    );
    assert.equal(runCli(['learn', 'dry-run', '--rules-file', rulesFile, '--dir', 'src']).status, 0);
    assert.equal(
      runCli(['learn', 'approve', '--rules-file', rulesFile, '--rule', 'LRN-0001', '--approved', '--approved-by', 'Founder']).status,
      0
    );
    const strictHit = runCli(['scan-ui', '--dir', 'src', '--learned-rules', rulesFile, '--strict']);
    assert.equal(strictHit.status, 2);
    assert.ok(strictHit.stdout.includes('LRN-0001'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runScenarioRunnerTests(): Promise<void> {
  // 1. Seeded PRNG determinism
  const rngA = createSeededRng(12345);
  const rngB = createSeededRng(12345);
  const seqA = [rngA.int(1, 100), rngA.float(0, 10), rngA.bool(0.4), rngA.pick(['x', 'y', 'z'])];
  const seqB = [rngB.int(1, 100), rngB.float(0, 10), rngB.bool(0.4), rngB.pick(['x', 'y', 'z'])];
  assert.deepEqual(seqA, seqB, 'Seeded RNG must produce identical sequences for identical seeds');

  // 2. Passing generic math oracle + serializer round-trip scenario
  const cleanScenario: ScenarioDefinition<{ price: number; qty: number; tag: string }, { total: number; dto: Record<string, unknown> }> = {
    id: 'generic_checkout_oracle',
    title: 'Checkout pricing oracle and DTO round-trip',
    tags: ['math', 'roundtrip'],
    iterations: 15,
    generateFixture: ({ rng }) => ({
      price: rng.int(100, 10_000),
      qty: rng.int(1, 12),
      tag: rng.pick(['alpha', 'beta', 'gamma'])
    }),
    execute: (fixture) => ({
      total: fixture.price * fixture.qty,
      dto: { total: fixture.price * fixture.qty, tag: fixture.tag }
    }),
    invariants: [
      {
        id: 'total_matches_oracle',
        title: 'Computed total matches independent product',
        category: 'math_oracle',
        severity: 'critical',
        check: (f, r) => ({ passed: r.total === f.price * f.qty, expected: f.price * f.qty, actual: r.total })
      },
      {
        id: 'dto_preserves_tag',
        title: 'Serialized DTO preserves tag field',
        category: 'serializer_roundtrip',
        severity: 'critical',
        check: (f, r) => ({ passed: r.dto.tag === f.tag, expected: f.tag, actual: r.dto.tag })
      }
    ]
  };

  const passReport = await runScenarioSuite([cleanScenario], { packName: 'generic-pass-pack', seed: 99 });
  assert.equal(passReport.totalRuns, 15);
  assert.equal(passReport.passedRuns, 15);
  assert.equal(passReport.criticalFailures, 0);

  // 3. Catching semantic metadata and serializer dropped-field failures deterministically
  const buggyScenario: ScenarioDefinition<{ label: string; ownerName: string }, { mappedLabel: string; serializedOwner: string | null }> = {
    id: 'generic_mapper_regression',
    title: 'Mapper semantic metadata and dropped field detection',
    tags: ['metadata'],
    iterations: 5,
    generateFixture: ({ rng }) => ({
      label: rng.pick(['Node A', 'Node B']),
      ownerName: rng.pick(['User One', 'User Two'])
    }),
    execute: (fixture) => ({
      mappedLabel: `Item Item ${fixture.label}`,
      serializedOwner: null
    }),
    invariants: [
      {
        id: 'no_duplicate_prefix',
        title: 'Mapped label must not repeat prefix',
        category: 'semantic_metadata',
        severity: 'warning',
        check: (_f, r) => ({ passed: !r.mappedLabel.includes('Item Item '), actual: r.mappedLabel })
      },
      {
        id: 'owner_preserved',
        title: 'Serializer must preserve ownerName',
        category: 'serializer_roundtrip',
        severity: 'critical',
        check: (f, r) => ({ passed: r.serializedOwner === f.ownerName, expected: f.ownerName, actual: r.serializedOwner })
      }
    ]
  };

  const failReportA = await runScenarioSuite([buggyScenario], { packName: 'generic-fail-pack', seed: 42, maxFailuresPerInvariant: 2 });
  const failReportB = await runScenarioSuite([buggyScenario], { packName: 'generic-fail-pack', seed: 42, maxFailuresPerInvariant: 2 });
  assert.equal(failReportA.criticalFailures, 5);
  assert.equal(failReportA.warningFailures, 5);
  assert.deepEqual(
    failReportA.failures.map(f => ({ id: f.invariantId, seed: f.seed, iter: f.iteration })),
    failReportB.failures.map(f => ({ id: f.invariantId, seed: f.seed, iter: f.iteration })),
    'Failure seeds must be reproducible across identical suite runs'
  );

  const markdown = formatScenarioReportMarkdown(failReportA);
  assert.ok(markdown.includes('generic_mapper_regression.owner_preserved'));
  const findings = scenarioFailuresToFindings(failReportA, 'mapper');
  assert.equal(findings.length, 2);
  assert.equal(findings[0].severity, 'P1');
  assert.equal(findings[1].severity, 'P0');
}

runCoreTests();
runDashboardAdapterTests();
runUiAuditTests();
runLearningEngineTests();
runCliSmokeTest();
await runScenarioRunnerTests();
console.log('STANDALONE AI ENGINEERING LOOP TESTS PASSED.');
