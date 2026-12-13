'use client';

import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {Download} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog';
import {
  deliveryDashboardColumns,
  deliveryDashboardColumnValues,
  deliveryDashboardLabels,
  deliveryDashboardMetrics,
  deliveryBusinessDate,
  filterDeliveryDashboardRows,
  type DeliveryDashboardBucket,
  type DeliveryDashboardRow,
} from '@/lib/delivery-dashboard';
import {BusinessTeamDownloadButton} from './business-team-download';
import {useExcelColumnFilters} from './excel-table';
import {Grid} from './ui';

type Selection = DeliveryDashboardBucket | 'all';
const buckets: DeliveryDashboardBucket[] = ['customer-overdue', 'customer-pending-plan', 'customer-rescheduled', 'pmc-overdue', 'customer-unverified'];
const pageSize = 15;
const number = (value: number) => value.toLocaleString('zh-CN');
const emptyValues: Partial<Record<typeof deliveryDashboardColumns[number], string>> = {'客户交期': '待核实', 'PMC 排期': '未排期', '欠数': '待核对'};

function displayValues(row: DeliveryDashboardRow) {
  return deliveryDashboardColumnValues(row).map((value, index) => (
    value === null || value === '' ? emptyValues[deliveryDashboardColumns[index]] || '—' : String(value)
  ));
}

