/**
 * Habino LoopGuard — Generic Deterministic Scenario & Invariant Runner
 *
 * Strictly domain-agnostic: knows nothing about accounting, ERP, e-commerce,
 * or any specific host application. Host projects supply isolated synthetic
 * fixture generators, actions, independent oracles, semantic metadata checks,
 * and serializer round-trip assertions via domain-specific scenario packs.
 */

export type ScenarioSeverity = 'critical' | 'warning';

export type ScenarioInvariantCategory =
  | 'math_oracle'
  | 'semantic_metadata'
  | 'serializer_roundtrip'
  | 'lifecycle'
  | 'security_boundary'
  | 'custom';

export interface SeededRng {
  /** Uniform float in [0, 1). */
  next: () => number;
  /** Integer in [min, max] inclusive. */
  int: (min: number, max: number) => number;
  /** Rounded float in [min, max]. */
  float: (min: number, max: number, decimals?: number) => number;
  /** Boolean with configurable true probability. */
  bool: (probability?: number) => boolean;
  /** Picks one element from a non-empty array. */
  pick: <T>(items: readonly T[]) => T;
}

export interface ScenarioContext {
  readonly seed: number;
  readonly iteration: number;
  readonly rng: SeededRng;
}

export interface ScenarioCheckOutcome {
  passed: boolean;
  message?: string;
  expected?: unknown;
  actual?: unknown;
  details?: string[];
}

export interface ScenarioInvariant<TFixture, TResult> {
  id: string;
  title: string;
  category: ScenarioInvariantCategory;
  severity: ScenarioSeverity;
  check: (fixture: TFixture, result: TResult, ctx: ScenarioContext) => ScenarioCheckOutcome | boolean;
}

export interface ScenarioDefinition<TFixture = any, TResult = any> {
  id: string;
  title: string;
  description?: string;
  tags?: string[];
  /** Number of iterations for this scenario (overrides suite default when set). */
  iterations?: number;
  /** Generates isolated synthetic data in memory — MUST NOT read/write real user data. */
  generateFixture: (ctx: ScenarioContext) => TFixture;
  /** Executes the unit/flow under test against the synthetic fixture. */
  execute: (fixture: TFixture, ctx: ScenarioContext) => TResult | Promise<TResult>;
  /** Independent checks covering math oracles, semantic metadata, round-trips, or lifecycle. */
  invariants: ReadonlyArray<ScenarioInvariant<TFixture, TResult>>;
}

export interface ScenarioFailure {
  scenarioId: string;
  scenarioTitle: string;
  invariantId: string;
  invariantTitle: string;
  category: ScenarioInvariantCategory;
  severity: ScenarioSeverity;
  seed: number;
  iteration: number;
  message: string;
  expected?: unknown;
  actual?: unknown;
  details?: string[];
  fixtureSummary?: string;
}

export interface ScenarioSummaryRow {
  scenarioId: string;
  scenarioTitle: string;
  iterations: number;
  passedIterations: number;
  failedIterations: number;
  criticalFailures: number;
  warningFailures: number;
}

export interface ScenarioSuiteReport {
  packName: string;
  generatedAt: string;
  baseSeed: number;
  totalScenarios: number;
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  criticalFailures: number;
  warningFailures: number;
  durationMs: number;
  scenarios: ScenarioSummaryRow[];
  failures: ScenarioFailure[];
}

export interface RunScenarioSuiteOptions {
  packName?: string;
  seed?: number;
  iterations?: number;
  tags?: string[];
  scenarioIds?: string[];
  failFast?: boolean;
  /** Caps repeated failures stored per (scenarioId, invariantId) pair. */
  maxFailuresPerInvariant?: number;
  summarizeFixture?: (fixture: unknown) => string;
}

export interface LoopGuardFindingInput {
  id: string;
  title: string;
  severity: 'P0' | 'P1' | 'P2';
  module: string;
  filePaths: string[];
  summary: string;
  reproSeed: string;
}

/**
 * Mulberry32 deterministic PRNG so every failure can be reproduced bit-for-bit
 * from the reported seed and iteration number.
 */
export function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(next() * (hi - lo + 1));
  };
  const float = (min: number, max: number, decimals = 2): number => {
    const value = min + next() * (max - min);
    const factor = Math.pow(10, Math.max(0, decimals));
    return Math.round(value * factor) / factor;
  };
  const bool = (probability = 0.5): boolean => next() < probability;
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array.');
    }
    return items[Math.floor(next() * items.length)];
  };
  return { next, int, float, bool, pick };
}

