/**
 * Habino LoopGuard — Controlled Human-in-the-Loop Learning Engine.
 *
 * Design guarantees:
 * 1. Zero silent self-mutation: newly captured discoveries ALWAYS start as `draft`
 *    and can ONLY become active (`approved`) after a dry-run AND explicit human approval.
 * 2. Safe regex execution: rejects malformed, overly long, or catastrophic-backtracking
 *    patterns before running against source files.
 * 3. Privacy-safe cross-project portability: strips project-specific metadata and blocks
 *    secret tokens or local user paths from portable rule exports.
 * 4. Noise/false-positive accountability: tracks true/false positive feedback and flags
 *    low-precision rules for human review or deprecation.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { LoopIssueRecord, LoopSeverity } from './engineeringLoopCore.ts';

export type LearnedRuleCategory =
  | 'ui'
  | 'security'
  | 'logic'
  | 'rls'
  | 'performance'
  | 'accessibility'
  | 'other';

export type LearnedRuleStatus =
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'deprecated';

export type LearnedRuleDetector =
  | {
      kind: 'regex';
      pattern: string;
      flags?: string;
      fileExtensions: string[];
      /** Optional line-level exclusion pattern to reduce false positives */
      excludePattern?: string;
    }
  | {
      kind: 'manual_checklist';
      checklistSteps: string[];
    };

export interface LearnedRuleMetrics {
  truePositives: number;
  falsePositives: number;
  precisionScore: number | null;
  reviewRecommended: boolean;
  lastDryRunAt?: string;
  lastDryRunFilesScanned?: number;
  lastDryRunHits?: number;
}

export interface LearnedRuleHistoryEntry {
  at: string;
  action: 'captured' | 'promoted_from_bug' | 'dry_run' | 'approved' | 'feedback_tp' | 'feedback_fp' | 'deprecated';
  actor: string;
  note?: string;
}

export interface LearnedRuleRecord {
  ruleId: string;
  title: string;
  category: LearnedRuleCategory;
  severity: LoopSeverity;
  status: LearnedRuleStatus;
  symptom: string;
  rootCause: string;
  badExample: string;
  goodExample: string;
  guidance: string;
  detector: LearnedRuleDetector;
  genericPattern: boolean;
  tags: string[];
  sourceBugId?: string;
  humanApproved: boolean;
  approvedBy?: string;
  approvedAt?: string;
  deprecatedReason?: string;
  deprecatedAt?: string;
  metrics: LearnedRuleMetrics;
  createdAt: string;
  updatedAt: string;
  history: LearnedRuleHistoryEntry[];
}

export interface LearnedRulesStore {
  schemaVersion: '1.0.0';
  storeId: string;
  updatedAt: string;
  sequence: number;
  rules: LearnedRuleRecord[];
}

export interface CaptureDiscoveryInput {
  title: string;
  category?: LearnedRuleCategory;
  severity?: LoopSeverity;
  symptom: string;
  rootCause: string;
  badExample: string;
  goodExample: string;
  guidance?: string;
  detectorPattern?: string;
  detectorFlags?: string;
  excludePattern?: string;
  fileExtensions?: string[];
  checklistSteps?: string[];
  genericPattern?: boolean;
  tags?: string[];
  sourceBugId?: string;
  actor?: string;
}

export interface LearnedRuleMatch {
  ruleId: string;
  title: string;
  severity: LoopSeverity;
  file: string;
  line: number;
  excerpt: string;
  guidance: string;
}

export interface DryRunRuleResult {
  ruleId: string;
  title: string;
  status: LearnedRuleStatus;
  filesScanned: number;
  matchedFiles: number;
  totalHits: number;
  matches: LearnedRuleMatch[];
}

const SECRET_LIKE_PATTERN =
  /\b(?:sk_live_|sk_test_|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.)|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/;

const LOCAL_PATH_PATTERN = /(?:\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/;

const NESTED_QUANTIFIER_PATTERN = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*?]/;

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.git', '.next', 'coverage', 'artifacts']);

