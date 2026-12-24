import fs from 'node:fs';
import path from 'node:path';
import type { ExternalFaultProbeInput } from './engineeringLoopCore.ts';
import {
  loadLearnedRulesStoreFromFile,
  runRegexRuleAgainstDirectory,
  type LearnedRuleRecord,
} from './learningEngine.ts';

export type BuiltInUiAuditRuleId =
  | 'ui-form-price-label-integrity'
  | 'ui-isolated-paper-dark-contrast'
  | 'ui-table-description-horizontal-width'
  | 'ui-floating-dropdown-auto-close'
  | 'ui-export-download-hygiene'
  | 'ui-modal-form-close-on-submit'
  | 'ui-oversized-action-button'
  | 'ui-table-status-highlight-pill'
  | 'ui-modal-background-scroll-lock'
  | 'ui-fullscreen-modal-isolation'
  | 'ui-minimal-surface-token-alignment'
  | 'ui-native-dialog-and-raw-portal'
  | 'ui-unconfirmed-destructive-delete';

export interface UiAuditFinding {
  ruleId: BuiltInUiAuditRuleId | (string & {});
  file: string;
  line: number;
  message: string;
  severity?: 'warning' | 'critical';
}

export type NewUiAuditRuleSeverity = 'warning' | 'critical';

export interface UiAuditOptions {
  targetDir: string;
  cssFiles?: string[];
  rootDir?: string;
  newRuleSeverity?: NewUiAuditRuleSeverity;
  learnedRules?: LearnedRuleRecord[];
  learnedRulesPath?: string;
}

export interface UiAuditReport {
  generatedAt: string;
  scannedFiles: number;
  layers: Array<{
    id: string;
    title: string;
    probes: ExternalFaultProbeInput[];
  }>;
  findings: UiAuditFinding[];
}

const listTsxFiles = (dir: string): string[] => {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsxFiles(full));
    } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.jsx')) {
      results.push(full);
    }
  }
  return results;
};

const listCodeFiles = (dir: string): string[] => {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listCodeFiles(full));
    } else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
};

const stripJsxTags = (html: string): string =>
  html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const DARK_TEXT_UTILITY =
  /\btext-(?:slate-(?:700|800|900|950)|black|gray-(?:700|800|900|950)|neutral-(?:700|800|900|950)|zinc-(?:700|800|900|950))\b/;

const ANY_EXPLICIT_TEXT_COLOR =
  /\btext-(?:slate|gray|neutral|zinc|black|emerald|rose|amber|blue|indigo|teal|red|green|violet|white)\b|\bstyle=\{[^}]*color\b/;

/**
 * Audit #1 (Generalized): Form Price / Cost Label Integrity
 * Detects buy/cost inputs missing visible labels, relying solely on sr-only labels,
 * or carrying mismatched sale-price labels/placeholders (supports English & Persian).
 */
