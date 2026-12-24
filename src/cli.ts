import fs from 'node:fs';
import path from 'node:path';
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
  type ExternalFaultProbeInput,
  type LoopLedgerDocument,
  type LoopProjectConfig,
  type LoopSeverity,
} from './engineeringLoopCore.ts';
import { runUiAudits } from './uiAudits.ts';
import {
  approveLearnedRule,
  captureDiscoveryRule,
  deprecateLearnedRule,
  dryRunLearnedRules,
  exportPortableRulesPack,
  loadLearnedRulesStoreFromFile,
  promoteBugToDraftRule,
  recordLearnedRuleFeedback,
  saveLearnedRulesStoreToFile,
  summarizeLearnedRules,
  type LearnedRuleCategory,
} from './learningEngine.ts';

const DEFAULT_LEDGER_PATH = 'artifacts/engineering-loop/ledger.json';
const DEFAULT_LEARNED_RULES_PATH = 'artifacts/engineering-loop/learned-rules.json';
const DEFAULT_OUT_DIR = 'artifacts/engineering-loop';

const DEFAULT_CONFIG: LoopProjectConfig = {
  projectId: 'my-project',
  projectName: 'My Project',
  language: 'en',
  verifyCommand: 'npm test',
  ruleDocs: ['AGENTS.md', 'README.md'],
  promptOutputDir: 'artifacts/engineering-loop/prompts',
  ledgerOutputPath: 'artifacts/engineering-loop/BUG_LEDGER.generated.md',
  roadmapSyncOutputPath: 'artifacts/engineering-loop/ROADMAP_SYNC.generated.json',
};

function parseFlags(args: string[]): { positionals: string[]; flags: Record<string, string | boolean> } {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const trimmed = token.slice(2);
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      flags[trimmed.slice(0, eqIdx)] = trimmed.slice(eqIdx + 1);
      continue;
    }
    const next = args[i + 1];
    if (next && !next.startsWith('--')) {
      flags[trimmed] = next;
      i += 1;
    } else {
      flags[trimmed] = true;
    }
  }
  return { positionals, flags };
}

function getStr(flags: Record<string, string | boolean>, key: string, fallback = ''): string {
  const val = flags[key];
  return typeof val === 'string' ? val : fallback;
}

function getBool(flags: Record<string, string | boolean>, key: string): boolean {
  const val = flags[key];
  if (val === true) return true;
  if (typeof val === 'string') return ['true', '1', 'yes'].includes(val.toLowerCase());
  return false;
}

