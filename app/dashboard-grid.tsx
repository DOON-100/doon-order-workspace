'use client';

import {useEffect, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode} from 'react';
import {EyeOff, LayoutGrid, MoreHorizontal, RotateCcw} from 'lucide-react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover, PopoverTrigger} from '@/components/ui/popover';
import {Button} from '@/components/ui/button';

export type DashboardWidget<Id extends string> = {id: Id; span: number; height?: number; hidden?: boolean};

export function dashboardWidgets<Id extends string>(definitions: Record<Id, [label: string, columns: number, hidden?: boolean]>) {
  const labels = {} as Record<Id, string>;
  const defaults = (Object.keys(definitions) as Id[]).map(id => {
    const [label, span, hidden] = definitions[id];
    labels[id] = label;
    return hidden ? {id, span, hidden} : {id, span};
  });
  return {labels, defaults};
}

const sizes = {
  standard: {columns: 3, min: 150, max: 920, savedMin: 140, savedMax: 960},
  mes: {columns: 4, min: 180, max: 1100, savedMin: 160, savedMax: 1200},
  ar: {columns: 3, min: 140, max: 720, savedMin: 140, savedMax: 720},
};
type Size = keyof typeof sizes;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)));

function loadLayout<Id extends string>(key: string, defaults: DashboardWidget<Id>[], size: Size) {
  const limits = sizes[size];
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (!Array.isArray(saved)) return defaults;
    const missing = new Map(defaults.map(widget => [widget.id, widget]));
    const layout: DashboardWidget<Id>[] = [];
    for (const item of saved) {
      const original = missing.get(item?.id);
      if (!original) continue;
      missing.delete(original.id);
      const span = size === 'ar' ? Number(item.span) || 6 : typeof item.span === 'number' ? item.span : original.span;
      const height = Number.isFinite(item.height) && (size === 'ar' || (item.height >= limits.savedMin && item.height <= limits.savedMax))
        ? clamp(item.height, limits.savedMin, limits.savedMax) : undefined;
      layout.push({id: original.id, span: clamp(span, limits.columns, 12), height, hidden: !!item.hidden});
    }
    return layout.concat([...missing.values()]);
  } catch {
    return defaults;
  }
}

export function useDashboardLayout<Id extends string>(
  storageKey: string, DEFAULT_LAYOUT: DashboardWidget<Id>[], WIDGET_LABELS: Record<Id, string>, size: Size = 'standard',
  controlsOptions: {beforeReset?: ReactNode; hint?: string; hideLabel?: string} = {},
) {
  type Layout = DashboardWidget<Id>[];
  const [state, setState] = useState(() => ({key: storageKey, layout: loadLayout(storageKey, DEFAULT_LAYOUT, size), dirty: false}));
  const layout = state.key === storageKey ? state.layout : loadLayout(storageKey, DEFAULT_LAYOUT, size);
  const customized = layout.some((widget, i) => {
    const initial = DEFAULT_LAYOUT[i];
    return widget.id !== initial.id || widget.span !== initial.span || widget.height !== initial.height || !!widget.hidden !== !!initial.hidden;
  });
  const hiddenCount = layout.filter(w => w.hidden).length;

  function updateLayout(update: (current: Layout) => Layout) {
    setState(prev => ({key: storageKey, layout: update(prev.key === storageKey ? prev.layout : layout), dirty: true}));
  }

  useEffect(() => {
    if (state.key !== storageKey) {
      setState({key: storageKey, layout: loadLayout(storageKey, DEFAULT_LAYOUT, size), dirty: false});
      return;
    }
    if (!state.dirty) return;
    try {
      if (customized) window.localStorage.setItem(storageKey, JSON.stringify(state.layout));
      else window.localStorage.removeItem(storageKey);
    } catch {}
  }, [state, storageKey, customized, DEFAULT_LAYOUT, size]);

  const controls = <>
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline">
          <LayoutGrid size={13} />看板模块{hiddenCount > 0 ? ` (${layout.length - hiddenCount}/${layout.length})` : ''}
        </Button>
      </PopoverTrigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content className="excel-view-popover" align="start" sideOffset={6} collisionPadding={12}>
          <div className="excel-view-popover-head">
            <strong>显示看板模块</strong>
            {hiddenCount > 0 && <button type="button" onClick={() => updateLayout(prev => prev.map(w => ({...w, hidden: false})))}>全部显示</button>}
          </div>
          <div className="excel-view-col-list">
            {layout.map(w => (
              <label key={w.id}>
                <input
                  type="checkbox"
                  checked={!w.hidden}
                  onChange={() => updateLayout(prev => prev.map(item => (item.id === w.id ? {...item, hidden: !item.hidden} : item)))}
                />
                <span>{WIDGET_LABELS[w.id]}</span>
              </label>
            ))}
          </div>
          <small className="excel-filter-hint">{controlsOptions.hint ?? '拖动标题栏换位，拖动右侧或右下角调整大小。布局自动保存在本机。'}</small>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </Popover>

    {controlsOptions.beforeReset}
    {customized && (
      <Button size="sm" variant="outline" onClick={() => updateLayout(() => DEFAULT_LAYOUT)}>
        <RotateCcw size={13} />恢复默认布局
      </Button>
    )}
  </>;
  return {controls, layout, updateLayout, WIDGET_LABELS, size, hideLabel: controlsOptions.hideLabel ?? '隐藏此看板'};
}

