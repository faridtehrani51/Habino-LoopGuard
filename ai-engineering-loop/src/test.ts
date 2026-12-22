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
} from './engineeringLoopCore.ts';
import {
  createDefaultLoopLedger,
  parseFaultReportJson,
} from '../dashboard/loopDashboardAdapter.ts';
import { runUiAudits } from './uiAudits.ts';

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
  const sampleReport = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../examples/sample-fault-report.json');
  const cliPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), './cli.ts');

  const runCli = (args: string[]) =>
    spawnSync('npx', ['tsx', cliPath, ...args], {
      encoding: 'utf8',
    });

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
  const cliPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), './cli.ts');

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
        return createPortal(<div data-modal-portal="true">{children}</div>, document.body);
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
      cssPath,
      `:root[data-view='app'] :where(.text-slate-900):not([data-invoice-isolated="true"] *) { color: var(--ink) !important; }`,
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

    // CLI scan-ui --strict exits with code 2 when issues exist and ingests cleanly into ledger.json
    const ledgerPath = path.join(tmpDir, 'ledger.json');
    const outDir = path.join(tmpDir, 'out');
    spawnSync('npx', ['tsx', cliPath, 'init', '--ledger', ledgerPath, '--out-dir', outDir, '--lang', 'en'], {
      cwd: tmpDir,
      encoding: 'utf8',
    });
    const strictFail = spawnSync(
      'npx',
      ['tsx', cliPath, 'scan-ui', '--dir', 'components', '--css', 'styles.css', '--ingest', '--strict', '--ledger', ledgerPath, '--out-dir', outDir],
      { cwd: tmpDir, encoding: 'utf8' }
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
          <div id="printable-receipt" data-invoice-isolated="true" className="bg-white text-slate-900 p-4">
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
        return <div className="relative"><div className="absolute left-0 top-full shadow-xl"><button onClick={() => onKey}>PDF</button></div></div>;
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
      path.join(compDir, 'BadModalPortal.tsx'),
      `let activeScrollLocks = 0;
      export function ModalPortal({ children }: { children: any }) {
        activeScrollLocks += 1;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        return createPortal(<div data-modal-portal="true">{children}</div>, document.body);
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadBodyOnlyLock.tsx'),
      `export function GoodBothLock() {
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        return <div className="fixed inset-0 bg-slate-900/60" />;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadRawBackdrop.tsx'),
      `export function GoodBackdrop() {
        return <div className="fixed inset-0 z-50 bg-slate-950/60"><p>Hi</p></div>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadFullscreenPortal.tsx'),
      `export function GoodFullscreenPortal({ isMaximized }: { isMaximized: boolean }) {
        return <ModalPortal className={\`fixed inset-0 z-[90] overflow-hidden \${isMaximized ? 'p-0 bg-white' : 'p-4 sm:p-6 bg-slate-950/60'}\`}><div /></ModalPortal>;
      }`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(compDir, 'BadPaddingConflict.tsx'),
      `export function GoodNoConflict({ isMaximized }: { isMaximized: boolean }) {
        return <ModalPortal className={\`fixed inset-0 z-[90] \${isMaximized ? 'p-0 bg-white' : 'p-4 sm:p-6 bg-slate-900/60'}\`}><div /></ModalPortal>;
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
    const strictOk = spawnSync(
      'npx',
      ['tsx', cliPath, 'scan-ui', '--dir', 'components', '--css', 'styles.css', '--strict'],
      { cwd: tmpDir, encoding: 'utf8' }
    );
    assert.equal(strictOk.status, 0, strictOk.stderr);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runCoreTests();
runDashboardAdapterTests();
runUiAuditTests();
runCliSmokeTest();
console.log('STANDALONE AI ENGINEERING LOOP TESTS PASSED.');
