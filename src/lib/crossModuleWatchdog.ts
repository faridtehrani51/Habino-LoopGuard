import { CrossModuleAuditInput, CrossModuleCheckResult, runCrossModuleReconciliation } from './crossModuleReconciliationEngine';
import { habinoFinancialAuditLogger } from './errorLogger';
import { recordSystemAuditEvent } from './systemAuditService';

export interface CrossModuleWatchdogResult {
  checkedAt: string;
  tenantId: string;
  triggerAction: string;
  totalChecks: number;
  criticalCount: number;
  warningCount: number;
  failingCheckIds: string[];
  warningCheckIds: string[];
  telemetryEmitted: boolean;
  throttled: boolean;
}

export interface WatchdogDiagnosticRecord {
  id: string;
  checkedAt: string;
  tenantId: string;
  triggerAction: string;
  criticalCount: number;
  warningCount: number;
  failingCheckIds: string[];
  warningCheckIds: string[];
  recordCounts: {
    invoices: number;
    inventory: number;
    clients: number;
    entries: number;
    banks: number;
    checks: number;
  };
}

const DEFAULT_THROTTLE_MS = 60_000;
const MAX_WATCHDOG_HISTORY = 50;
const recentTelemetryTimestamps = new Map<string, number>();
const watchdogHistory: WatchdogDiagnosticRecord[] = [];
const watchdogListeners = new Set<(records: WatchdogDiagnosticRecord[]) => void>();

const notifyWatchdogListeners = () => {
  const snapshot = [...watchdogHistory];
  watchdogListeners.forEach(listener => {
    try {
      listener(snapshot);
    } catch {
      // Ignore listener failures
    }
  });
};

export function getCrossModuleWatchdogHistory(tenantId?: string): WatchdogDiagnosticRecord[] {
  if (!tenantId || tenantId === 'all') return [...watchdogHistory];
  return watchdogHistory.filter(rec => rec.tenantId === tenantId);
}

export function clearCrossModuleWatchdogHistory(): void {
  watchdogHistory.length = 0;
  notifyWatchdogListeners();
}

export function subscribeCrossModuleWatchdog(
  listener: (records: WatchdogDiagnosticRecord[]) => void
): () => void {
  watchdogListeners.add(listener);
  return () => {
    watchdogListeners.delete(listener);
  };
}