export function DashboardGrid<Id extends string>({dashboard, renderWidgetBody, visible = () => true}: {
  dashboard: ReturnType<typeof useDashboardLayout<Id>>;
  renderWidgetBody: (id: Id) => ReactNode;
  visible?: (id: Id) => boolean;
}) {
  const {layout, updateLayout, WIDGET_LABELS, size} = dashboard;
  const limits = sizes[size];
  type WidgetId = Id;

  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);
  const [resizingId, setResizingId] = useState<WidgetId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragAllowedRef = useRef(false);

  function onDragStart(id: WidgetId, event: DragEvent) {
    if (!dragAllowedRef.current) {
      event.preventDefault();
      return;
    }
    setDraggingId(id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
  }
  function onDragOver(id: WidgetId, event: DragEvent) {
    if (!draggingId || draggingId === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) setDragOverId(id);
  }
  function onDrop(targetId: WidgetId, event: DragEvent) {
    event.preventDefault();
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    updateLayout(prev => {
      const from = prev.findIndex(w => w.id === draggingId);
      const to = prev.findIndex(w => w.id === targetId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDraggingId(null);
    setDragOverId(null);
  }

  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  function startResize(widget: DashboardWidget<Id>, mode: 'x' | 'y' | 'xy', event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const card = event.currentTarget.closest('.pmc-dash-widget');
    if (!card || !gridRef.current) return;
    cleanup.current?.();
    const rect = card.getBoundingClientRect();
    const width = gridRef.current.getBoundingClientRect().width;
    const unit = size === 'ar' ? Math.max(40, (width - 11 * 14) / 12) + 14 : Math.max(360, width) / 12;
    setResizingId(widget.id);
    function move(e: MouseEvent) {
      const span = clamp((rect.width + e.clientX - event.clientX) / unit, limits.columns, 12);
      const height = clamp(rect.height + e.clientY - event.clientY, limits.min, limits.max);
      updateLayout(prev => prev.map(w => w.id === widget.id ? {
        ...w, span: mode === 'y' ? w.span : span, height: mode === 'x' ? w.height : height,
      } : w));
    }
    function finish() {
      cleanup.current?.();
      setResizingId(null);
    }
    cleanup.current = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', finish);
      cleanup.current = null;
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', finish);
  }
  return (
  <div ref={gridRef} className="pmc-dash-grid">
    {layout.filter(w => !w.hidden && visible(w.id)).map(widget => (
      <article
        key={widget.id}
        draggable
        onDragStart={e => onDragStart(widget.id, e)}
        onDragOver={e => onDragOver(widget.id, e)}
        onDragLeave={() => {if (dragOverId === widget.id) setDragOverId(null);}}
        onDrop={e => onDrop(widget.id, e)}
        onDragEnd={() => {dragAllowedRef.current = false; setDraggingId(null); setDragOverId(null);}}
        className={[
          'pmc-dash-card',
          'pmc-dash-widget',
          draggingId === widget.id && 'is-dragging',
          dragOverId === widget.id && 'is-drag-over',
          resizingId === widget.id && 'is-resizing',
        ].filter(Boolean).join(' ')}
        style={{
          gridColumn: `span ${widget.span} / span ${widget.span}`,
          height: widget.height ? `${widget.height}px` : undefined,
        }}
      >
        <header className="pmc-dash-widget-head" onMouseDown={() => {dragAllowedRef.current = true;}}>
          <h3 className="pmc-dash-drag-handle" title="按住拖动调整模块位置">{WIDGET_LABELS[widget.id]}</h3>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="pmc-dash-more-btn"
                title="点击打开菜单 / 按住拖动换位"
                aria-label={WIDGET_LABELS[widget.id] + ' 菜单'}
                onClick={e => e.stopPropagation()}
              >
                <MoreHorizontal size={15} />
              </button>
            </PopoverTrigger>
            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content className="pmc-dash-widget-menu" align="end" sideOffset={4} collisionPadding={12} onClick={e => e.stopPropagation()}>
                <div className="pmc-dash-menu-label">模块宽度</div>
                <div className="pmc-dash-span-pills" role="group" aria-label="快捷宽度">
                  {([[4, '1/3'], [6, '1/2'], [8, '2/3'], [12, '全宽']] as Array<[number, string]>).map(([sp, lbl]) => (
                    <button
                      key={sp}
                      type="button"
                      className={widget.span === sp ? 'is-active' : ''}
                      onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, span: sp} : w)))}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {widget.height && (
                  <button
                    type="button"
                    className="pmc-dash-menu-item"
                    onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, height: undefined} : w)))}
                  >
                    <RotateCcw size={13} /><span>恢复自适应高度</span>
                  </button>
                )}
                <div className="pmc-dash-menu-sep" />
                <button
                  type="button"
                  className="pmc-dash-menu-item is-danger"
                  onClick={() => updateLayout(prev => prev.map(w => (w.id === widget.id ? {...w, hidden: true} : w)))}
                >
                  <EyeOff size={13} /><span>{dashboard.hideLabel}</span>
                </button>
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </Popover>
        </header>

        <div className="pmc-dash-widget-body" onMouseDown={() => {dragAllowedRef.current = false;}}>{renderWidgetBody(widget.id)}</div>

        <span className="pmc-dash-resize-e" title="拖动调整宽度" onMouseDown={e => startResize(widget, 'x', e)} />
        <span className="pmc-dash-resize-s" title="拖动调整高度" onMouseDown={e => startResize(widget, 'y', e)} />
        <span className="pmc-dash-resize-se" title="拖动自由调整宽高" onMouseDown={e => startResize(widget, 'xy', e)} />
      </article>
    ))}
  </div>
  );
}