export function createEmptyLearnedRulesStore(storeId = 'default', nowIso = new Date().toISOString()): LearnedRulesStore {
  return {
    schemaVersion: '1.0.0',
    storeId,
    updatedAt: nowIso,
    sequence: 0,
    rules: [],
  };
}

export function validateRegexSafety(pattern: string, flags = 'g'): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const trimmed = pattern.trim();
  if (!trimmed) {
    errors.push('Detector regex pattern cannot be empty.');
    return { ok: false, errors };
  }
  if (trimmed.length > 300) {
    errors.push('Detector regex pattern exceeds maximum safe length (300 chars).');
  }
  if (NESTED_QUANTIFIER_PATTERN.test(trimmed)) {
    errors.push('Detector regex contains nested quantifiers which risk catastrophic backtracking (ReDoS).');
  }
  const normalizedFlags = Array.from(new Set(flags.split('').filter((ch) => 'gimsu'.includes(ch)))).join('');
  try {
    new RegExp(trimmed, normalizedFlags);
  } catch (err) {
    errors.push(`Invalid regular expression: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { ok: errors.length === 0, errors };
}

export function assertNoConfidentialLeak(text: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (SECRET_LIKE_PATTERN.test(text)) {
    errors.push('Text appears to contain a secret token or private key; sanitize before storing/exporting.');
  }
  if (LOCAL_PATH_PATTERN.test(text)) {
    errors.push('Text appears to contain a local user filesystem path; sanitize before marking as portable/generic.');
  }
  return { ok: errors.length === 0, errors };
}

function normalizeExtensions(exts?: string[]): string[] {
  const fallback = ['.ts', '.tsx', '.js', '.jsx'];
  if (!exts || exts.length === 0) return fallback;
  const cleaned = exts
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .map((e) => (e.startsWith('.') ? e : `.${e}`));
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : fallback;
}

function formatRuleId(seq: number): string {
  return `LRN-${String(seq).padStart(4, '0')}`;
}

export function recomputeMetrics(metrics: LearnedRuleMetrics): LearnedRuleMetrics {
  const total = metrics.truePositives + metrics.falsePositives;
  const precisionScore = total > 0 ? Number((metrics.truePositives / total).toFixed(3)) : null;
  const reviewRecommended =
    metrics.falsePositives >= 3 && precisionScore !== null && precisionScore < 0.6;
  return {
    ...metrics,
    precisionScore,
    reviewRecommended,
  };
}

export function validateLearnedRulesStore(raw: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['Learned rules store must be a JSON object.'] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== '1.0.0') errors.push('Unsupported schemaVersion (expected "1.0.0").');
  if (!Array.isArray(obj.rules)) errors.push('"rules" must be an array.');
  if (typeof obj.sequence !== 'number' || !Number.isInteger(obj.sequence) || obj.sequence < 0) {
    errors.push('"sequence" must be a non-negative integer.');
  }
  return { ok: errors.length === 0, errors };
}

export function captureDiscoveryRule(
  store: LearnedRulesStore,
  input: CaptureDiscoveryInput,
  nowIso = new Date().toISOString()
): { ok: boolean; store: LearnedRulesStore; rule?: LearnedRuleRecord; errors: string[] } {
  const errors: string[] = [];
  const title = input.title.trim();
  const symptom = input.symptom.trim();
  const rootCause = input.rootCause.trim();
  const badExample = input.badExample.trim();
  const goodExample = input.goodExample.trim();

  if (!title) errors.push('Title is required.');
  if (!symptom) errors.push('Symptom description is required.');
  if (!rootCause) errors.push('Root cause is required.');
  if (input.genericPattern !== false) {
    const leakCheck = assertNoConfidentialLeak(`${title}\n${symptom}\n${rootCause}\n${badExample}\n${goodExample}`);
    errors.push(...leakCheck.errors);
  }

  let detector: LearnedRuleDetector;
  if (input.detectorPattern && input.detectorPattern.trim()) {
    const flags = input.detectorFlags?.trim() || 'g';
    const regexCheck = validateRegexSafety(input.detectorPattern, flags);
    if (!regexCheck.ok) {
      errors.push(...regexCheck.errors);
    }
    if (input.excludePattern && input.excludePattern.trim()) {
      const exclCheck = validateRegexSafety(input.excludePattern, 'i');
      if (!exclCheck.ok) {
        errors.push(...exclCheck.errors.map((e) => `Exclude pattern: ${e}`));
      }
    }
    detector = {
      kind: 'regex',
      pattern: input.detectorPattern.trim(),
      flags: Array.from(new Set(flags.split('').filter((ch) => 'gimsu'.includes(ch)).concat('g'))).join(''),
      fileExtensions: normalizeExtensions(input.fileExtensions),
      ...(input.excludePattern?.trim() ? { excludePattern: input.excludePattern.trim() } : {}),
    };
  } else {
    detector = {
      kind: 'manual_checklist',
      checklistSteps:
        input.checklistSteps && input.checklistSteps.length > 0
          ? input.checklistSteps.map((s) => s.trim()).filter(Boolean)
          : [`Verify the reported pattern is absent: ${symptom}`],
    };
  }

  if (errors.length > 0) {
    return { ok: false, store, errors };
  }

  const nextSeq = store.sequence + 1;
  const actor = input.actor?.trim() || 'human-reviewer';
  const rule: LearnedRuleRecord = {
    ruleId: formatRuleId(nextSeq),
    title,
    category: input.category || 'ui',
    severity: input.severity || 'P1',
    status: 'draft',
    symptom,
    rootCause,
    badExample,
    goodExample,
    guidance: input.guidance?.trim() || `Fix "${title}": avoid the reported bad pattern and follow the approved good example.`,
    detector,
    genericPattern: input.genericPattern !== false,
    tags: Array.from(new Set((input.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean))),
    ...(input.sourceBugId?.trim() ? { sourceBugId: input.sourceBugId.trim() } : {}),
    humanApproved: false,
    metrics: {
      truePositives: 0,
      falsePositives: 0,
      precisionScore: null,
      reviewRecommended: false,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
    history: [
      {
        at: nowIso,
        action: input.sourceBugId ? 'promoted_from_bug' : 'captured',
        actor,
        note: input.sourceBugId ? `Promoted from ${input.sourceBugId}` : 'Captured from human discovery',
      },
    ],
  };

  const nextStore: LearnedRulesStore = {
    ...store,
    sequence: nextSeq,
    updatedAt: nowIso,
    rules: [...store.rules, rule],
  };

  return { ok: true, store: nextStore, rule, errors: [] };
}

export function promoteBugToDraftRule(
  store: LearnedRulesStore,
  issue: LoopIssueRecord,
  options: {
    detectorPattern?: string;
    detectorFlags?: string;
    excludePattern?: string;
    fileExtensions?: string[];
    badExample?: string;
    goodExample?: string;
    category?: LearnedRuleCategory;
    genericPattern?: boolean;
    actor?: string;
  } = {},
  nowIso = new Date().toISOString()
): { ok: boolean; store: LearnedRulesStore; rule?: LearnedRuleRecord; errors: string[] } {
  const existing = store.rules.find((r) => r.sourceBugId === issue.bugId && r.status !== 'deprecated');
  if (existing) {
    return {
      ok: false,
      store,
      errors: [`Bug ${issue.bugId} is already linked to active/pending rule ${existing.ruleId}.`],
    };
  }

  return captureDiscoveryRule(
    store,
    {
      title: issue.title,
      category: options.category || (issue.module.includes('ui') ? 'ui' : issue.module.includes('sec') ? 'security' : 'logic'),
      severity: issue.severity,
      symptom: issue.summary || issue.title,
      rootCause: issue.rootCause || 'Root cause pending review',
      badExample: options.badExample || issue.reproductionBundle?.summary || '',
      goodExample: options.goodExample || issue.fixSummary || '',
      guidance: issue.fixSummary ? `Apply verified pattern: ${issue.fixSummary}` : undefined,
      detectorPattern: options.detectorPattern,
      detectorFlags: options.detectorFlags,
      excludePattern: options.excludePattern,
      fileExtensions: options.fileExtensions,
      genericPattern: options.genericPattern ?? true,
      tags: [issue.module, ...(issue.layer ? [issue.layer] : [])],
      sourceBugId: issue.bugId,
      actor: options.actor || 'loop-curator',
    },
    nowIso
  );
}

function listFilesByExtensions(dir: string, exts: Set<string>): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesByExtensions(full, exts));
    } else if (exts.has(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

export function runRegexRuleAgainstDirectory(
  rule: LearnedRuleRecord,
  rootDir: string,
  targetDir: string,
  maxMatchesPerRule = 100
): DryRunRuleResult {
  if (rule.detector.kind !== 'regex') {
    return {
      ruleId: rule.ruleId,
      title: rule.title,
      status: rule.status,
      filesScanned: 0,
      matchedFiles: 0,
      totalHits: 0,
      matches: [],
    };
  }

  const safety = validateRegexSafety(rule.detector.pattern, rule.detector.flags || 'g');
  if (!safety.ok) {
    throw new Error(`Unsafe detector regex on rule ${rule.ruleId}: ${safety.errors.join('; ')}`);
  }

  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, targetDir);
  const extSet = new Set(rule.detector.fileExtensions.map((e) => e.toLowerCase()));
  const files = listFilesByExtensions(absTarget, extSet);
  const flags = Array.from(new Set((rule.detector.flags || 'g').split('').concat('g'))).join('');
  const patternRe = new RegExp(rule.detector.pattern, flags);
  const excludeRe = rule.detector.excludePattern ? new RegExp(rule.detector.excludePattern, 'i') : null;

  const matches: LearnedRuleMatch[] = [];
  const matchedFiles = new Set<string>();
  let totalHits = 0;

  for (const filePath of files) {
    const rel = path.relative(absRoot, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const lines = source.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i];
      if (excludeRe && excludeRe.test(lineText)) continue;
      patternRe.lastIndex = 0;
      if (patternRe.test(lineText)) {
        totalHits += 1;
        matchedFiles.add(rel);
        if (matches.length < maxMatchesPerRule) {
          matches.push({
            ruleId: rule.ruleId,
            title: rule.title,
            severity: rule.severity,
            file: rel,
            line: i + 1,
            excerpt: lineText.trim().slice(0, 160),
            guidance: rule.guidance,
          });
        }
      }
    }
  }

  return {
    ruleId: rule.ruleId,
    title: rule.title,
    status: rule.status,
    filesScanned: files.length,
    matchedFiles: matchedFiles.size,
    totalHits,
    matches,
  };
}

export function dryRunLearnedRules(
  store: LearnedRulesStore,
  options: {
    rootDir: string;
    targetDir: string;
    ruleId?: string;
    actor?: string;
    nowIso?: string;
  }
): { store: LearnedRulesStore; results: DryRunRuleResult[] } {
  const nowIso = options.nowIso || new Date().toISOString();
  const actor = options.actor || 'dry-run';
  const results: DryRunRuleResult[] = [];
  const nextRules = store.rules.map((rule) => {
    const shouldRun = options.ruleId
      ? rule.ruleId === options.ruleId
      : rule.status === 'draft' || rule.status === 'awaiting_approval';
    if (!shouldRun || rule.status === 'deprecated') return rule;

    const result = runRegexRuleAgainstDirectory(rule, options.rootDir, options.targetDir);
    results.push(result);

    const nextStatus: LearnedRuleStatus =
      rule.status === 'draft' ? 'awaiting_approval' : rule.status;

    return {
      ...rule,
      status: nextStatus,
      updatedAt: nowIso,
      metrics: {
        ...rule.metrics,
        lastDryRunAt: nowIso,
        lastDryRunFilesScanned: result.filesScanned,
        lastDryRunHits: result.totalHits,
      },
      history: [
        ...rule.history,
        {
          at: nowIso,
          action: 'dry_run' as const,
          actor,
          note: `Dry-run scanned ${result.filesScanned} file(s), ${result.totalHits} hit(s) in ${result.matchedFiles} file(s).`,
        },
      ],
    };
  });

  return {
    store: {
      ...store,
      updatedAt: nowIso,
      rules: nextRules,
    },
    results,
  };
}

export function approveLearnedRule(
  store: LearnedRulesStore,
  ruleId: string,
  options: {
    humanApproved: boolean;
    approvedBy: string;
    note?: string;
    nowIso?: string;
  }
): { ok: boolean; store: LearnedRulesStore; rule?: LearnedRuleRecord; errors: string[] } {
  const idx = store.rules.findIndex((r) => r.ruleId === ruleId);
  if (idx === -1) {
    return { ok: false, store, errors: [`Learned rule "${ruleId}" not found.`] };
  }
  const rule = store.rules[idx];
  const errors: string[] = [];

  if (rule.status === 'deprecated') {
    errors.push(`Rule ${ruleId} is deprecated and cannot be approved directly.`);
  }
  if (!options.humanApproved) {
    errors.push('Explicit human approval (humanApproved=true) is required to activate a learned rule.');
  }
  if (!options.approvedBy?.trim()) {
    errors.push('approvedBy identifier is required.');
  }
  if (!rule.badExample.trim() || !rule.goodExample.trim()) {
    errors.push('Both badExample and goodExample are required before promoting a rule.');
  }
  if (rule.detector.kind === 'regex' && !rule.metrics.lastDryRunAt) {
    errors.push('Run a dry-run on this regex rule before approving it so false-positive impact is known.');
  }

  if (errors.length > 0) {
    return { ok: false, store, errors };
  }

  const nowIso = options.nowIso || new Date().toISOString();
  const updated: LearnedRuleRecord = {
    ...rule,
    status: 'approved',
    humanApproved: true,
    approvedBy: options.approvedBy.trim(),
    approvedAt: nowIso,
    updatedAt: nowIso,
    history: [
      ...rule.history,
      {
        at: nowIso,
        action: 'approved',
        actor: options.approvedBy.trim(),
        note: options.note || 'Approved for active quality-gate scanning.',
      },
    ],
  };

  const nextRules = [...store.rules];
  nextRules[idx] = updated;
  return {
    ok: true,
    store: { ...store, updatedAt: nowIso, rules: nextRules },
    rule: updated,
    errors: [],
  };
}

export function recordLearnedRuleFeedback(
  store: LearnedRulesStore,
  ruleId: string,
  outcome: 'tp' | 'fp',
  options: { actor?: string; note?: string; nowIso?: string } = {}
): { ok: boolean; store: LearnedRulesStore; rule?: LearnedRuleRecord; errors: string[] } {
  const idx = store.rules.findIndex((r) => r.ruleId === ruleId);
  if (idx === -1) {
    return { ok: false, store, errors: [`Learned rule "${ruleId}" not found.`] };
  }
  const rule = store.rules[idx];
  const nowIso = options.nowIso || new Date().toISOString();
  const nextMetrics = recomputeMetrics({
    ...rule.metrics,
    truePositives: rule.metrics.truePositives + (outcome === 'tp' ? 1 : 0),
    falsePositives: rule.metrics.falsePositives + (outcome === 'fp' ? 1 : 0),
  });

  const updated: LearnedRuleRecord = {
    ...rule,
    updatedAt: nowIso,
    metrics: nextMetrics,
    history: [
      ...rule.history,
      {
        at: nowIso,
        action: outcome === 'tp' ? 'feedback_tp' : 'feedback_fp',
        actor: options.actor || 'human-reviewer',
        note:
          options.note ||
          (nextMetrics.reviewRecommended
            ? 'False-positive threshold reached; rule flagged for human review/deprecation.'
            : undefined),
      },
    ],
  };

  const nextRules = [...store.rules];
  nextRules[idx] = updated;
  return {
    ok: true,
    store: { ...store, updatedAt: nowIso, rules: nextRules },
    rule: updated,
    errors: [],
  };
}

export function deprecateLearnedRule(
  store: LearnedRulesStore,
  ruleId: string,
  options: { reason: string; actor?: string; nowIso?: string }
): { ok: boolean; store: LearnedRulesStore; rule?: LearnedRuleRecord; errors: string[] } {
  const idx = store.rules.findIndex((r) => r.ruleId === ruleId);
  if (idx === -1) {
    return { ok: false, store, errors: [`Learned rule "${ruleId}" not found.`] };
  }
  const reason = options.reason.trim();
  if (!reason) {
    return { ok: false, store, errors: ['A deprecation reason is required.'] };
  }
  const nowIso = options.nowIso || new Date().toISOString();
  const rule = store.rules[idx];
  const updated: LearnedRuleRecord = {
    ...rule,
    status: 'deprecated',
    deprecatedReason: reason,
    deprecatedAt: nowIso,
    updatedAt: nowIso,
    history: [
      ...rule.history,
      {
        at: nowIso,
        action: 'deprecated',
        actor: options.actor || 'human-reviewer',
        note: reason,
      },
    ],
  };

  const nextRules = [...store.rules];
  nextRules[idx] = updated;
  return {
    ok: true,
    store: { ...store, updatedAt: nowIso, rules: nextRules },
    rule: updated,
    errors: [],
  };
}

export function exportPortableRulesPack(store: LearnedRulesStore, nowIso = new Date().toISOString()) {
  const portable = store.rules
    .filter((r) => r.status === 'approved' && r.genericPattern)
    .filter((r) => {
      const check = assertNoConfidentialLeak(
        `${r.title}\n${r.symptom}\n${r.rootCause}\n${r.badExample}\n${r.goodExample}\n${r.guidance}`
      );
      return check.ok;
    })
    .map((r) => ({
      ruleId: r.ruleId,
      title: r.title,
      category: r.category,
      severity: r.severity,
      symptom: r.symptom,
      rootCause: r.rootCause,
      badExample: r.badExample,
      goodExample: r.goodExample,
      guidance: r.guidance,
      detector: r.detector,
      tags: r.tags,
      precisionScore: r.metrics.precisionScore,
    }));

  return {
    schemaVersion: '1.0.0',
    exportedAt: nowIso,
    sourceStoreId: store.storeId,
    rulesCount: portable.length,
    rules: portable,
  };
}

export function summarizeLearnedRules(store: LearnedRulesStore) {
  const byStatus: Record<LearnedRuleStatus, number> = {
    draft: 0,
    awaiting_approval: 0,
    approved: 0,
    deprecated: 0,
  };
  let reviewRecommendedCount = 0;

  for (const rule of store.rules) {
    byStatus[rule.status] += 1;
    if (rule.status === 'approved' && rule.metrics.reviewRecommended) {
      reviewRecommendedCount += 1;
    }
  }

  return {
    total: store.rules.length,
    byStatus,
    reviewRecommendedCount,
  };
}

export function loadLearnedRulesStoreFromFile(filePath: string): LearnedRulesStore {
  if (!fs.existsSync(filePath)) {
    return createEmptyLearnedRulesStore();
  }
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const check = validateLearnedRulesStore(raw);
  if (!check.ok) {
    throw new Error(`Invalid learned rules store at ${filePath}: ${check.errors.join('; ')}`);
  }
  return raw as LearnedRulesStore;
}

export function saveLearnedRulesStoreToFile(filePath: string, store: LearnedRulesStore): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}