export function scanFormPriceLabels(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const inputRegex = /<input\b([\s\S]*?)\/?>/g;
    let match: RegExpExecArray | null;

    while ((match = inputRegex.exec(source)) !== null) {
      const attrs = match[1];
      const pos = match.index;
      const line = source.slice(0, pos).split('\n').length;
      const idMatch = attrs.match(/\bid="([^"]+)"/);
      const id = idMatch ? idMatch[1] : null;
      const ariaLabelMatch = attrs.match(/\baria-label="([^"]+)"/);
      const placeholderMatch = attrs.match(/\bplaceholder="([^"]+)"/);

      const isBuyInput =
        /\b(value|onChange|id|name)\s*=[\s\S]{0,80}\b(openingBuyPrice|buyPrice|purchasePrice|unitCost|costPrice|setBuyPrice|setOpeningBuyPrice|setPurchasePrice|setCostPrice)\b/i.test(
          attrs
        ) || Boolean(id && /(buy|cost|purchase)[-_]?price/i.test(id));

      const isSellInput =
        /\b(value|onChange|id|name)\s*=[\s\S]{0,80}\b(sellPrice|salePrice|sellingPrice|wholesalePrice|colleaguePrice|setSellPrice|setSalePrice|setSellingPrice)\b/i.test(
          attrs
        ) || Boolean(id && /(sell|sale|selling)[-_]?price/i.test(id));

      if (!isBuyInput && !isSellInput) continue;

      let visibleLabelText = '';
      let hasSrOnlyLabel = false;

      if (id) {
        const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const labelMatch = source.match(
          new RegExp(`<label\\b([^>]*\\bhtmlFor=["']${escapedId}["'][^>]*)>([\\s\\S]*?)<\\/label>`)
        );
        if (labelMatch) {
          if (/\bsr-only\b/.test(labelMatch[1])) {
            hasSrOnlyLabel = true;
          } else {
            visibleLabelText = stripJsxTags(labelMatch[2]);
          }
        } else {
          const windowBefore = source.slice(Math.max(0, pos - 500), pos);
          const lastLabel = [...windowBefore.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)].pop();
          if (lastLabel) {
            if (/\bsr-only\b/.test(lastLabel[1])) {
              hasSrOnlyLabel = true;
            } else {
              visibleLabelText = stripJsxTags(lastLabel[2]);
            }
          }
        }
      } else {
        const windowBefore = source.slice(Math.max(0, pos - 500), pos);
        const lastLabel = [...windowBefore.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/g)].pop();
        if (lastLabel && !/\bsr-only\b/.test(lastLabel[1])) {
          visibleLabelText = stripJsxTags(lastLabel[2]);
        }
      }

      const effectiveDescriptor = `${visibleLabelText} ${ariaLabelMatch?.[1] || ''}`.trim();
      const placeholderText = placeholderMatch?.[1] || '';

      const mentionsSale =
        /(قیمت فروش|تعرفه فروش|فروش همکار|فروش عمده|\bsale\s*price\b|\bselling\s*price\b|\bwholesale\s*price\b)/i;
      const mentionsBuyOrCost =
        /(خرید|بها|هزینه|اول دوره|\bbuy\s*price\b|\bpurchase\s*price\b|\bcost\b|\bopening\b)/i;
      const mentionsBuyOnly = /(قیمت خرید|\bbuy\s*price\b|\bpurchase\s*price\b)/i;
      const mentionsSaleOrTariff = /(فروش|تعرفه|\bsale\b|\bsell\b|\bprice\b)/i;

      if (isBuyInput) {
        if (hasSrOnlyLabel && !visibleLabelText) {
          findings.push({
            ruleId: 'ui-form-price-label-integrity',
            file: rel,
            line,
            message: `Input "${id || 'buyPrice'}" uses an sr-only label instead of a visible buy/cost label.`,
          });
        }
        if (!effectiveDescriptor) {
          findings.push({
            ruleId: 'ui-form-price-label-integrity',
            file: rel,
            line,
            message: `Input "${id || 'buyPrice'}" is missing a visible label or aria-label.`,
          });
        } else if (mentionsSale.test(effectiveDescriptor) && !mentionsBuyOrCost.test(effectiveDescriptor)) {
          findings.push({
            ruleId: 'ui-form-price-label-integrity',
            file: rel,
            line,
            message: `Buy/cost input "${id || 'buyPrice'}" is mislabeled as a sale price: "${effectiveDescriptor}".`,
          });
        }
        if (mentionsSale.test(placeholderText) && !mentionsBuyOrCost.test(placeholderText)) {
          findings.push({
            ruleId: 'ui-form-price-label-integrity',
            file: rel,
            line,
            message: `Buy/cost input "${id || 'buyPrice'}" placeholder falsely says sale price: "${placeholderText}".`,
          });
        }
      }

      if (isSellInput && !isBuyInput) {
        if (effectiveDescriptor && mentionsBuyOnly.test(effectiveDescriptor) && !mentionsSaleOrTariff.test(effectiveDescriptor)) {
          findings.push({
            ruleId: 'ui-form-price-label-integrity',
            file: rel,
            line,
            message: `Sale input "${id || 'sellPrice'}" is mislabeled as a buy price: "${effectiveDescriptor}".`,
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Audit #2 (Generalized): Isolated White-Paper / Printable Surface Dark-Mode Contrast
 * Detects white printable surfaces lacking unconditional dark text utilities,
 * bare <td> cells inside isolated printable documents, and CSS dark-mode overrides
 * that exclude descendants (`:not([data-*-isolated="true"] *)`) without locking root ink.
 */
export function scanIsolatedPaperContrast(
  files: string[],
  rootDir: string,
  cssFiles: string[] = []
): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  // 1. Check CSS files for descendant-only isolation exclusions that leave the root vulnerable.
  for (const cssPath of cssFiles) {
    if (!fs.existsSync(cssPath)) continue;
    const rel = path.relative(rootDir, cssPath).replace(/\\/g, '/');
    const css = fs.readFileSync(cssPath, 'utf8');
    const exclusionPattern = /:not\(\[(data-[a-z0-9-]*isolated)=["']true["']\]\s+\*\)/gi;
    const seenAttrs = new Set<string>();
    let cssMatch: RegExpExecArray | null;
    while ((cssMatch = exclusionPattern.exec(css)) !== null) {
      const attr = cssMatch[1].toLowerCase();
      if (seenAttrs.has(attr)) continue;
      seenAttrs.add(attr);
      const lockPattern = new RegExp(`\\[${attr}=['"]true['"]\\]\\.bg-white\\s*\\{[^}]*color\\s*:`, 'i');
      if (!lockPattern.test(css)) {
        const line = css.slice(0, cssMatch.index).split('\n').length;
        findings.push({
          ruleId: 'ui-isolated-paper-dark-contrast',
          file: rel,
          line,
          message: `CSS excludes descendants of [${attr}="true"] from dark-mode overrides without locking root ink color on [${attr}="true"].bg-white.`,
        });
      }
    }
  }

  // 2. Check TSX/JSX printable surfaces and isolated document table cells.
  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const hasIsolatedPaper = /data-[a-z0-9-]*isolated="true"/i.test(source);
    const hasPrintableRoot = /id="printable-[^"]+"|id="[^"]*-printable[^"]*"/i.test(source);
    if (!hasIsolatedPaper && !hasPrintableRoot) continue;

    const openingTagRegex =
      /<(?:div|article|section)\b([^>]*?(?:data-[a-z0-9-]*isolated="true"|id="printable-[^"]+"|id="[^"]*-printable[^"]*")[^>]*)>/gi;
    let match: RegExpExecArray | null;
    while ((match = openingTagRegex.exec(source)) !== null) {
      const attrs = match[1];
      if (!/\bbg-white\b/.test(attrs)) continue;
      const line = source.slice(0, match.index).split('\n').length;
      const classMatch = attrs.match(/\bclassName=\{`([\s\S]*?)`\}|\bclassName="([^"]*)"/);
      const staticClasses = classMatch ? (classMatch[2] ?? classMatch[1].replace(/\$\{[^}]*\}/g, ' ')) : '';
      if (!DARK_TEXT_UTILITY.test(staticClasses)) {
        findings.push({
          ruleId: 'ui-isolated-paper-dark-contrast',
          file: rel,
          line,
          message: `Printable bg-white surface lacks an unconditional dark text-* utility (risks white-on-white in dark mode).`,
        });
      }
    }

    if (hasIsolatedPaper) {
      const tdRegex = /<td\b([^>]*)>/g;
      let tdMatch: RegExpExecArray | null;
      while ((tdMatch = tdRegex.exec(source)) !== null) {
        if (ANY_EXPLICIT_TEXT_COLOR.test(tdMatch[1])) continue;
        const line = source.slice(0, tdMatch.index).split('\n').length;
        findings.push({
          ruleId: 'ui-isolated-paper-dark-contrast',
          file: rel,
          line,
          message: `<td> inside isolated printable document lacks an explicit text color class (risks inheriting light dark-mode ink).`,
        });
      }
    }
  }

  return findings;
}

/**
 * Audit #3 (Generalized): Table Description Horizontal Width Guard
 * Detects description/memo/narration headers in data tables that lack a horizontal
 * min-w-* width utility, causing long text to wrap vertically into a narrow column.
 */
export function scanTableDescriptionWidths(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];
  const headerRegex = /<th\b([^>]*)>([\s\S]*?)<\/th>/g;
  const targetLabelRegex =
    /^(شرح سند|شرح آرتیکل سند|شرح آرتیکل مالی|شرح تراکنش|شرح عملیات|شرح \/ طرف حساب|شرح رویداد مالی|description|memo|narration|entry description|transaction description)$/i;
  const hasMinWidth =
    /\bmin-w-(?:\[(?:1[6-9]\d|[2-9]\d\d|\d{4,})px\]|\[(?:1[2-9]|[2-9]\d)rem\]|(?:4[48]|5[26]|6[04]|72|80|96))(?=\s|"|'|`|$)/;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = headerRegex.exec(source)) !== null) {
      const attrs = match[1];
      const text = stripJsxTags(match[2]);
      if (!targetLabelRegex.test(text)) continue;
      if (!hasMinWidth.test(attrs)) {
        const line = source.slice(0, match.index).split('\n').length;
        findings.push({
          ruleId: 'ui-table-description-horizontal-width',
          file: rel,
          line,
          message: `<th "${text}"> lacks a horizontal min-w-* class (risks squeezing description text vertically).`,
        });
      }
    }
  }

  return findings;
}

/**
 * Audit #4 (Generalized): Floating Dropdown / Popover Auto-Close Guard
 * Detects native <details> elements used for floating dropdown menus (which stay stuck open)
 * and interactive floating popovers lacking outside-click or Escape auto-close listeners.
 */
export function scanFloatingDropdownAutoClose(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');

    const detailsRegex = /<details\b[\s\S]*?<\/details>/g;
    let dMatch: RegExpExecArray | null;
    while ((dMatch = detailsRegex.exec(source)) !== null) {
      const block = dMatch[0];
      if (/\babsolute\b/.test(block) && /\btop-full\b/.test(block)) {
        const line = source.slice(0, dMatch.index).split('\n').length;
        findings.push({
          ruleId: 'ui-floating-dropdown-auto-close',
          file: rel,
          line,
          message: 'Native <details> wraps a floating dropdown menu (does not auto-close on item click, outside click, or Escape).',
        });
      }
    }

    const hasOutsideClick = /addEventListener\(\s*['"](?:pointerdown|mousedown)['"]/.test(source);
    const hasEscape = /\bEscape\b/.test(source);
    const classAttrRegex = /className=(?:"([^"]*)"|\{`([\s\S]*?)`\})/g;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = classAttrRegex.exec(source)) !== null) {
      const classes = cMatch[1] ?? cMatch[2] ?? '';
      if (!/\btop-full\b/.test(classes) || !/\bshadow-(?:lg|xl|2xl)\b/.test(classes)) continue;
      if (/\bpointer-events-none\b/.test(classes)) continue;
      const line = source.slice(0, cMatch.index).split('\n').length;
      if (!hasOutsideClick) {
        findings.push({
          ruleId: 'ui-floating-dropdown-auto-close',
          file: rel,
          line,
          message: 'Floating dropdown/popover lacks a pointerdown/mousedown outside-click auto-close handler.',
        });
      }
      if (!hasEscape) {
        findings.push({
          ruleId: 'ui-floating-dropdown-auto-close',
          file: rel,
          line,
          message: 'Floating dropdown/popover lacks an Escape key auto-close handler.',
        });
      }
    }
  }

  return findings;
}