type HealthBucket = {key: string; label: string; color: string; value: number};
export const fmt = (n: number) => n.toLocaleString('zh-CN');

type MonthBucket = {label:string; total:number; rows:number; ok:number; soon:number; late:number; complete?:number};

export function MonthChart({buckets, completeColor, unit, onSelect, format = fmt, empty, title, okLabel, soonLabel}: {
  buckets: MonthBucket[]; completeColor?: string; unit: string; onSelect: (label:string) => void;
  format?: (value:number) => string; empty?: string; title?: (bucket:MonthBucket) => string;
  okLabel?: string; soonLabel?: string;
}) {
  if (!buckets.length) return <p className="pmc-dash-empty">{empty ?? (completeColor ? '当前范围暂无采购未上货数据' : '当前范围暂无在制排期数据')}</p>;
  const max = Math.max(1, ...buckets.map(m => m.total));
  return <>
    <div className="pmc-dash-bars" style={{gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))`}}>
      {buckets.map(bucket => {
        const {label, total, rows, ok, soon, late, complete = 0} = bucket;
        const height = Math.max(8, Math.round(total / max * 130));
        const sum = Math.max(1, ok + soon + late + complete);
        const share = (count:number) => `${count / sum * 100}%`;
        const pixels = (count:number) => total ? Math.round(count / total * height) : 0;
        const hint = title ? title(bucket) : completeColor ? `点击查看预计交货月「${label}」的 ${rows} 条明细`
          : `点击查看交期月「${label}」的 ${rows} 条明细（合计 ${format(total)} ${unit}）`;
        return <button key={label} type="button" className="pmc-dash-bar-col" title={hint} onClick={() => onSelect(label)}>
          <span className="pmc-dash-bar-val">{format(total)}</span>
          <span className="pmc-dash-bar-stack" style={{height}}>
            {completeColor && <span style={{height: share(complete), background: completeColor}} />}
            <span className="seg-ok" style={{height: completeColor ? share(ok) : pixels(ok)}} />
            <span className="seg-soon" style={{height: completeColor ? share(soon) : pixels(soon)}} />
            <span className="seg-late" style={{height: completeColor ? share(late) : Math.max(0, height - pixels(ok) - pixels(soon))}} />
          </span>
          <span className="pmc-dash-bar-lbl">{completeColor ? label.replace(/^20/, '') : label}</span>
        </button>;
      })}
    </div>
    <div className="pmc-dash-legend">
      {completeColor && <span><i style={{background: completeColor}} />上货完成</span>}
      <span><i className="seg-ok" />{okLabel ?? (completeColor ? '正常在期' : '正常在制')}</span>
      <span><i className="seg-soon" />{soonLabel ?? '7天内到期（安全期）'}</span>
      <span><i className="seg-late" />已逾期</span>
    </div>
  </>;
}

export function Kpi({label, value, unit, tone, onClick, summary, title, hint, children}: {
  label: string; value: ReactNode; unit?: string; tone?: 'brand' | 'danger' | 'safe' | 'warn';
  onClick: () => void; summary?: ReactNode; title?: string; hint?: string; children?: ReactNode;
}) {
  return (
    <button type="button" className={tone ? `pmc-dash-kpi is-${tone}` : 'pmc-dash-kpi'} title={hint} onClick={onClick}>
      <span className="pmc-dash-kpi-label">{label}</span>
      <strong className="pmc-dash-kpi-val">{value}{unit && <small>{unit}</small>}</strong>
      {summary && <span className="pmc-dash-kpi-sub" title={title}>{summary}</span>}
      {children}
    </button>
  );
}

export function HealthChart<T extends HealthBucket>({buckets, total, unit, onSelect, totalLabel = unit,
  detailLabel = '对应明细', segmentTitles = true, radius: donutRadius = 58, ariaLabel = '交期健康占比',
  format = fmt, renderItem, denominator}: {
  buckets: T[]; total: number; unit: string; onSelect: (bucket: T) => void;
  totalLabel?: string; detailLabel?: string; segmentTitles?: boolean;
  radius?: number; ariaLabel?: string; format?: (value:number) => string;
  renderItem?: (bucket:T, pct:string) => ReactNode; denominator?: number;
}) {
  const healthTotal = denominator ?? (buckets.reduce((sum, item) => sum + item.value, 0) || 1);
  const donutCirc = 2 * Math.PI * donutRadius;
  return (
    <div className="pmc-dash-donut-wrap">
      <div className="pmc-dash-donut-box">
        <svg viewBox="0 0 156 156" width="150" height="150" role="img" aria-label={ariaLabel}>
          {(() => {
            let offset = 0;
            return buckets.map(h => {
              const len = (h.value / healthTotal) * donutCirc;
              const el = (
                <circle
                  key={h.key}
                  cx="78"
                  cy="78"
                  r={donutRadius}
                  fill="none"
                  stroke={h.color}
                  strokeWidth="18"
                  strokeDasharray={`${len} ${Math.max(0, donutCirc - len)}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 78 78)"
                  className="pmc-dash-donut-seg"
                  onClick={() => onSelect(h)}
                >
                  {segmentTitles && <title>{`点击查看「${h.label}」明细`}</title>}
                </circle>
              );
              offset += len;
              return el;
            });
          })()}
        </svg>
        <div className="pmc-dash-donut-center">
          <strong>{format(total)}</strong>
          <small>{totalLabel}</small>
        </div>
      </div>
      <div className="pmc-dash-donut-list">
        {buckets.map(h => {
          const pct = ((h.value / healthTotal) * 100).toFixed(1);
          return (
            <button
              key={h.key}
              type="button"
              className="pmc-dash-donut-item"
              title={renderItem ? undefined : `点击查看「${h.label}」${detailLabel}`}
              onClick={() => onSelect(h)}
            >
              {renderItem ? renderItem(h, pct) : <>
                <span className="pmc-dash-donut-left"><i style={{background: h.color}} />{h.label}</span>
                <span className="pmc-dash-donut-right">{format(h.value)} {unit}<em>{pct}%</em></span>
              </>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function rankList(unit: string, purchase: boolean) {
  return function renderRankList(
    rank: Array<{label: string; total: number; late: number}>,
    onSelect: (label: string) => void,
    stacked = false,
  ) {
    const max = Math.max(...rank.map(x => x.total), 1);
    return (
      <div className={`pmc-dash-hbars${stacked ? ' is-stacked' : ''}`}>
        {rank.map(item => {
          const okW = ((purchase ? Math.max(0, item.total - item.late) : item.total - item.late) / max) * 100;
          const lateW = (item.late / max) * 100;
          return (
            <button
              key={item.label}
              type="button"
              className="pmc-dash-hbar"
              title={`点击查看「${item.label}」对应的 ${fmt(item.total)} ${unit}${purchase ? '采购' : ''}明细`}
              onClick={() => onSelect(item.label)}
            >
              <span className="pmc-dash-hbar-name" title={item.label}>{item.label}</span>
              <span className="pmc-dash-hbar-track">
                <span className="seg-ok" style={{width: `${okW}%`}} />
                <span className="seg-late" style={{width: `${lateW}%`}} />
              </span>
              <span className="pmc-dash-hbar-val">{fmt(item.total)}{item.late > 0 && <small>逾{fmt(item.late)}</small>}</span>
            </button>
          );
        })}
      </div>
    );
  };
}
