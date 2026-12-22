'use client';

import {useCallback,useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
import {TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {mesText,mesValue,type MesColumn,type MesRow} from '@/lib/mes-dashboard';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import './styles/metric-details.css';
import './styles/mes-dashboard.css';

export type OpenRow = (row: MesRow, trigger: HTMLElement) => void;
export function fmt(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('zh-CN');
}

export function quantity(n: number | null | undefined, unit: string): string {
  return n == null ? '待核实' : `${fmt(n)}${unit ? ` ${unit}` : ''}`;
}

export function MesTable({
  rows, columns, label, onOpen, rowDetail: details, wrapValues,
}: {
  rows: MesRow[];
  columns: MesColumn[];
  label: string;
  onOpen?: OpenRow;
  rowDetail?: {key: string; label: string; onOpen: OpenRow};
  wrapValues?: boolean;
}) {
  const values = useCallback((row: MesRow) => columns.map(col => row[col.key]), [columns]);
  const filters = useExcelColumnFilters(rows, values);
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(filters.rows.length / 25));
  useEffect(() => setPage(0), [filters.filters]);
  useEffect(() => setPage(current => Math.min(current, pageCount - 1)), [pageCount]);
  const visiblePage = Math.min(page, pageCount - 1);
  return (
    <section className="min-w-0" aria-label={label}>
      <div className="panel-tools justify-between">
        <span className="subtitle">{filters.rows.length} / {rows.length} 条 · 每页 25 条</span>
        <Button size="sm" variant="ghost" onClick={filters.clearFilters}>清除列筛选</Button>
      </div>
      <div className="metric-sheet-scroll max-h-96">
        <ExcelTable aria-label={label} filterModel={filters} className="metric-sheet">
          <TableHeader>
            <TableRow>{columns.map(col => <TableHead key={col.key} className="!px-3">{col.label}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {filters.rows.slice(visiblePage * 25, (visiblePage + 1) * 25).map((row, i) => (
              <TableRow key={[row.woid, row.wopid, row.wtid, row.wtaid, row.sid, row.lwlId, row.arId, row.procedureNo, i].join(':')}>
                {columns.map(col => {
                  return (
                    <TableCell key={col.key} data-filter-value={row[col.key] ?? ''} className={col.type === 'number' ? 'text-right tabular-nums' : ''}>
                      {details && col.key === details.key ? (
                        <button
                          type="button"
                          className="text-link mes-record-link"
                          aria-label={`查看${details.label}详情`}
                          aria-description={mesText(row[col.key]) || undefined}
                          onClick={e => details.onOpen(row, e.currentTarget)}
                        >
                          {mesText(row[col.key]) || '查看详情'}
                        </button>
                      ) : col.key === 'workorderNo' && onOpen && mesText(row[col.key]) ? (
                        <button
                          type="button"
                          className="text-link mes-order-link"
                          aria-label={'查看工单 ' + mesText(row.workorderNo) + ' 详情'}
                          onClick={e => onOpen(row, e.currentTarget)}
                        >
                          {mesValue(row[col.key])}
                        </button>
                      ) : (
                        <span className={wrapValues ? 'block mes-wrapped-value' : 'block max-w-xs truncate'}>{mesValue(row[col.key])}</span>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </ExcelTable>
      </div>
      {!filters.rows.length && <p className="empty subtitle">当前范围暂无记录。</p>}
      <div className="table-footer justify-end gap-3">
        <Button size="sm" variant="outline" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>上一页</Button>
        <span>{visiblePage + 1} / {pageCount}</span>
        <Button size="sm" variant="outline" disabled={visiblePage + 1 >= pageCount} onClick={() => setPage(visiblePage + 1)}>下一页</Button>
      </div>
    </section>
  );
}
