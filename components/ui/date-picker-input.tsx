'use client';

import {useEffect,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover,PopoverTrigger} from '@/components/ui/popover';
import './date-picker-input.css';

export type DatePickerMode = 'date' | 'year-month';

export type DatePickerInputProps = {
  value: string;
  onChange: (next: string) => void;
  onCommit?: (next: string) => void;
  onBlur?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  mode?: DatePickerMode;
  allowDash?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  maxLength?: number;
  minDate?: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  container?: HTMLElement;
};

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function todayParts(): {year: number; month: number; day: number} {
  const now = new Date();
  return {year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate()};
}

function parseIsoDate(raw: string): {year: number; month: number; day: number} | null {
  const m = raw.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(year, month - 1, day);
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return null;
  return {year, month, day};
}

export function normalizedPickerDate(raw: string) {
  const date = parseIsoDate(raw);
  return date ? formatIsoDate(date.year, date.month, date.day) : null;
}

function parseYearMonth(raw: string): {year: number; month: number} | null {
  const trimmed = raw.trim();
  const short = trimmed.match(/^(\d{2})-(\d{1,2})$/);
  if (short) {
    const year = 2000 + Number(short[1]);
    const month = Number(short[2]);
    if (month >= 1 && month <= 12) return {year, month};
  }
  const full = trimmed.match(/^(\d{4})[-/](\d{1,2})$/);
  if (full) {
    const year = Number(full[1]);
    const month = Number(full[2]);
    if (month >= 1 && month <= 12) return {year, month};
  }
  return null;
}

function formatShortYearMonth(year: number, month: number): string {
  return `${String(year).slice(-2)}-${month}`;
}

function buildMonthGrid(year: number, month: number): Array<{year: number; month: number; day: number; outside: boolean}> {
  const firstDow = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const prevMonthDays = new Date(year, month - 1, 0).getDate();
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;

  const cells: Array<{year: number; month: number; day: number; outside: boolean}> = [];
  for (let i = firstDow - 1; i >= 0; i--) {
    cells.push({year: prevYear, month: prevMonth, day: prevMonthDays - i, outside: true});
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({year, month, day: d, outside: false});
  }
  while (cells.length < 42) {
    const d = cells.length - (firstDow + daysInMonth) + 1;
    cells.push({year: nextYear, month: nextMonth, day: d, outside: true});
  }
  return cells;
}