function getCsv(flags: Record<string, string | boolean>, key: string): string[] {
  return getStr(flags, key)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function resolveLedgerPath(flags: Record<string, string | boolean>): string {
  return path.resolve(process.cwd(), getStr(flags, 'ledger', DEFAULT_LEDGER_PATH));
}

function ensureDirFor(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function readLedger(ledgerPath: string): LoopLedgerDocument {
  if (!fs.existsSync(ledgerPath)) {
    throw new Error(`Ledger not found at ${ledgerPath}. Run "eng-loop init" first.`);
  }
  const raw = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const check = validateLoopLedgerDocument(raw);
  if (!check.ok) {
    throw new Error(`Invalid ledger file: ${check.errors.join('; ')}`);
  }
  return raw as LoopLedgerDocument;
}

function writeLedger(ledgerPath: string, ledger: LoopLedgerDocument): void {
  ensureDirFor(ledgerPath);
  fs.writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
}

function writeSyncArtifacts(ledger: LoopLedgerDocument, outDirArg?: string): string[] {
  const outDir = path.resolve(process.cwd(), outDirArg || DEFAULT_OUT_DIR);
  const written: string[] = [];

  const bugLedgerPath = path.resolve(
    process.cwd(),
    outDirArg ? path.join(outDirArg, 'BUG_LEDGER.generated.md') : ledger.project.ledgerOutputPath
  );
  ensureDirFor(bugLedgerPath);
  fs.writeFileSync(bugLedgerPath, renderBugLedgerMarkdown(ledger), 'utf8');
  written.push(bugLedgerPath);

  const queuePath = path.join(outDir, 'PROMPT_QUEUE.generated.md');
  ensureDirFor(queuePath);
  fs.writeFileSync(queuePath, renderPromptQueueMarkdown(ledger), 'utf8');
  written.push(queuePath);

  const roadmapPath = path.resolve(
    process.cwd(),
    outDirArg ? path.join(outDirArg, 'ROADMAP_SYNC.generated.json') : ledger.project.roadmapSyncOutputPath
  );
  ensureDirFor(roadmapPath);
  const syncPlan = {
    generatedAt: new Date().toISOString(),
    projectId: ledger.project.projectId,
    summary: summarizeLoopLedger(ledger),
    proposals: buildRoadmapSyncPlan(ledger),
  };
  fs.writeFileSync(roadmapPath, `${JSON.stringify(syncPlan, null, 2)}\n`, 'utf8');
  written.push(roadmapPath);

  for (const issue of ledger.issues) {
    const promptPath = path.resolve(
      process.cwd(),
      outDirArg ? path.join(outDirArg, 'prompts', path.basename(issue.promptRef)) : issue.promptRef
    );
    ensureDirFor(promptPath);
    fs.writeFileSync(promptPath, renderScopedPromptMarkdown(issue, ledger.project), 'utf8');
    written.push(promptPath);
  }

  return written;
}

function loadProbesFromJsonFile(filePath: string): ExternalFaultProbeInput[] {
  const raw = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), filePath), 'utf8'));

  if (Array.isArray(raw)) {
    return raw as ExternalFaultProbeInput[];
  }

  if (raw && Array.isArray(raw.layers)) {
    const probes: ExternalFaultProbeInput[] = [];
    for (const layer of raw.layers) {
      if (!Array.isArray(layer?.probes)) continue;
      for (const p of layer.probes) {
        probes.push({
          probeId: String(p.id || p.probeId || ''),
          title: String(p.title || p.titleFa || p.id || 'Fault Probe'),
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
                summary: typeof p.reproductionBundle === 'string' ? p.reproductionBundle : (p.summary || p.summaryFa),
                payload:
                  p.reproductionBundle && typeof p.reproductionBundle === 'object'
                    ? (p.reproductionBundle as Record<string, unknown>)
                    : undefined,
              }
            : undefined,
        });
      }
    }
    return probes.filter((p) => p.probeId);
  }

  if (raw && Array.isArray(raw.probes)) {
    return raw.probes as ExternalFaultProbeInput[];
  }

  if (raw && Array.isArray(raw.checks)) {
    return raw.checks.map((c: Record<string, unknown>, idx: number) => {
      const failed = c.passed === false || c.status === 'failed' || c.status === 'fail' || c.status === 'critical';
      return {
        probeId: String(c.id || c.name || `qa-check-${idx + 1}`),
        title: String(c.title || c.name || `QA Check ${idx + 1}`),
        status: failed ? 'critical' : 'pass',
        module: String(c.module || 'qa'),
        summary: String(c.summary || c.error || (failed ? 'QA check failed' : 'QA check passed')),
      } satisfies ExternalFaultProbeInput;
    });
  }

  throw new Error('Unrecognized fault report JSON shape. Expected probes[], layers[].probes[], or checks[].');
}

