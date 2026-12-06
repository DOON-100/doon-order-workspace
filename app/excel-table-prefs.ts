export type ExcelAlign = 'left' | 'center' | 'right';
export type ExcelTableStyle = 'grid' | 'minimal' | 'zebra';
export type ExcelDensity = 'normal' | 'compact';
export type ExcelMarkColor = 'yellow' | 'red' | 'blue' | 'green';
export type ExcelCondOp = 'contains' | 'equals' | 'notEquals' | 'gt' | 'lt' | 'empty';

export type ExcelCondRule = {
  id: string;
  column: number;
  op: ExcelCondOp;
  value: string;
  color: ExcelMarkColor;
};

export type ExcelTablePrefs = {
  style: ExcelTableStyle;
  density: ExcelDensity;
  wrap: boolean;
  aligns: Record<number, ExcelAlign>;
  widths: Record<number, number>;
  colOrder: number[];
  hidden: number[];
  frozenCount: number;
  condRules: ExcelCondRule[];
  rowMarks: Record<string, ExcelMarkColor>;
};

export const DEFAULT_EXCEL_PREFS: ExcelTablePrefs = {
  style: 'grid',
  density: 'normal',
  wrap: false,
  aligns: {},
  widths: {},
  colOrder: [],
  hidden: [],
  frozenCount: 0,
  condRules: [],
  rowMarks: {},
};

export const EXCEL_MARK_LABELS: Record<ExcelMarkColor, string> = {
  yellow: '浅黄 · 待关注',
  red: '浅红 · 紧急',
  blue: '浅蓝 · 沟通中',
  green: '浅绿 · 已核对',
};

export const EXCEL_COND_OPS: Array<[ExcelCondOp, string]> = [
  ['contains', '包含'],
  ['equals', '等于'],
  ['notEquals', '不等于'],
  ['gt', '大于'],
  ['lt', '小于'],
  ['empty', '为空'],
];

function hashSchema(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function makeExcelPrefsKey(pathname: string, schema: string): string {
  return `doon:excel-prefs:v1:${pathname}:${hashSchema(schema)}`;
}

export function loadExcelPrefs(storageKey: string): ExcelTablePrefs {
  if (typeof window === 'undefined' || !storageKey) return { ...DEFAULT_EXCEL_PREFS };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_EXCEL_PREFS };
    const parsed = JSON.parse(raw) as Partial<ExcelTablePrefs>;
    return {
      style: parsed.style === 'minimal' || parsed.style === 'zebra' ? parsed.style : 'grid',
      density: parsed.density === 'compact' ? 'compact' : 'normal',
      wrap: Boolean(parsed.wrap),
      aligns: parsed.aligns && typeof parsed.aligns === 'object' ? { ...parsed.aligns } : {},
      widths:
        parsed.widths && typeof parsed.widths === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.widths).filter(
                ([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 48 && v <= 1200,
              ),
            )
          : {},
      colOrder: Array.isArray(parsed.colOrder)
        ? Array.from(new Set(parsed.colOrder.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 200)))
        : [],
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter((n): n is number => typeof n === 'number' && n >= 0) : [],
      frozenCount: typeof parsed.frozenCount === 'number' && parsed.frozenCount >= 0 ? Math.min(24, Math.floor(parsed.frozenCount)) : 0,
      condRules: Array.isArray(parsed.condRules)
        ? parsed.condRules
            .filter(
              (r): r is ExcelCondRule =>
                Boolean(r) &&
                typeof r.id === 'string' &&
                typeof r.column === 'number' &&
                typeof r.op === 'string' &&
                typeof r.value === 'string' &&
                (r.color === 'yellow' || r.color === 'red' || r.color === 'blue' || r.color === 'green'),
            )
            .slice(0, 5)
        : [],
      rowMarks: parsed.rowMarks && typeof parsed.rowMarks === 'object' ? { ...parsed.rowMarks } : {},
    };
  } catch {
    return { ...DEFAULT_EXCEL_PREFS };
  }
}

export function saveExcelPrefs(storageKey: string, prefs: ExcelTablePrefs): void {
  if (typeof window === 'undefined' || !storageKey) return;
  try {
    if (isDefaultExcelPrefs(prefs)) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

export function isDefaultExcelPrefs(prefs: ExcelTablePrefs): boolean {
  return (
    prefs.style === 'grid' &&
    prefs.density === 'normal' &&
    !prefs.wrap &&
    prefs.frozenCount === 0 &&
    prefs.colOrder.length === 0 &&
    prefs.hidden.length === 0 &&
    prefs.condRules.length === 0 &&
    Object.keys(prefs.aligns).length === 0 &&
    Object.keys(prefs.widths).length === 0 &&
    Object.keys(prefs.rowMarks).length === 0
  );
}

/** Parse numeric text for personal summary / conditional formatting (tolerates ¥/$/,/%) */
export function parseLooseNumber(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/^[¥￥$€£+\s]+/, '')
    .replace(/,/g, '');
  if (!cleaned) return null;
  if (cleaned.endsWith('%')) {
    const num = Number(cleaned.slice(0, -1));
    return Number.isFinite(num) ? num / 100 : null;
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function matchExcelCondRule(cellValue: string, rule: ExcelCondRule): boolean {
  const text = (cellValue ?? '').trim();
  const target = rule.value.trim();
  if (rule.op === 'empty') return text === '';
  if (!target) return false;
  if (rule.op === 'contains') return text.toLocaleLowerCase().includes(target.toLocaleLowerCase());
  if (rule.op === 'equals') return text.toLocaleLowerCase() === target.toLocaleLowerCase();
  if (rule.op === 'notEquals') return text.toLocaleLowerCase() !== target.toLocaleLowerCase();
  if (rule.op === 'gt' || rule.op === 'lt') {
    const a = parseLooseNumber(text);
    const b = parseLooseNumber(target);
    if (a === null || b === null) return false;
    return rule.op === 'gt' ? a > b : a < b;
  }
  return false;
}

export function summarizeSelectedTexts(texts: string[]): {
  count: number;
  numericCount: number;
  sum: number;
  avg: number;
} {
  let numericCount = 0;
  let sum = 0;
  for (const raw of texts) {
    const num = parseLooseNumber(raw);
    if (num !== null) {
      numericCount++;
      sum += num;
    }
  }
  return {
    count: texts.length,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : 0,
  };
}

export function compareExcelValues(aRaw: string, bRaw: string, dir: 'asc' | 'desc'): number {
  const a = (aRaw ?? '').trim();
  const b = (bRaw ?? '').trim();
  // Always keep blank values at the bottom regardless of asc/desc (matches Excel).
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const na = parseLooseNumber(a);
  const nb = parseLooseNumber(b);
  let cmp = 0;
  if (na !== null && nb !== null) {
    cmp = na - nb;
  } else {
    cmp = a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
  }
  return dir === 'asc' ? cmp : -cmp;
}

export function makeRowMarkKey(values: string[], fallbackIndex: number): string {
  const nonEmpty = values.map(v => v.trim()).filter(Boolean).slice(0, 3);
  return nonEmpty.length ? nonEmpty.join('|').slice(0, 120) : `row:${fallbackIndex}`;
}

export function toTsvLine(cells: string[]): string {
  return cells.map(v => v.replace(/\r?\n/g, ' ').replace(/\t/g, ' ').trim()).join('\t');
}

export async function copyPlainText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