export function DatePickerInput({
  value,
  onChange,
  onCommit,
  onBlur,
  onKeyDown,
  mode = 'date',
  allowDash = false,
  placeholder,
  ariaLabel,
  autoFocus = false,
  selectOnFocus = false,
  maxLength = 32,
  minDate,
  disabled = false,
  compact = false,
  className,
  container,
}: DatePickerInputProps) {
  const today = useMemo(() => todayParts(), []);
  const todayIso = formatIsoDate(today.year, today.month, today.day);
  const minimum = useMemo(() => mode === 'date' && minDate ? normalizedPickerDate(minDate) : null, [mode, minDate]);
  const parsedDate = useMemo(() => (mode === 'date' ? parseIsoDate(value) : null), [mode, value]);
  const parsedYm = useMemo(() => (mode === 'year-month' ? parseYearMonth(value) : null), [mode, value]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => parsedDate?.year ?? parsedYm?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(() => parsedDate?.month ?? parsedYm?.month ?? today.month);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (minimum && (normalizedPickerDate(value) ?? todayIso) < minimum) {
      setViewYear(Number(minimum.slice(0, 4)));
      setViewMonth(Number(minimum.slice(5, 7)));
    } else if (mode === 'date' && parsedDate) {
      setViewYear(parsedDate.year);
      setViewMonth(parsedDate.month);
    } else if (mode === 'year-month' && parsedYm) {
      setViewYear(parsedYm.year);
      setViewMonth(parsedYm.month);
    }
  }, [open, mode, parsedDate, parsedYm, minimum, todayIso, value]);

  const grid = useMemo(() => (mode === 'date' ? buildMonthGrid(viewYear, viewMonth) : []), [mode, viewYear, viewMonth]);

  function stepMonth(delta: number) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  }

  function pick(next: string) {
    onChange(next);
    setOpen(false);
    if (onCommit) onCommit(next);
  }

  return (
    <div className={['doon-datepicker', compact && 'is-compact', className].filter(Boolean).join(' ')}>
      <Popover open={open && !disabled} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className={'doon-datepicker-btn' + (open ? ' is-open' : '')}
            aria-label={mode === 'year-month' ? '选择交期月份' : '打开日历选择日期'}
            title={mode === 'year-month' ? '选择月份' : '选择日期'}
            onMouseDown={e => e.preventDefault()}
            onClick={e => e.stopPropagation()}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="3" width="12" height="11" rx="2" />
              <path d="M5 1.8v2.4M11 1.8v2.4M2 6.5h12" />
            </svg>
          </button>
        </PopoverTrigger>
        <PopoverPrimitive.Portal container={container}>
          <PopoverPrimitive.Content
            data-excel-ui=""
            className="doon-datepicker-popover"
            align="start"
            sideOffset={6}
            collisionPadding={12}
            onMouseDown={e => e.preventDefault()}
            onClick={e => e.stopPropagation()}
          >
            {mode === 'date' ? (
              <>
                <div className="doon-dp-head">
                  <button type="button" className="doon-dp-nav" aria-label="上一年" title="上一年" onClick={() => setViewYear(y => y - 1)}>«</button>
                  <button type="button" className="doon-dp-nav" aria-label="上个月" title="上个月" onClick={() => stepMonth(-1)}>‹</button>
                  <strong className="doon-dp-title">{viewYear}年 {viewMonth}月</strong>
                  <button type="button" className="doon-dp-nav" aria-label="下个月" title="下个月" onClick={() => stepMonth(1)}>›</button>
                  <button type="button" className="doon-dp-nav" aria-label="下一年" title="下一年" onClick={() => setViewYear(y => y + 1)}>»</button>
                </div>
                <div className="doon-dp-weekdays">
                  {WEEKDAYS.map(w => <span key={w}>{w}</span>)}
                </div>
                <div className="doon-dp-grid">
                  {grid.map(cell => {
                    const iso = formatIsoDate(cell.year, cell.month, cell.day);
                    const tooEarly = minimum !== null && iso < minimum;
                    const isSelected =
                      parsedDate?.year === cell.year &&
                      parsedDate?.month === cell.month &&
                      parsedDate?.day === cell.day;
                    const isToday =
                      today.year === cell.year &&
                      today.month === cell.month &&
                      today.day === cell.day;
                    return (
                      <button
                        key={`${cell.year}-${cell.month}-${cell.day}`}
                        type="button"
                        className={[
                          'doon-dp-day',
                          (cell.outside || tooEarly) && 'is-outside',
                          isToday && 'is-today',
                          isSelected && 'is-selected',
                        ].filter(Boolean).join(' ')}
                        disabled={tooEarly}
                        onClick={() => pick(iso)}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
                <div className="doon-dp-foot">
                  <button type="button" disabled={minimum !== null && todayIso < minimum} onClick={() => pick(todayIso)}>今天</button>
                  {allowDash && <button type="button" onClick={() => pick('-')}>不适用 (-)</button>}
                  <button type="button" className="doon-dp-clear" onClick={() => pick('')}>清空</button>
                </div>
              </>
            ) : (
              <>
                <div className="doon-dp-head">
                  <button type="button" className="doon-dp-nav" aria-label="上一年" onClick={() => setViewYear(y => y - 1)}>‹</button>
                  <strong className="doon-dp-title">{viewYear}年</strong>
                  <button type="button" className="doon-dp-nav" aria-label="下一年" onClick={() => setViewYear(y => y + 1)}>›</button>
                </div>
                <div className="doon-dp-months">
                  {MONTHS.map((label, idx) => {
                    const m = idx + 1;
                    const isSelected = parsedYm?.year === viewYear && parsedYm?.month === m;
                    const isCurrent = today.year === viewYear && today.month === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        className={[
                          'doon-dp-month',
                          isCurrent && 'is-today',
                          isSelected && 'is-selected',
                        ].filter(Boolean).join(' ')}
                        onClick={() => pick(formatShortYearMonth(viewYear, m))}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="doon-dp-foot">
                  <button type="button" onClick={() => pick(formatShortYearMonth(today.year, today.month))}>本月</button>
                  {allowDash && <button type="button" onClick={() => pick('-')}>不适用 (-)</button>}
                  <button type="button" className="doon-dp-clear" onClick={() => pick('')}>清空</button>
                </div>
              </>
            )}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </Popover>
      <input
        ref={inputRef}
        type="text"
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        maxLength={maxLength}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onFocus={e => {
          if (selectOnFocus) e.target.select();
        }}
        onChange={e => onChange(e.target.value)}
        onBlur={() => {
          if (!open) onBlur?.();
        }}
        onKeyDown={e => {
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            return;
          }
          onKeyDown?.(e);
        }}
      />
    </div>
  );
}