export function DeliveryDashboardPanel({rows, revision, asOf, filters}: {
  rows: DeliveryDashboardRow[];
  revision: number;
  asOf: string;
  filters: {customer: string; owner: string; month: string};
}) {
  const [bucket, setBucket] = useState<Selection>('customer-overdue');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<{id: string; revision: number} | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const metrics = deliveryDashboardMetrics(rows);
  const columnModel = useExcelColumnFilters(filterDeliveryDashboardRows(rows, bucket), deliveryDashboardColumnValues);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(columnModel.rows.length / pageSize) - 1));
  const hasColumnFilters = Object.keys(columnModel.filters).length > 0;
  const params = new URLSearchParams({...filters, revision: String(revision), asOf, deliveryBucket: bucket});
  if (hasColumnFilters) params.set('columns', JSON.stringify(columnModel.filters));
  const selectedRow = selected?.revision === revision ? rows.find(row => row.order.id === selected.id) : undefined;
  const businessDay = deliveryBusinessDate(asOf);
  const heading = bucket === 'all' ? '全部在制明细' : deliveryDashboardLabels[bucket];
  const detailValues = selectedRow ? displayValues(selectedRow) : [];

  useEffect(() => setPage(0), [filters.customer, filters.owner, filters.month]);

  function setSelection(next: Selection) {
    setBucket(next);
    setPage(0);
  }

  function openRow(event: MouseEvent<HTMLButtonElement>, row: DeliveryDashboardRow) {
    trigger.current = event.currentTarget;
    setSelected({id: row.order.id, revision});
  }

  return <section className="panel section-pad space-y-4" aria-labelledby="delivery-dashboard-heading">
    <div className="panel-title">
      <div>
        <h3 className="section-title" id="delivery-dashboard-heading">交期风险</h3>
        <p className="subtitle">数据版本 {revision} · 北京时间 {businessDay}</p>
      </div>
    </div>
    <p className="muted">交期早于数据日且仍有欠数，计入对应逾期。未排到未来包含未排期、排期在数据日当天或更早的明细。</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="交期风险汇总">
      {buckets.map(item => {
        const metric = metrics[item];
        return <button key={item} type="button" data-testid={'delivery-metric-' + item}
          aria-pressed={bucket === item} aria-controls="delivery-dashboard-details" onClick={() => setSelection(item)}
          className={'flex min-w-0 flex-col items-start gap-1 rounded-lg border p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 ' + (bucket === item ? 'border-primary bg-accent' : 'border-border bg-card hover:bg-accent')}>
          <span className="font-semibold">{deliveryDashboardLabels[item]}</span>
          <span className="text-sm text-muted-foreground"><strong className="text-foreground" data-metric="orders">{number(metric.orders)}</strong> 单 · <strong className="text-foreground" data-metric="rows">{number(metric.rows)}</strong> 行</span>
          <span className="text-sm text-muted-foreground">已知欠数 <strong className="text-foreground" data-metric="remaining">{number(metric.remaining)}</strong> 副</span>
        </button>;
      })}
    </div>
    <div id="delivery-dashboard-details" data-testid="delivery-detail" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="font-semibold">{heading} <span className="muted" aria-live="polite">{number(columnModel.rows.length)} 行</span></h4>
        <div className="flex flex-wrap gap-2">
          {hasColumnFilters && <Button type="button" size="sm" variant="ghost" onClick={() => {columnModel.clearFilters(); setPage(0);}}>清除表头筛选</Button>}
          <Button type="button" size="sm" variant="outline" aria-pressed={bucket === 'all'} onClick={() => setSelection('all')}>查看全部在制明细</Button>
          <BusinessTeamDownloadButton size="sm" variant="outline" href={'/api/workspace/delivery-dashboard-export?' + params}>
            <Download size={16}/>导出当前交期明细
          </BusinessTeamDownloadButton>
        </div>
      </div>
      <Grid headers={[...deliveryDashboardColumns, '操作']} nonFilterableColumns={[deliveryDashboardColumns.length]}
        filterModel={{...columnModel, setFilter: (column, values) => {columnModel.setFilter(column, values); setPage(0);}}}
        rows={columnModel.rows.slice(currentPage * pageSize, currentPage * pageSize + pageSize).map(row => {
          const [orderNo, ...values] = displayValues(row);
          return [
            <button type="button" className="text-link text-left" onClick={event => openRow(event, row)}>{orderNo}</button>,
            ...values.map((value, index) => <span key={index} className={index === values.length - 1 ? 'min-w-40 max-w-64 line-clamp-2' : undefined}>{value}</span>),
            <Button type="button" variant="outline" size="sm" onClick={event => openRow(event, row)}>查看详情</Button>,
          ];
        })}/>
      <div className="table-footer">
        <span>{number(columnModel.rows.length)} 条 · 第 {currentPage + 1} / {Math.max(1, Math.ceil(columnModel.rows.length / pageSize))} 页</span>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</Button>
          <Button type="button" variant="outline" size="sm" disabled={(currentPage + 1) * pageSize >= columnModel.rows.length} onClick={() => setPage(currentPage + 1)}>下一页</Button>
        </div>
      </div>
    </div>
    {selectedRow && <Dialog open onOpenChange={open => {if (!open) setSelected(null);}}>
      <DialogContent showCloseButton={false} className="dialog-scroll sm:max-w-2xl" onCloseAutoFocus={event => {
        event.preventDefault();
        trigger.current?.focus();
      }}>
        <DialogHeader>
          <DialogTitle>交期详情 · {selectedRow.order.orderNo}</DialogTitle>
          <DialogDescription>数据版本 {revision} · 订单明细版本 {selectedRow.order.version}</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 sm:grid-cols-2">
          {deliveryDashboardColumns.slice(1, -1).map((label, index) => <div key={label} className="min-w-0">
            <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
            <dd className="break-words">{detailValues[index + 1]}</dd>
          </div>)}
          {!selectedRow.customerDate && selectedRow.order.requestedDate && <div>
            <dt className="text-sm font-medium text-muted-foreground">系统登记日期（待核实）</dt>
            <dd>{selectedRow.order.requestedDate}</dd>
          </div>}
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-sm font-medium text-muted-foreground">来源</dt>
            <dd className="break-words">{selectedRow.order.ledger ? `${selectedRow.order.ledger.filename} · ${selectedRow.order.ledger.sheet} 第 ${selectedRow.order.ledger.sourceRow} 行` : selectedRow.order.source || '未记录'}</dd>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-sm font-medium text-muted-foreground">状态备注</dt>
            <dd className="whitespace-pre-wrap break-words">{selectedRow.order.notes || '暂无'}</dd>
          </div>
        </dl>
        <div className="flex justify-end"><DialogClose asChild><Button type="button" variant="outline">关闭</Button></DialogClose></div>
      </DialogContent>
    </Dialog>}
  </section>;
}