function safeSummarize(value: unknown, custom?: (fixture: unknown) => string): string {
  try {
    if (custom) return custom(value);
    const json = JSON.stringify(value);
    if (!json) return String(value);
    return json.length > 360 ? `${json.slice(0, 357)}...` : json;
  } catch {
    return '[unserializable fixture]';
  }
}

function deriveIterationSeed(baseSeed: number, scenarioIndex: number, iteration: number): number {
  let h = (baseSeed ^ Math.imul(scenarioIndex + 1, 0x9e3779b1)) >>> 0;
  h = (h ^ Math.imul(iteration + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return h >>> 0;
}

function normalizeOutcome(raw: ScenarioCheckOutcome | boolean, invariantTitle: string): ScenarioCheckOutcome {
  if (typeof raw === 'boolean') {
    return raw ? { passed: true } : { passed: false, message: `Invariant failed: ${invariantTitle}` };
  }
  return {
    passed: Boolean(raw.passed),
    message: raw.message || (raw.passed ? undefined : `Invariant failed: ${invariantTitle}`),
    expected: raw.expected,
    actual: raw.actual,
    details: raw.details
  };
}

export async function runScenarioSuite(
  scenarios: ReadonlyArray<ScenarioDefinition<any, any>>,
  options: RunScenarioSuiteOptions = {}
): Promise<ScenarioSuiteReport> {
  const startMs = Date.now();
  const baseSeed = Number.isFinite(options.seed) ? Math.floor(options.seed!) >>> 0 : 20261224;
  const defaultIterations = Math.max(1, Math.floor(options.iterations ?? 25));
  const maxFailuresPerInvariant = Math.max(1, Math.floor(options.maxFailuresPerInvariant ?? 3));

  const tagFilter = options.tags?.length ? new Set(options.tags.map(t => t.toLowerCase())) : null;
  const idFilter = options.scenarioIds?.length ? new Set(options.scenarioIds) : null;

  const selected = scenarios.filter(scenario => {
    if (idFilter && !idFilter.has(scenario.id)) return false;
    if (tagFilter) {
      const scenarioTags = (scenario.tags || []).map(t => t.toLowerCase());
      if (!scenarioTags.some(t => tagFilter.has(t))) return false;
    }
    return true;
  });

  const failures: ScenarioFailure[] = [];
  const invariantFailureCounts = new Map<string, number>();
  const summaryRows: ScenarioSummaryRow[] = [];

  let totalRuns = 0;
  let passedRuns = 0;
  let failedRuns = 0;
  let criticalFailures = 0;
  let warningFailures = 0;
  let aborted = false;

  for (let sIdx = 0; sIdx < selected.length && !aborted; sIdx++) {
    const scenario = selected[sIdx];
    const runCount = Math.max(1, Math.floor(scenario.iterations ?? defaultIterations));
    const row: ScenarioSummaryRow = {
      scenarioId: scenario.id,
      scenarioTitle: scenario.title,
      iterations: 0,
      passedIterations: 0,
      failedIterations: 0,
      criticalFailures: 0,
      warningFailures: 0
    };

    for (let iteration = 0; iteration < runCount; iteration++) {
      const iterSeed = deriveIterationSeed(baseSeed, sIdx, iteration);
      const ctx: ScenarioContext = { seed: iterSeed, iteration, rng: createSeededRng(iterSeed) };
      totalRuns++;
      row.iterations++;

      let fixture: unknown;
      let iterationFailed = false;
      try {
        fixture = scenario.generateFixture(ctx);
        const result = await scenario.execute(fixture, ctx);
        for (const invariant of scenario.invariants) {
          const outcome = normalizeOutcome(invariant.check(fixture, result, ctx), invariant.title);
          if (!outcome.passed) {
            iterationFailed = true;
            if (invariant.severity === 'critical') {
              criticalFailures++;
              row.criticalFailures++;
            } else {
              warningFailures++;
              row.warningFailures++;
            }
            const key = `${scenario.id}::${invariant.id}`;
            const seen = invariantFailureCounts.get(key) ?? 0;
            if (seen < maxFailuresPerInvariant) {
              invariantFailureCounts.set(key, seen + 1);
              failures.push({
                scenarioId: scenario.id,
                scenarioTitle: scenario.title,
                invariantId: invariant.id,
                invariantTitle: invariant.title,
                category: invariant.category,
                severity: invariant.severity,
                seed: iterSeed,
                iteration,
                message: outcome.message || invariant.title,
                expected: outcome.expected,
                actual: outcome.actual,
                details: outcome.details,
                fixtureSummary: safeSummarize(fixture, options.summarizeFixture)
              });
            }
          }
        }
      } catch (err) {
        iterationFailed = true;
        criticalFailures++;
        row.criticalFailures++;
        const key = `${scenario.id}::runtime_exception`;
        const seen = invariantFailureCounts.get(key) ?? 0;
        if (seen < maxFailuresPerInvariant) {
          invariantFailureCounts.set(key, seen + 1);
          failures.push({
            scenarioId: scenario.id,
            scenarioTitle: scenario.title,
            invariantId: 'runtime_exception',
            invariantTitle: 'No unhandled exception during scenario execution',
            category: 'lifecycle',
            severity: 'critical',
            seed: iterSeed,
            iteration,
            message: err instanceof Error ? err.message : String(err),
            fixtureSummary: fixture !== undefined ? safeSummarize(fixture, options.summarizeFixture) : undefined
          });
        }
      }

      if (iterationFailed) {
        failedRuns++;
        row.failedIterations++;
        if (options.failFast) {
          aborted = true;
          break;
        }
      } else {
        passedRuns++;
        row.passedIterations++;
      }
    }

    summaryRows.push(row);
  }

  return {
    packName: options.packName || 'generic-scenario-pack',
    generatedAt: new Date().toISOString(),
    baseSeed,
    totalScenarios: selected.length,
    totalRuns,
    passedRuns,
    failedRuns,
    criticalFailures,
    warningFailures,
    durationMs: Date.now() - startMs,
    scenarios: summaryRows,
    failures
  };
}

export function formatScenarioReportMarkdown(report: ScenarioSuiteReport): string {
  const lines: string[] = [
    `# Scenario Report — ${report.packName}`,
    '',
    `- **Base Seed:** \`${report.baseSeed}\``,
    `- **Scenarios:** ${report.totalScenarios} | **Runs:** ${report.totalRuns} (passed: ${report.passedRuns}, failed: ${report.failedRuns})`,
    `- **Failures:** critical=${report.criticalFailures}, warning=${report.warningFailures}`,
    `- **Duration:** ${report.durationMs}ms`,
    '',
    '| Scenario | Runs | Passed | Failed | Critical | Warning |',
    '| :--- | :---: | :---: | :---: | :---: | :---: |'
  ];

  for (const row of report.scenarios) {
    lines.push(
      `| \`${row.scenarioId}\` — ${row.scenarioTitle} | ${row.iterations} | ${row.passedIterations} | ${row.failedIterations} | ${row.criticalFailures} | ${row.warningFailures} |`
    );
  }

  if (report.failures.length > 0) {
    lines.push('', '## Sampled Failures (Deterministic Repro Seeds)', '');
    for (const failure of report.failures) {
      lines.push(
        `- **[${failure.severity.toUpperCase()} / ${failure.category}]** \`${failure.scenarioId}.${failure.invariantId}\` (seed=\`${failure.seed}\`, iter=${failure.iteration}): ${failure.message}`
      );
      if (failure.expected !== undefined || failure.actual !== undefined) {
        lines.push(`  - expected: \`${JSON.stringify(failure.expected)}\` | actual: \`${JSON.stringify(failure.actual)}\``);
      }
      if (failure.details?.length) {
        for (const detail of failure.details) {
          lines.push(`  - ${detail}`);
        }
      }
    }
  } else {
    lines.push('', 'All scenario invariants passed with zero failures.');
  }

  return lines.join('\n');
}

export function scenarioFailuresToFindings(
  report: ScenarioSuiteReport,
  moduleName = 'scenario-pack'
): LoopGuardFindingInput[] {
  const grouped = new Map<string, ScenarioFailure>();
  for (const failure of report.failures) {
    const key = `${failure.scenarioId}::${failure.invariantId}`;
    if (!grouped.has(key)) grouped.set(key, failure);
  }

  return Array.from(grouped.values()).map((failure, index) => ({
    id: `SCN-${String(index + 1).padStart(3, '0')}`,
    title: `${failure.scenarioTitle}: ${failure.invariantTitle}`,
    severity: failure.severity === 'critical' ? 'P0' : 'P1',
    module: moduleName,
    filePaths: [],
    summary: failure.message,
    reproSeed: `${report.packName}:${failure.scenarioId}:seed=${failure.seed}:iter=${failure.iteration}`
  }));
}