/**
 * Audit #5 (Generalized): Export & Download Hygiene Guard
 * Detects tainted canvas exports (`allowTaint: true` with `toDataURL`/`toBlob`),
 * synchronous `URL.revokeObjectURL` immediately after `.click()`, and raw canvas
 * `data:` URI downloads assigned directly to anchor `href`.
 */
export function scanExportDownloadHygiene(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const lines = source.split('\n');

    if (/\ballowTaint\s*:\s*true\b/.test(source) && /\b(?:toDataURL|toBlob)\s*\(/.test(source)) {
      const line = lines.findIndex((l) => /\ballowTaint\s*:\s*true\b/.test(l)) + 1;
      findings.push({
        ruleId: 'ui-export-download-hygiene',
        file: rel,
        line,
        message: 'Canvas export sets allowTaint: true alongside toDataURL/toBlob (taints canvas and breaks download).',
      });
    }

    for (let i = 0; i < lines.length; i++) {
      if (/\.click\(\s*\)/.test(lines[i])) {
        const nearby = lines.slice(i, i + 4).join('\n');
        if (/URL\.revokeObjectURL\s*\(/.test(nearby) && !/setTimeout\s*\(/.test(nearby)) {
          findings.push({
            ruleId: 'ui-export-download-hygiene',
            file: rel,
            line: i + 1,
            message: 'URL.revokeObjectURL called synchronously after .click() without setTimeout delay (risks aborted .crdownload files).',
          });
        }
      }

      if (/URL\.revokeObjectURL\s*\(/.test(lines[i])) {
        const timeoutWindow = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 3)).join(' ');
        const delayMatch = timeoutWindow.match(/setTimeout\s*\([\s\S]*?,\s*([0-9_]+)\s*\)/);
        if (delayMatch) {
          const delayMs = Number(delayMatch[1].replace(/_/g, ''));
          if (Number.isFinite(delayMs) && delayMs < 30_000) {
            findings.push({
              ruleId: 'ui-export-download-hygiene',
              file: rel,
              line: i + 1,
              message: `URL.revokeObjectURL scheduled after only ${delayMs}ms (< 30000ms), risking aborted .crdownload downloads.`,
            });
          }
        }
      }

      if (/\.href\s*=\s*[^;\n]*\.toDataURL\s*\(/.test(lines[i])) {
        findings.push({
          ruleId: 'ui-export-download-hygiene',
          file: rel,
          line: i + 1,
          message: 'Raw canvas .toDataURL() assigned directly to download href instead of Blob URL.',
        });
      } else if (
        /\.href\s*=\s*(imgData|dataUrl|imageDataUrl)\b/.test(lines[i]) &&
        /\.download\s*=/.test(lines.slice(Math.max(0, i - 3), i + 4).join('\n'))
      ) {
        findings.push({
          ruleId: 'ui-export-download-hygiene',
          file: rel,
          line: i + 1,
          message: 'Raw data-URL variable assigned directly to download href instead of Blob URL.',
        });
      }
    }
  }

  return findings;
}

/**
 * Audit #6 (Generalized): Modal/Dialog Form Auto-Close on Submit (with Batch-Entry Opt-Out)
 * Detects modal forms (`<ModalPortal>...</ModalPortal>` or `role="dialog"`) whose `onSubmit`
 * handler never closes the modal after completion, while allowing explicit rapid/batch entry
 * forms annotated with `data-keep-open-on-submit`, `data-rapid-entry`, or `keepOpenOnSubmit`.
 */
const extractFunctionBody = (source: string, fnName: string): string => {
  const fnRe = new RegExp(`(?:const|function)\\s+${fnName}\\b[\\s\\S]{0,220}?\\{`);
  const match = fnRe.exec(source);
  if (!match) return '';
  let idx = match.index + match[0].length - 1;
  let depth = 0;
  for (; idx < source.length; idx++) {
    if (source[idx] === '{') depth++;
    else if (source[idx] === '}') {
      depth--;
      if (depth === 0) return source.slice(match.index, idx + 1);
    }
  }
  return source.slice(match.index, match.index + 2500);
};

export function scanModalFormCloseOnSubmit(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];
  const closeCallRe =
    /\b(?:onClose\s*\(|handleClose\w*\s*\(|close\w*Modal\s*\(|setShow\w*\(\s*false\s*\)|setIs\w*Open\(\s*false\s*\)|set\w*Modal\w*\(\s*(?:false|null)\s*\)|set\w*Drawer\w*\(\s*(?:false|null)\s*\)|set\w*Panel\w*\(\s*(?:false|null)\s*\)|set\w*Editing\w*\(\s*null\s*\)|set\w*Selected\w*\(\s*null\s*\)|set\w*Target\w*\(\s*null\s*\)|set\w*Dialog\w*\(\s*(?:false|null)\s*\)|set\w*FormOpen\(\s*false\s*\)|set\w*Mode\(\s*null\s*\)|set\w*Draft\(\s*null\s*\)|setDocumentNoteEntry\(\s*null\s*\)|setQuick\w*Open\(\s*false\s*\))/;
  const optOutRe = /data-keep-open-on-submit|data-rapid-entry|keepOpenOnSubmit|keep-open-on-submit/;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    if (!source.includes('ModalPortal')) continue;

    const modalRe = /<ModalPortal\b[\s\S]*?<\/ModalPortal>/g;
    let m: RegExpExecArray | null;
    while ((m = modalRe.exec(source)) !== null) {
      const block = m[0];
      if (!/<form\b/.test(block)) continue;
      const modalLine = source.slice(0, m.index).split('\n').length;
      const modalOptOut = optOutRe.test(block);
      const submitMatches = [...block.matchAll(/<form\b([^>]*)onSubmit=\{(?:\([^)]*\)\s*=>\s*)?([a-zA-Z0-9_]+)/g)];

      for (const sm of submitMatches) {
        const formAttrs = sm[1];
        const fnName = sm[2];
        if (modalOptOut || optOutRe.test(formAttrs)) continue;
        const body = extractFunctionBody(source, fnName);
        if (!body) continue;
        if (!closeCallRe.test(body)) {
          findings.push({
            ruleId: 'ui-modal-form-close-on-submit',
            file: rel,
            line: modalLine,
            message: `Modal <form onSubmit={${fnName}}> does not close on submit (close it on success, or add data-keep-open-on-submit="true" for rapid/batch entry).`,
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Audit #7 (Generalized): Oversized / Bulky Action Button Guard
 * Detects <button> elements with overly tall padding (py-3.5+), bulky py-3 combinations,
 * wide px-6+ py-2.5, glossy px-5 py-2.5 shadow/gradient/rounded-2xl, or stretched py-2.5+ flex-1
 * primary CTAs. Honors explicit `data-hero-cta` opt-out for intentional landing hero buttons.
 */
const extractJsxOpeningAttrs = (source: string, tagStart: number): string => {
  let i = tagStart;
  let braceDepth = 0;
  let quote: string | null = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (ch === '>' && braceDepth === 0) {
      return source.slice(tagStart, i);
    }
  }
  return source.slice(tagStart, Math.min(source.length, tagStart + 600));
};

export function scanOversizedActionButtons(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const btnRe = /<button\b/g;
    let match: RegExpExecArray | null;

    while ((match = btnRe.exec(source)) !== null) {
      const attrs = extractJsxOpeningAttrs(source, match.index + match[0].length);
      if (/data-hero-cta/.test(attrs)) continue;
      const classMatch = attrs.match(/\bclassName=\{\s*`([\s\S]*?)`\s*\}|\bclassName="([^"]*)"|\bclassName=\{\s*'([^']*)'\s*\}/);
      const rawClasses = classMatch ? (classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? '') : '';
      const classes = rawClasses.replace(/\$\{[^}]*\}/g, ' ');
      if (!classes) continue;

      const isListRow =
        /\bw-full\b/.test(classes) &&
        /\btext-(?:right|left|start)\b/.test(classes) &&
        /\b(?:border-b|justify-between)\b/.test(classes);
      if (isListRow) continue;

      let reason = '';
      if (/\bpy-(?:3\.5|4|5)\b/.test(classes)) {
        reason = 'uses excessive vertical padding (py-3.5/4/5)';
      } else if (
        /\bpy-3\b/.test(classes) &&
        /\b(?:px-(?:5|6|7|8|10)|rounded-2xl|text-(?:base|lg|xl)|bg-gradient-to-|bg-linear-to-|w-full|flex-1)\b/.test(classes)
      ) {
        reason = 'combines tall py-3 with bulky width/radius/gradient/text utilities';
      } else if (/\bpy-2\.5\b/.test(classes) && /\btext-(?:sm|base|lg|xl)\b/.test(classes)) {
        reason = 'combines py-2.5 with oversized text-sm+ font sizing';
      } else if (/\bpx-(?:6|7|8|9|10)\b/.test(classes) && /\bpy-(?:2|2\.5|3)\b/.test(classes)) {
        reason = 'uses oversized px-6+ horizontal padding with py-2+';
      } else if (/\bpx-5\b/.test(classes) && /\bpy-(?:2|2\.5|3)\b/.test(classes) && /\btext-(?:sm|base|lg|xl)\b/.test(classes)) {
        reason = 'combines px-5 with text-sm+ font sizing';
      } else if (
        /\bpx-5\b/.test(classes) &&
        /\bpy-2\.5\b/.test(classes) &&
        /\b(?:shadow-(?:md|lg|xl)|bg-gradient-to-|bg-linear-to-|rounded-2xl)\b/.test(classes)
      ) {
        reason = 'uses glossy/bulky px-5 py-2.5 with heavy shadow/gradient/rounded-2xl';
      } else if (
        /\bfont-(?:black|extrabold)\b/.test(classes) &&
        /\b(?:px-(?:4|5|6)|py-(?:2\.5|3))\b/.test(classes) &&
        /\b(?:bg-blue|bg-indigo|bg-emerald|bg-rose|bg-slate-900|bg-amber-500|bg-purple|bg-teal)\b/.test(classes)
      ) {
        reason = 'uses heavy font-black/extrabold on a primary CTA button';
      } else if (
        /\bflex-1\b/.test(classes) &&
        /\bpy-(?:2\.5|3|3\.5)\b/.test(classes) &&
        /\b(?:bg-blue|bg-indigo|bg-emerald|bg-gradient|bg-linear|bg-slate-900|bg-rose-600)\b/.test(classes)
      ) {
        reason = 'stretches a tall py-2.5+ primary CTA with flex-1';
      }

      if (reason) {
        const line = source.slice(0, match.index).split('\n').length;
        findings.push({
          ruleId: 'ui-oversized-action-button',
          file: rel,
          line,
          message: `Action <button> ${reason}; compact to px-3.5 py-2 text-xs rounded-lg (or mark intentional hero CTAs with data-hero-cta="true").`,
        });
      }
    }
  }

  return findings;
}

/**
 * Audit #8 (Generalized): Table Status / Type Highlight Pill Guard
 * Detects cluttered colored pill/badge boxes (`bg-*-50/100/200` + `px-* py-*` + `rounded-*`)
 * rendered inside table `<td>` cells, preferring crisp unhighlighted semantic typography.
 * Honors explicit `data-allow-pill="true"` opt-out for intentional exceptions.
 */
export function scanTableStatusHighlightPills(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/g;
    let tdMatch: RegExpExecArray | null;

    while ((tdMatch = tdRe.exec(source)) !== null) {
      const body = tdMatch[1];
      const spanRe = /<span\b/g;
      let spanMatch: RegExpExecArray | null;

      while ((spanMatch = spanRe.exec(body)) !== null) {
        const sattrs = extractJsxOpeningAttrs(body, spanMatch.index + spanMatch[0].length);
        if (/data-allow-pill/.test(sattrs)) continue;
        const scm = sattrs.match(/\bclassName=\{\s*`([\s\S]*?)`\s*\}|\bclassName="([^"]*)"|\bclassName=\{\s*'([^']*)'\s*\}/);
        const scls = scm ? (scm[1] ?? scm[2] ?? scm[3] ?? '') : '';
        const hasBg = /\bbg-(?:emerald|amber|blue|indigo|purple|rose|red|slate|gray|zinc|teal|cyan|orange|sky|violet|green|yellow)-(?:50|100|200)\b|\bbadgeBg\b/.test(scls);
        const hasPad = /\bpx-(?:1\.5|2|2\.5|3)\b/.test(scls) && /\bpy-(?:0\.5|1|1\.5)\b/.test(scls);
        const hasShape = /\brounded-(?:full|md|lg|xl)\b/.test(scls);
        if (hasBg && hasPad && hasShape) {
          const line = source.slice(0, tdMatch.index + spanMatch.index).split('\n').length;
          findings.push({
            ruleId: 'ui-table-status-highlight-pill',
            file: rel,
            line,
            message: 'Table <td> renders a highlighted pill/badge <span> instead of plain semantic text (or add data-allow-pill="true").',
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Audit #9 (Generalized): Modal Background Scroll Lock Guard
 * Ensures modals/dialogs lock BOTH document.documentElement and document.body overflow
 * so the underlying page scrollbar cannot stay visible behind overlays (with ref-counting
 * for nested modals and global CSS :has() coverage checks).
 */
export function scanModalBackgroundScrollLock(
  files: string[],
  rootDir: string,
  cssFiles: string[] = []
): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];
  const cssContents = cssFiles
    .filter((cssPath) => fs.existsSync(cssPath))
    .map((cssPath) => ({
      rel: path.relative(rootDir, cssPath).replace(/\\/g, '/'),
      text: fs.readFileSync(cssPath, 'utf8'),
    }));

  const hasCssPortalScrollLock = cssContents.some(
    ({ text }) =>
      /html:has\(\[data-modal-portal=['"]true['"]\]\)/.test(text)
      && /overflow\s*:\s*hidden/i.test(text)
  );
  const hasCssBackdropScrollLock = cssContents.some(
    ({ text }) =>
      /html:has\(\.fixed\.inset-0[\s\S]{0,220}overflow\s*:\s*hidden/i.test(text)
  );

  let usesModalPortal = false;
  let hasPortalDefinition = false;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');

    if (/data-modal-portal=['"]true['"]/.test(source) && /createPortal\s*\(/.test(source)) {
      hasPortalDefinition = true;
      usesModalPortal = true;
      const locksHtml = /document\.documentElement\.style\.overflow\s*=\s*'hidden'/.test(source);
      const locksBody = /document\.body\.style\.overflow\s*=\s*'hidden'/.test(source);
      if (!locksHtml || !locksBody) {
        findings.push({
          ruleId: 'ui-modal-background-scroll-lock',
          file: rel,
          line: 1,
          message:
            'ModalPortal must lock both document.documentElement.style.overflow and document.body.style.overflow to "hidden" with cleanup restoration so background scrollbars stay hidden.',
        });
      }
      if (!/activeScrollLocks|scrollLockCount|lockCount/i.test(source)) {
        findings.push({
          ruleId: 'ui-modal-background-scroll-lock',
          file: rel,
          line: 1,
          message:
            'ModalPortal should use a ref-counted scroll lock counter so closing a nested modal does not prematurely restore the background scrollbar.',
        });
      }
    }

    if (/<ModalPortal\b/.test(source)) {
      usesModalPortal = true;
    }

    // Manual body-only overflow locks leave the root <html> scrollbar visible in Chromium/Edge with overflow-x: clip
    const bodyLockMatch = source.match(/document\.body\.style\.overflow\s*=\s*(?:[^;\n]*'hidden')/);
    if (
      bodyLockMatch
      && !/document\.documentElement\.style\.overflow\s*=\s*(?:[^;\n]*'hidden')/.test(source)
    ) {
      const line = source.slice(0, bodyLockMatch.index ?? 0).split('\n').length;
      findings.push({
        ruleId: 'ui-modal-background-scroll-lock',
        file: rel,
        line,
        message:
          'Locks document.body.style.overflow without locking document.documentElement.style.overflow; lock both elements and restore both on cleanup.',
      });
    }

    // Flag unguarded raw fixed inset-0 dark modal backdrops when no global CSS :has() lock rule is present
    if (!hasCssBackdropScrollLock) {
      const hasFileGuard = /<ModalPortal\b|useModalScrollLock\b|document\.documentElement\.style\.overflow|data-no-scroll-lock/.test(source);
      if (!hasFileGuard) {
        const lines = source.split('\n');
        lines.forEach((lineText, idx) => {
          if (
            /fixed\s+inset-0/.test(lineText)
            && /bg-(?:slate-900|slate-950|black)\//.test(lineText)
            && !/ModalPortal/.test(lineText)
          ) {
            findings.push({
              ruleId: 'ui-modal-background-scroll-lock',
              file: rel,
              line: idx + 1,
              message:
                'Renders a raw fixed inset-0 modal backdrop without ModalPortal, useModalScrollLock, or a global CSS :has(.fixed.inset-0...) overflow:hidden guard (add data-no-scroll-lock to opt out).',
            });
          }
        });
      }
    }
  }

  if ((usesModalPortal || hasPortalDefinition) && cssContents.length > 0 && !hasCssPortalScrollLock) {
    findings.push({
      ruleId: 'ui-modal-background-scroll-lock',
      file: cssContents[0].rel,
      line: 1,
      message:
        'Stylesheet is missing a global screen-only modal scroll-lock rule (e.g. html:has([data-modal-portal="true"]) { overflow: hidden !important; }).',
    });
  }

  return findings;
}

/**
 * Audit #10 (Generalized): Fullscreen Modal Isolation & Backdrop Guard
 * Ensures <ModalPortal> overrides always declare a backdrop/surface bg-* class,
 * never leak static outer padding (like sm:p-6) over conditional p-0 fullscreen modes,
 * and never wrap maximized/fullscreen states inside non-zero static portal padding.
 */
export function scanFullscreenModalIsolation(files: string[], rootDir: string): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    const portalRe = /<ModalPortal\b/g;
    let match: RegExpExecArray | null;

    while ((match = portalRe.exec(source)) !== null) {
      const attrs = extractJsxOpeningAttrs(source, match.index + match[0].length);
      const classMatch = attrs.match(
        /\bclassName=\{\s*`([\s\S]*?)`\s*\}|\bclassName="([^"]*)"|\bclassName=\{\s*'([^']*)'\s*\}/
      );
      if (!classMatch) continue;
      const rawClass = classMatch[1] ?? classMatch[2] ?? classMatch[3] ?? '';
      const line = source.slice(0, match.index).split('\n').length;

      if (!/\bbg-(?:slate-9|black|white|zinc-9|gray-9|neutral-9|\[var\(--)/.test(rawClass)) {
        findings.push({
          ruleId: 'ui-fullscreen-modal-isolation',
          file: rel,
          line,
          message:
            '<ModalPortal> overrides className without a backdrop/surface bg-* class; underlying page headers can bleed through.',
        });
      }

      const staticPart = rawClass.replace(/\$\{[\s\S]*?\}/g, ' ');
      const hasStaticPad = /(?:^|\s)(?:(?:sm|md|lg|xl):)?p-(?:[1-9]|0\.5|1\.5|2\.5)\b/.test(staticPart);
      const hasConditionalP0 = /\$\{[\s\S]*?\bp-0\b[\s\S]*?\}/.test(rawClass);
      if (hasStaticPad && hasConditionalP0) {
        findings.push({
          ruleId: 'ui-fullscreen-modal-isolation',
          file: rel,
          line,
          message:
            '<ModalPortal> has static padding (e.g. p-4/sm:p-6) outside the ternary that overrides p-0 in fullscreen mode.',
        });
      }

      if (
        hasStaticPad
        && !hasConditionalP0
        && /\b(?:isPreviewMaximized|isMaximized|isFullscreen|isModalMaximized|isInvoiceModalMaximized)\b/.test(source)
      ) {
        findings.push({
          ruleId: 'ui-fullscreen-modal-isolation',
          file: rel,
          line,
          message:
            '<ModalPortal> keeps static non-zero padding while the component toggles a fullscreen/maximized state; move padding into a ternary with p-0 when maximized.',
        });
      }
    }
  }

  return findings;
}

const isSurfaceOverrideAllowed = (source: string, index: number): boolean => {
  const tagStart = source.lastIndexOf('<', index);
  if (tagStart < 0 || tagStart < source.lastIndexOf('>', index)) return false;
  const tagEnd = source.indexOf('>', index);
  const openingTag = source.slice(tagStart, tagEnd < 0 ? source.length : tagEnd + 1);
  return /\bdata-allow-surface-override=["']true["']/.test(openingTag);
};

/**
 * Audit #11: Prefer quiet, theme-token-driven surfaces over bulky utilities
 * and decorative card treatments. Explicitly marked print/logo surfaces are exempt.
 */
export function scanMinimalSurfaceTokenAlignment(
  files: string[],
  rootDir: string,
  cssFiles: string[] = [],
  severity: NewUiAuditRuleSeverity = 'warning'
): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];
  const utilityPattern = /\b(?:shadow-(?:2xl|xl)|rounded-3xl|animate-(?:bounce|ping)|bg-white|bg-slate-\d{2,3}|border-slate-\d{2,3})\b/g;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = utilityPattern.exec(source)) !== null) {
      if (isSurfaceOverrideAllowed(source, match.index)) continue;
      findings.push({
        ruleId: 'ui-minimal-surface-token-alignment',
        file: rel,
        line: source.slice(0, match.index).split('\n').length,
        message: `Avoid "${match[0]}" on application surfaces; prefer theme tokens and restrained card styling, or mark an intentional print/logo override.`,
        severity,
      });
    }
  }

  const cardRulePattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const cssPath of cssFiles) {
    if (!fs.existsSync(cssPath)) continue;
    const rel = path.relative(rootDir, cssPath).replace(/\\/g, '/');
    const css = fs.readFileSync(cssPath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = cardRulePattern.exec(css)) !== null) {
      const selector = match[1].trim();
      const declarations = match[2];
      if (!/(?:card|kpi|summary)/i.test(selector)) continue;
      if (/data-allow-surface-override=["']true["']/.test(selector)) continue;
      const violation = declarations.match(
        /(?:linear-gradient\s*\(|box-shadow\s*:[^;}]*\binset\b|box-shadow\s*:[^;}]*\b(?:1[2-9]|[2-9]\d)px\b|border-top\s*:\s*4px\s+solid)/i
      );
      if (!violation) continue;
      findings.push({
        ruleId: 'ui-minimal-surface-token-alignment',
        file: rel,
        line: css.slice(0, match.index).split('\n').length,
        message: `Card-like CSS selector "${selector}" uses decorative treatment "${violation[0].trim()}"; use a flat theme-token surface.`,
        severity,
      });
    }
  }

  return findings;
}

/**
 * Audit #12: Prefer shared confirmation dialogs and portal primitives.
 * Print/toast exceptions can be marked next to a raw portal with an explicit opt-out.
 */
export function scanNativeDialogsAndRawPortals(
  files: string[],
  rootDir: string,
  severity: NewUiAuditRuleSeverity = 'warning'
): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];
  const nativeDialogPattern = /\b(?:window\s*\.\s*)?(?:confirm|alert|prompt)\s*\(/g;
  const rawPortalPattern = /\b(?:ReactDOM\s*\.\s*)?createPortal\s*\(/g;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;

    while ((match = nativeDialogPattern.exec(source)) !== null) {
      findings.push({
        ruleId: 'ui-native-dialog-and-raw-portal',
        file: rel,
        line: source.slice(0, match.index).split('\n').length,
        message: `Native browser dialog "${match[0].replace(/\s*\($/, '()')}" should use the shared accessible dialog pattern.`,
        severity,
      });
    }

    if (/(^|\/)common\//i.test(rel)) continue;
    while ((match = rawPortalPattern.exec(source)) !== null) {
      const nearbySource = source.slice(Math.max(0, match.index - 160), match.index + 900);
      if (
        /data-allow-raw-portal=["']true["']/.test(nearbySource) ||
        /ui-audit-allow-raw-portal/.test(nearbySource)
      ) {
        continue;
      }
      findings.push({
        ruleId: 'ui-native-dialog-and-raw-portal',
        file: rel,
        line: source.slice(0, match.index).split('\n').length,
        message: 'Direct createPortal usage outside common/ should use a shared portal or declare an explicit print/toast opt-out.',
        severity,
      });
    }
  }

  return findings;
}

/**
 * Audit #13: Destructive UI handlers should be reached through an explicit
 * confirmation dialog/state rather than a direct click binding.
 */
export function scanUnconfirmedDestructiveDeletes(
  files: string[],
  rootDir: string,
  severity: NewUiAuditRuleSeverity = 'warning'
): UiAuditFinding[] {
  const findings: UiAuditFinding[] = [];
  const declarationPattern = /\b(?:const|let|function)\s+((?:handle)?delete[A-Za-z0-9_$]*)\b/gi;
  const clickPattern = /\bonClick\s*=\s*\{([\s\S]*?)\}/g;
  const hasConfirmationPattern =
    /<ConfirmDialog\b|(?:pending|confirm|confirmation|show|is)\w*delete\w*|(?:window\s*\.\s*)?confirm\s*\(/i;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const source = fs.readFileSync(filePath, 'utf8');
    if (hasConfirmationPattern.test(source)) continue;

    const declarations = new Map<string, number>();
    let match: RegExpExecArray | null;
    while ((match = declarationPattern.exec(source)) !== null) {
      declarations.set(match[1], match.index);
    }
    if (declarations.size === 0) continue;

    const clickHandlers = new Set<string>();
    while ((match = clickPattern.exec(source)) !== null) {
      for (const name of declarations.keys()) {
        if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(match[1])) {
          clickHandlers.add(name);
        }
      }
    }

    for (const name of clickHandlers) {
      const index = declarations.get(name);
      if (index === undefined) continue;
      findings.push({
        ruleId: 'ui-unconfirmed-destructive-delete',
        file: rel,
        line: source.slice(0, index).split('\n').length,
        message: `Destructive handler "${name}" is bound to a click without a ConfirmDialog or recognizable confirmation state.`,
        severity,
      });
    }
  }

  return findings;
}

export function runUiAudits(options: UiAuditOptions): UiAuditReport {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const absTargetDir = path.resolve(rootDir, options.targetDir);
  const files = listTsxFiles(absTargetDir);
  const codeFiles = listCodeFiles(absTargetDir);
  const cssFiles = (options.cssFiles || []).map((f) => path.resolve(rootDir, f));

  const priceFindings = scanFormPriceLabels(files, rootDir);
  const contrastFindings = scanIsolatedPaperContrast(files, rootDir, cssFiles);
  const tableWidthFindings = scanTableDescriptionWidths(files, rootDir);
  const dropdownFindings = scanFloatingDropdownAutoClose(files, rootDir);
  const exportFindings = scanExportDownloadHygiene(codeFiles, rootDir);
  const modalSubmitFindings = scanModalFormCloseOnSubmit(files, rootDir);
  const oversizedButtonFindings = scanOversizedActionButtons(files, rootDir);
  const tablePillFindings = scanTableStatusHighlightPills(files, rootDir);
  const modalScrollLockFindings = scanModalBackgroundScrollLock(files, rootDir, cssFiles);
  const fullscreenIsolationFindings = scanFullscreenModalIsolation(files, rootDir);
  const newRuleSeverity = options.newRuleSeverity || 'warning';
  const minimalSurfaceFindings = scanMinimalSurfaceTokenAlignment(files, rootDir, cssFiles, newRuleSeverity);
  const nativeDialogAndPortalFindings = scanNativeDialogsAndRawPortals(files, rootDir, newRuleSeverity);
  const unconfirmedDeleteFindings = scanUnconfirmedDestructiveDeletes(files, rootDir, newRuleSeverity);
  const learnedRuleList = options.learnedRules
    ? options.learnedRules
    : options.learnedRulesPath
      ? loadLearnedRulesStoreFromFile(path.resolve(rootDir, options.learnedRulesPath)).rules
      : [];
  const activeLearnedRules = learnedRuleList.filter(
    (rule) => rule.status === 'approved' && rule.humanApproved && rule.detector.kind === 'regex'
  );
  const learnedProbes: ExternalFaultProbeInput[] = [];
  const learnedFindings: UiAuditFinding[] = [];
  for (const rule of activeLearnedRules) {
    const res = runRegexRuleAgainstDirectory(rule, rootDir, options.targetDir);
    const ruleFindings: UiAuditFinding[] = res.matches.map((m) => ({
      ruleId: rule.ruleId,
      file: m.file,
      line: m.line,
      message: `${rule.title}: ${rule.guidance}`,
    }));
    learnedFindings.push(...ruleFindings);
    learnedProbes.push({
      probeId: rule.ruleId.toLowerCase(),
      title: rule.title,
      status: ruleFindings.length > 0 ? (rule.severity === 'P0' ? 'critical' : 'warning') : 'pass',
      module: 'learned-rules',
      layer: 'learned-rules',
      summary:
        ruleFindings.length > 0
          ? `${ruleFindings.length} hit(s) found: ${ruleFindings.slice(0, 5).map((f) => `${f.file}:${f.line}`).join(' | ')}`
          : `Scanned ${res.filesScanned} file(s); no hits for approved learned rule ${rule.ruleId}.`,
      filePaths: [...new Set(ruleFindings.map((f) => f.file))],
      lineRefs: ruleFindings.map((f) => `${f.file}:${f.line}`),
      rulesRef: [rule.ruleId],
    });
  }

  const allFindings = [
    ...priceFindings,
    ...contrastFindings,
    ...tableWidthFindings,
    ...dropdownFindings,
    ...exportFindings,
    ...modalSubmitFindings,
    ...oversizedButtonFindings,
    ...tablePillFindings,
    ...modalScrollLockFindings,
    ...fullscreenIsolationFindings,
    ...minimalSurfaceFindings,
    ...nativeDialogAndPortalFindings,
    ...unconfirmedDeleteFindings,
    ...learnedFindings,
  ];

  const toProbe = (
    probeId: string,
    title: string,
    list: UiAuditFinding[],
    passSummary: string
  ): ExternalFaultProbeInput => {
    const status =
      list.length === 0
        ? 'pass'
        : list.some((finding) => !finding.severity || finding.severity === 'critical')
          ? 'critical'
          : 'warning';
    return {
      probeId,
      title,
      status,
      severityOverride: status === 'critical' ? 'P0' : status === 'warning' ? 'P1' : undefined,
      module: 'ui-integrity',
      layer: 'ui-integrity',
      summary:
        list.length > 0
          ? `${list.length} issue(s) found: ${list.slice(0, 5).map((f) => `${f.file}:${f.line} ${f.message}`).join(' | ')}`
          : passSummary,
      filePaths: [...new Set(list.map((f) => f.file))],
      lineRefs: list.map((f) => `${f.file}:${f.line}`),
      rulesRef: ['AGENTS.md', 'BUG_NOTEBOOK.md'],
    };
  };

  return {
    generatedAt: new Date().toISOString(),
    scannedFiles: files.length,
    layers: [
      {
        id: 'ui-integrity',
        title: 'UI Integrity & Dark-Mode Contrast Audits',
        probes: [
          toProbe(
            'ui-form-price-label-integrity',
            'Form buy/cost vs. sale price visible label integrity',
            priceFindings,
            `Scanned ${files.length} component file(s); no buy/sale label mismatches found.`
          ),
          toProbe(
            'ui-isolated-paper-dark-contrast',
            'Isolated white-paper & printable table dark-mode contrast guard',
            contrastFindings,
            `Scanned ${files.length} component file(s) and ${cssFiles.length} CSS file(s); no white-on-white risks found.`
          ),
          toProbe(
            'ui-table-description-horizontal-width',
            'Table description/memo horizontal min-width guard',
            tableWidthFindings,
            `Scanned ${files.length} component file(s); all description/memo columns declare horizontal min-width.`
          ),
          toProbe(
            'ui-floating-dropdown-auto-close',
            'Floating dropdown/popover auto-close guard',
            dropdownFindings,
            `Scanned ${files.length} component file(s); all floating dropdowns auto-close on outside click and Escape.`
          ),
          toProbe(
            'ui-export-download-hygiene',
            'Export & download hygiene guard (PDF/PNG/CSV/Blob)',
            exportFindings,
            `Scanned ${codeFiles.length} source file(s); no tainted canvas, raw data-URI, or premature Blob revoke issues found.`
          ),
          toProbe(
            'ui-modal-form-close-on-submit',
            'Modal form close-on-submit guard (with batch-entry opt-out)',
            modalSubmitFindings,
            `Scanned ${files.length} component file(s); all non-batch modal forms close on submit.`
          ),
          toProbe(
            'ui-oversized-action-button',
            'Oversized/bulky action button guard (with hero opt-out)',
            oversizedButtonFindings,
            `Scanned ${files.length} component file(s); all action buttons meet compact proportions.`
          ),
          toProbe(
            'ui-table-status-highlight-pill',
            'Table status/type highlight pill guard (prefer plain semantic text)',
            tablePillFindings,
            `Scanned ${files.length} component file(s); no cluttered pill/highlight boxes found in table cells.`
          ),
          toProbe(
            'ui-modal-background-scroll-lock',
            'Modal background scrollbar lock guard (html + body + ref-counting)',
            modalScrollLockFindings,
            `Scanned ${files.length} component file(s) and ${cssFiles.length} CSS file(s); all modals lock background scrolling safely.`
          ),
          toProbe(
            'ui-fullscreen-modal-isolation',
            'Fullscreen modal isolation & backdrop opacity guard',
            fullscreenIsolationFindings,
            `Scanned ${files.length} component file(s); all modal portals isolate fullscreen headers with opaque/dark backdrops and zero conflicting padding.`
          ),
          toProbe(
            'ui-minimal-surface-token-alignment',
            'Minimal theme-token surface alignment',
            minimalSurfaceFindings,
            `Scanned ${files.length} component file(s) and ${cssFiles.length} CSS file(s); no noisy surface utilities or decorative card treatments found.`
          ),
          toProbe(
            'ui-native-dialog-and-raw-portal',
            'Native browser dialogs and raw portal usage',
            nativeDialogAndPortalFindings,
            `Scanned ${files.length} component file(s); no native dialogs or unshared portals found.`
          ),
          toProbe(
            'ui-unconfirmed-destructive-delete',
            'Confirmation required for destructive UI actions',
            unconfirmedDeleteFindings,
            `Scanned ${files.length} component file(s); destructive click handlers are guarded by confirmation patterns.`
          ),
        ],
      },
      ...(learnedProbes.length > 0
        ? [
            {
              id: 'learned-rules',
              title: 'Approved Human-Learned Rules',
              probes: learnedProbes,
            },
          ]
        : []),
    ],
    findings: allFindings,
  };
}