const sanitizeToken = (value: string, fallback: string): string => {
  const cleaned = String(value || '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
};

/**
 * Privacy-safe reasonCode builder for cross-module drift telemetry.
 * STRICT RULE (Section 8.3): Never emit amounts, client names, invoice numbers, or PII.
 */
export function buildSanitizedDriftReasonCode(
  triggerAction: string,
  criticalCheckIds: string[],
  warningCheckIds: string[]
): string {
  const actionToken = sanitizeToken(triggerAction, 'MUTATION');
  const critList = criticalCheckIds.map(id => sanitizeToken(id, 'check')).slice(0, 5).join(',');
  const warnList = warningCheckIds.map(id => sanitizeToken(id, 'check')).slice(0, 5).join(',');
  const parts = [`act_${actionToken}`];
  if (critList) parts.push(`crit_${critList}`);
  if (warnList) parts.push(`warn_${warnList}`);
  const raw = parts.join('; ');
  return raw.slice(0, 235);
}

/**
 * Silent Cross-Module Watchdog (Super Admin Telemetry Only)
 * - Evaluates all cross-module invariants silently in memory after financial mutations.
 * - Never blocks tenant mutations or throws.
 * - Never exposes PII, amounts, or tenant names in local or cloud telemetry.
 */
export function evaluateSilentCrossModuleWatchdog(
  input: CrossModuleAuditInput,
  triggerAction: string,
  options?: {
    throttleMs?: number;
    emitTelemetry?: boolean;
    nowMs?: number;
  }
): CrossModuleWatchdogResult {
  const tenantId = input.tenantId && input.tenantId !== 'all' ? input.tenantId : 'tenant-main';
  const nowMs = options?.nowMs ?? Date.now();
  const throttleMs = options?.throttleMs ?? DEFAULT_THROTTLE_MS;
  const shouldEmit = options?.emitTelemetry !== false;

  try {
    const report = runCrossModuleReconciliation({
      ...input,
      tenantId
    });

    const criticalChecks: CrossModuleCheckResult[] = report.checks.filter(c => c.status === 'critical');
    const warningChecks: CrossModuleCheckResult[] = report.checks.filter(c => c.status === 'warning');
    const failingCheckIds = criticalChecks.map(c => c.id);
    const warningCheckIds = warningChecks.map(c => c.id);

    if (criticalChecks.length === 0 && warningChecks.length === 0) {
      return {
        checkedAt: report.generatedAt,
        tenantId,
        triggerAction,
        totalChecks: report.totalChecks,
        criticalCount: 0,
        warningCount: 0,
        failingCheckIds: [],
        warningCheckIds: [],
        telemetryEmitted: false,
        throttled: false
      };
    }

    const reasonCode = buildSanitizedDriftReasonCode(triggerAction, failingCheckIds, warningCheckIds);
    const dedupKey = `${tenantId}::${failingCheckIds.join(',')}::${warningCheckIds.join(',')}`;
    const lastSentAt = recentTelemetryTimestamps.get(dedupKey);
    const isThrottled = lastSentAt !== undefined && nowMs - lastSentAt < throttleMs;

    if (!isThrottled) {
      watchdogHistory.unshift({
        id: `wd-${nowMs}-${watchdogHistory.length}`,
        checkedAt: report.generatedAt,
        tenantId,
        triggerAction: sanitizeToken(triggerAction, 'MUTATION'),
        criticalCount: criticalChecks.length,
        warningCount: warningChecks.length,
        failingCheckIds,
        warningCheckIds,
        recordCounts: {
          invoices: (input.invoices || []).length,
          inventory: (input.inventory || []).length,
          clients: (input.clients || []).length,
          entries: (input.accountingEntries || []).length,
          banks: (input.bankAccounts || []).length,
          checks: (input.checks || []).length
        }
      });
      if (watchdogHistory.length > MAX_WATCHDOG_HISTORY) {
        watchdogHistory.length = MAX_WATCHDOG_HISTORY;
      }
      notifyWatchdogListeners();
    }

    if (shouldEmit && !isThrottled) {
      recentTelemetryTimestamps.set(dedupKey, nowMs);

      habinoFinancialAuditLogger.logEvent('CROSS_MODULE_DRIFT_DETECTED', {
        docIdentifier: `WATCHDOG-${sanitizeToken(triggerAction, 'OP')}`,
        tenantId,
        status: criticalChecks.length > 0 ? 'FAILED' : 'PENDING',
        summaryFa: `پایشگر عرضی پس از ${sanitizeToken(triggerAction, 'OP')}: ${criticalChecks.length} خطای بحرانی و ${warningChecks.length} هشدار ساختاری`,
        metadata: {
          triggerAction: sanitizeToken(triggerAction, 'OP'),
          criticalCount: criticalChecks.length,
          warningCount: warningChecks.length,
          failingCheckIds,
          warningCheckIds,
          reasonCode
        }
      });

      void recordSystemAuditEvent({
        action: 'CROSS_MODULE_DRIFT_DETECTED',
        tenantId,
        resourceType: 'cross_module_audit',
        resourceId: sanitizeToken(triggerAction, 'MUTATION'),
        outcome: criticalChecks.length > 0 ? 'failed' : 'observed',
        reasonCode
      });
    }

    return {
      checkedAt: report.generatedAt,
      tenantId,
      triggerAction,
      totalChecks: report.totalChecks,
      criticalCount: criticalChecks.length,
      warningCount: warningChecks.length,
      failingCheckIds,
      warningCheckIds,
      telemetryEmitted: shouldEmit && !isThrottled,
      throttled: isThrottled
    };
  } catch {
    return {
      checkedAt: new Date(nowMs).toISOString(),
      tenantId,
      triggerAction,
      totalChecks: 0,
      criticalCount: 0,
      warningCount: 0,
      failingCheckIds: [],
      warningCheckIds: [],
      telemetryEmitted: false,
      throttled: false
    };
  }
}

export function resetCrossModuleWatchdogThrottleForTests(): void {
  recentTelemetryTimestamps.clear();
  watchdogHistory.length = 0;
  notifyWatchdogListeners();
}