function main(): void {
  const { positionals, flags } = parseFlags(process.argv.slice(2));
  const cmd = positionals[0] || 'status';
  const ledgerPath = resolveLedgerPath(flags);
  const outDirArg = getStr(flags, 'out-dir') || undefined;

  if (cmd === 'init') {
    if (fs.existsSync(ledgerPath) && !getBool(flags, 'force')) {
      console.log(`Ledger already exists at ${ledgerPath} (pass --force to overwrite).`);
      return;
    }
    const rulesFromFlag = getCsv(flags, 'rules');
    const config: LoopProjectConfig = {
      ...DEFAULT_CONFIG,
      projectId: getStr(flags, 'project-id', DEFAULT_CONFIG.projectId),
      projectName: getStr(flags, 'project-name', DEFAULT_CONFIG.projectName),
      language: getStr(flags, 'lang', DEFAULT_CONFIG.language) === 'fa' ? 'fa' : 'en',
      verifyCommand: getStr(flags, 'verify-cmd', DEFAULT_CONFIG.verifyCommand),
      ruleDocs: rulesFromFlag.length > 0 ? rulesFromFlag : DEFAULT_CONFIG.ruleDocs,
    };
    const ledger = createEmptyLoopLedger(config);
    writeLedger(ledgerPath, ledger);
    const files = writeSyncArtifacts(ledger, outDirArg);
    console.log(JSON.stringify({ ok: true, command: 'init', ledgerPath, generatedFiles: files.length }, null, 2));
    return;
  }

  if (cmd === 'add') {
    const ledger = readLedger(ledgerPath);
    const title = getStr(flags, 'title');
    if (!title) {
      console.error('Error: --title is required for "add".');
      process.exit(1);
    }
    const severityRaw = getStr(flags, 'severity', 'P1').toUpperCase();
    const severity: LoopSeverity =
      severityRaw === 'P0' || severityRaw === 'P2' ? severityRaw : 'P1';
    const res = createManualLoopIssue(ledger, {
      title,
      severity,
      module: getStr(flags, 'module', 'general'),
      layer: getStr(flags, 'layer') || undefined,
      summary: getStr(flags, 'summary', title),
      filePaths: getCsv(flags, 'files'),
      lineRefs: getCsv(flags, 'lines'),
      rulesRef: getCsv(flags, 'rules'),
      roadmapMilestoneId: getStr(flags, 'milestone') || undefined,
      sourceProbeId: getStr(flags, 'probe-id') || undefined,
    });
    writeLedger(ledgerPath, res.ledger);
    writeSyncArtifacts(res.ledger, outDirArg);
    console.log(JSON.stringify({ ok: true, command: 'add', bugId: res.issue.bugId, promptRef: res.issue.promptRef }, null, 2));
    return;
  }

  if (cmd === 'ingest-qa' || cmd === 'ingest') {
    const inputFile = getStr(flags, 'input');
    if (!inputFile) {
      console.error('Error: --input <report.json> is required for "ingest-qa".');
      process.exit(1);
    }
    const ledger = readLedger(ledgerPath);
    const probes = loadProbesFromJsonFile(inputFile);
    const res = upsertIssuesFromProbes(ledger, probes, { actor: 'eng-loop-cli' });
    writeLedger(ledgerPath, res.ledger);
    writeSyncArtifacts(res.ledger, outDirArg);
    console.log(
      JSON.stringify(
        {
          ok: true,
          command: cmd,
          inputFile,
          probesScanned: probes.length,
          created: res.created,
          updated: res.updated,
          reopened: res.reopened,
          autoAwaitingTest: res.autoAwaitingTest,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'resolve') {
    const ledger = readLedger(ledgerPath);
    const bugId = getStr(flags, 'bug') || positionals[1] || '';
    if (!bugId) {
      console.error('Error: --bug BUG-XXXX is required for "resolve".');
      process.exit(1);
    }
    const result = transitionLoopIssueStatus(ledger, bugId, 'resolved', {
      actor: getStr(flags, 'actor', 'cli-maintainer'),
      rootCause: getStr(flags, 'root-cause'),
      fixSummary: getStr(flags, 'fix'),
      regressionTestRef: getStr(flags, 'test'),
      regressionTestPassed: getBool(flags, 'passed'),
      humanApproved: getBool(flags, 'approved'),
      approvedBy: getStr(flags, 'approved-by') || undefined,
      note: getStr(flags, 'note') || undefined,
    });
    if (!result.ok) {
      console.error(JSON.stringify({ ok: false, bugId, errors: result.errors }, null, 2));
      process.exit(2);
    }
    writeLedger(ledgerPath, result.ledger);
    writeSyncArtifacts(result.ledger, outDirArg);
    console.log(JSON.stringify({ ok: true, command: 'resolve', bugId, status: 'resolved' }, null, 2));
    return;
  }

  if (cmd === 'sync') {
    const ledger = readLedger(ledgerPath);
    const written = writeSyncArtifacts(ledger, outDirArg);
    console.log(
      JSON.stringify(
        {
          ok: true,
          command: 'sync',
          ledgerPath,
          generatedFiles: written.length,
          summary: summarizeLoopLedger(ledger),
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'status') {
    const ledger = readLedger(ledgerPath);
    const summary = summarizeLoopLedger(ledger);
    console.log(JSON.stringify({ ok: true, command: 'status', ledgerPath, summary }, null, 2));
    if (getBool(flags, 'strict') && summary.releaseGate === 'blocked') {
      process.exit(2);
    }
    return;
  }

  if (cmd === 'scan-ui') {
    const targetDir = getStr(flags, 'dir', 'src');
    const cssFiles = getCsv(flags, 'css');
    const learnedRulesPath = getStr(flags, 'learned-rules') || undefined;
    const newRuleSeverityRaw = getStr(flags, 'new-ui-audit-severity', 'warning').toLowerCase();
    if (newRuleSeverityRaw !== 'warning' && newRuleSeverityRaw !== 'critical') {
      throw new Error('--new-ui-audit-severity must be either warning or critical.');
    }
    const report = runUiAudits({
      rootDir: process.cwd(),
      targetDir,
      cssFiles,
      learnedRulesPath,
      newRuleSeverity: newRuleSeverityRaw,
    });
    const outFile = getStr(flags, 'out');
    if (outFile) {
      const absOut = path.resolve(process.cwd(), outFile);
      ensureDirFor(absOut);
      fs.writeFileSync(absOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }

    let ingested: Record<string, unknown> | undefined;
    if (getBool(flags, 'ingest')) {
      const ledger = readLedger(ledgerPath);
      const probes = report.layers.flatMap((layer) => layer.probes);
      const res = upsertIssuesFromProbes(ledger, probes, { actor: 'eng-loop-scan-ui' });
      writeLedger(ledgerPath, res.ledger);
      writeSyncArtifacts(res.ledger, outDirArg);
      ingested = {
        created: res.created,
        updated: res.updated,
        reopened: res.reopened,
        autoAwaitingTest: res.autoAwaitingTest,
      };
    }

    console.log(
      JSON.stringify(
        {
          ok: report.findings.length === 0,
          command: 'scan-ui',
          targetDir,
          scannedFiles: report.scannedFiles,
          findingsCount: report.findings.length,
          findings: report.findings,
          ...(outFile ? { reportPath: outFile } : {}),
          ...(ingested ? { ingested } : {}),
        },
        null,
        2
      )
    );
    if (getBool(flags, 'strict') && report.findings.length > 0) {
      process.exit(2);
    }
    return;
  }

  if (cmd === 'learn') {
    const sub = positionals[1] || 'list';
    const rulesFile = path.resolve(process.cwd(), getStr(flags, 'rules-file', DEFAULT_LEARNED_RULES_PATH));
    const store = loadLearnedRulesStoreFromFile(rulesFile);

    if (sub === 'list') {
      console.log(
        JSON.stringify(
          {
            ok: true,
            command: 'learn list',
            rulesFile,
            summary: summarizeLearnedRules(store),
            rules: store.rules.map((r) => ({
              ruleId: r.ruleId,
              title: r.title,
              category: r.category,
              severity: r.severity,
              status: r.status,
              genericPattern: r.genericPattern,
              sourceBugId: r.sourceBugId,
              metrics: r.metrics,
            })),
          },
          null,
          2
        )
      );
      return;
    }

    if (sub === 'capture') {
      const categoryRaw = getStr(flags, 'category', 'ui') as LearnedRuleCategory;
      const severityRaw = getStr(flags, 'severity', 'P1').toUpperCase();
      const severity: LoopSeverity = severityRaw === 'P0' || severityRaw === 'P2' ? severityRaw : 'P1';
      const res = captureDiscoveryRule(store, {
        title: getStr(flags, 'title'),
        category: categoryRaw,
        severity,
        symptom: getStr(flags, 'symptom'),
        rootCause: getStr(flags, 'root-cause'),
        badExample: getStr(flags, 'bad-example'),
        goodExample: getStr(flags, 'good-example'),
        guidance: getStr(flags, 'guidance') || undefined,
        detectorPattern: getStr(flags, 'pattern') || undefined,
        detectorFlags: getStr(flags, 'flags') || undefined,
        excludePattern: getStr(flags, 'exclude') || undefined,
        fileExtensions: getCsv(flags, 'ext'),
        checklistSteps: getCsv(flags, 'steps'),
        genericPattern: flags['private'] ? false : true,
        tags: getCsv(flags, 'tags'),
        sourceBugId: getStr(flags, 'bug') || undefined,
        actor: getStr(flags, 'actor', 'human-reviewer'),
      });
      if (!res.ok || !res.rule) {
        console.error(JSON.stringify({ ok: false, errors: res.errors }, null, 2));
        process.exit(1);
      }
      saveLearnedRulesStoreToFile(rulesFile, res.store);
      console.log(JSON.stringify({ ok: true, command: 'learn capture', rulesFile, rule: res.rule }, null, 2));
      return;
    }

    if (sub === 'from-bug') {
      const bugId = getStr(flags, 'bug');
      if (!bugId) {
        console.error('Error: --bug BUG-XXXX is required for "learn from-bug".');
        process.exit(1);
      }
      const ledger = readLedger(ledgerPath);
      const issue = ledger.issues.find((i) => i.bugId === bugId);
      if (!issue) {
        console.error(`Error: Bug ${bugId} not found in ${ledgerPath}.`);
        process.exit(1);
      }
      const res = promoteBugToDraftRule(store, issue, {
        detectorPattern: getStr(flags, 'pattern') || undefined,
        detectorFlags: getStr(flags, 'flags') || undefined,
        excludePattern: getStr(flags, 'exclude') || undefined,
        fileExtensions: getCsv(flags, 'ext'),
        badExample: getStr(flags, 'bad-example') || undefined,
        goodExample: getStr(flags, 'good-example') || undefined,
        genericPattern: flags['private'] ? false : true,
        actor: getStr(flags, 'actor', 'loop-curator'),
      });
      if (!res.ok || !res.rule) {
        console.error(JSON.stringify({ ok: false, errors: res.errors }, null, 2));
        process.exit(1);
      }
      saveLearnedRulesStoreToFile(rulesFile, res.store);
      console.log(JSON.stringify({ ok: true, command: 'learn from-bug', rulesFile, rule: res.rule }, null, 2));
      return;
    }

    if (sub === 'dry-run') {
      const targetDir = getStr(flags, 'dir', 'src');
      const ruleId = getStr(flags, 'rule') || undefined;
      const res = dryRunLearnedRules(store, {
        rootDir: process.cwd(),
        targetDir,
        ruleId,
        actor: getStr(flags, 'actor', 'eng-loop-cli'),
      });
      saveLearnedRulesStoreToFile(rulesFile, res.store);
      console.log(JSON.stringify({ ok: true, command: 'learn dry-run', rulesFile, targetDir, results: res.results }, null, 2));
      return;
    }

    if (sub === 'approve') {
      const ruleId = getStr(flags, 'rule');
      const res = approveLearnedRule(store, ruleId, {
        humanApproved: getBool(flags, 'approved'),
        approvedBy: getStr(flags, 'approved-by'),
        note: getStr(flags, 'note') || undefined,
      });
      if (!res.ok || !res.rule) {
        console.error(JSON.stringify({ ok: false, ruleId, errors: res.errors }, null, 2));
        process.exit(2);
      }
      saveLearnedRulesStoreToFile(rulesFile, res.store);
      console.log(JSON.stringify({ ok: true, command: 'learn approve', rulesFile, rule: res.rule }, null, 2));
      return;
    }

    if (sub === 'feedback') {
      const ruleId = getStr(flags, 'rule');
      const outcomeRaw = getStr(flags, 'outcome').toLowerCase();
      if (outcomeRaw !== 'tp' && outcomeRaw !== 'fp') {
        console.error('Error: --outcome must be "tp" or "fp".');
        process.exit(1);
      }
      const res = recordLearnedRuleFeedback(store, ruleId, outcomeRaw, {
        actor: getStr(flags, 'actor', 'human-reviewer'),
        note: getStr(flags, 'note') || undefined,
      });
      if (!res.ok || !res.rule) {
        console.error(JSON.stringify({ ok: false, ruleId, errors: res.errors }, null, 2));
        process.exit(1);
      }
      saveLearnedRulesStoreToFile(rulesFile, res.store);
      console.log(JSON.stringify({ ok: true, command: 'learn feedback', rulesFile, ruleId, metrics: res.rule.metrics }, null, 2));
      return;
    }

    if (sub === 'deprecate') {
      const ruleId = getStr(flags, 'rule');
      const res = deprecateLearnedRule(store, ruleId, {
        reason: getStr(flags, 'reason'),
        actor: getStr(flags, 'actor', 'human-reviewer'),
      });
      if (!res.ok || !res.rule) {
        console.error(JSON.stringify({ ok: false, ruleId, errors: res.errors }, null, 2));
        process.exit(1);
      }
      saveLearnedRulesStoreToFile(rulesFile, res.store);
      console.log(JSON.stringify({ ok: true, command: 'learn deprecate', rulesFile, ruleId, status: res.rule.status }, null, 2));
      return;
    }

    if (sub === 'export') {
      const pack = exportPortableRulesPack(store);
      const outFile = getStr(flags, 'out');
      if (outFile) {
        const absOut = path.resolve(process.cwd(), outFile);
        ensureDirFor(absOut);
        fs.writeFileSync(absOut, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
      }
      console.log(JSON.stringify({ ok: true, command: 'learn export', ...(outFile ? { outFile } : {}), ...pack }, null, 2));
      return;
    }

    console.error(`Unknown learn subcommand "${sub}". Available: capture | from-bug | list | dry-run | approve | feedback | deprecate | export`);
    process.exit(1);
  }

  console.error(
    `Unknown command "${cmd}". Available: init | add | ingest-qa | scan-ui | learn | sync | resolve | status`
  );
  process.exit(1);
}

main();
