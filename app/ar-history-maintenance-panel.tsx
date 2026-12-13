'use client';

import {useMemo, useRef, useState, type CSSProperties, type MouseEvent} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Download, RefreshCw, Upload} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {excelDate, excelNumber, normalizeExcelValue} from '@/lib/excel-filters';
import {workbookFilterValue} from '@/lib/excel-workbook-filter-value';
import type {HistoryArchive as Archive, HistoryCell as Cell, HistoryColorGroup as ColorGroup, HistoryColumn as Column, HistoryRow as Row} from '@/lib/ar-history-maintenance-api';
import {downloadBusinessTeamFile} from './business-team-client';
import {ExcelTable, useExcelColumnFilters, type ExcelSortState} from './excel-table';
import {dateTime, request} from './ui';
import './ar-history-maintenance.css';

const queryRoot = 'ar-history-maintenance';
const dataAction = 'ar-history-maintenance-data';
const maxBytes = 20 * 1024 * 1024;

type HistoryData = {
  canManage: boolean;
  archives: Archive[];
  archive: Archive | null;
  columns: Column[];
  rows: Row[];
  sourceRowCount: number;
  sourceRange: string | null;
  colorGroups: ColorGroup[];
  date1904: boolean;
};

const kindLabels = {detail: '发票明细', subtotal: '客户小计', total: '总计', other: '其他原表行', blank: '空白行'};
const caption = (column: Column) => column.label || `${column.letter} 列`;
const safeColor = (color?: string | null) => color && /^#[\da-f]{6}$/i.test(color) ? color : undefined;
const kindLabel = (row: Row) => kindLabels[row.kind];

function fillInk(color: string) {
  const channels = [1, 3, 5].map(index => {
    const channel = Number.parseInt(color.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? '#000000' : '#FFFFFF';
}

function rowColor(row: Row) {
  if (row.colorGroup) return row.colorGroup;
  const color = row.colors[0];
  if (!color) return {label: '原表未标色', color: null};
  const label = row.kind === 'subtotal' ? '小计标色' : row.kind === 'total' ? '总计标色' : '原表其他颜色';
  return {label, color};
}

function Swatch({color}: {color?: string | null}) {
  return <span aria-hidden="true" className="ar-history-swatch" style={{backgroundColor: safeColor(color)}}/>;
}

function CellValue({cell}: {cell?: Cell}) {
  if (!cell) return <span aria-label="空白">—</span>;
  const fill = safeColor(cell.fillColor), font = safeColor(cell.fontColor);
  const style = {'--ar-history-cell-fill': fill, '--ar-history-cell-font': font} as CSSProperties;
  return <span className="ar-history-cell-value" data-source-fill={fill} data-source-font={font} style={style}>
    {cell.display || (cell.cacheStatus === 'missing' ? '缺少公式缓存' : '—')}
    {cell.correctedFrom ? <sup title="查看详情可核对原表数值与公式">已更正</sup> : cell.cacheStatus !== 'not-formula' && <sup title="原表公式" aria-label="原表公式">ƒ</sup>}
  </span>;
}

function compareValues(left: unknown, right: unknown, direction: 'asc' | 'desc') {
  const a = normalizeExcelValue(left), b = normalizeExcelValue(right);
  if (!a || !b) return Number(!a) - Number(!b);
  const aDate = excelDate(left), bDate = excelDate(right);
  const aNumber = excelNumber(left), bNumber = excelNumber(right);
  const order = aDate !== null && bDate !== null ? aDate - bDate : aNumber !== null && bNumber !== null ? aNumber - bNumber : a.localeCompare(b, 'zh-CN', {numeric: true});
  return direction === 'asc' ? order : -order;
}

function HistoryTable({data, archive}: {data: HistoryData; archive: Archive}) {
  const [sort, setSort] = useState<ExcelSortState>(null);
  const [groupByColor, setGroupByColor] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [detail, setDetail] = useState<Row | 'source' | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const columns = useMemo(() => data.columns.filter(column => showHidden || !column.hidden), [data.columns, showHidden]);
  const {colorGroups} = data;
  const hasHidden = data.columns.some(column => column.hidden) || data.rows.some(row => row.hidden);
  const prepared = useMemo(() => data.rows.filter(row => showHidden || !row.hidden).map(row => {
    const cells = new Map(row.cells.map(cell => [cell.column, cell]));
    const color = rowColor(row);
    const sourceValues = columns.map(column => workbookFilterValue(cells.get(column.column), data.date1904));
    // Preserve the source's painted range. Extend a lone status swatch only when it is the whole marking.
    const hasSourceRangeFill = row.cells.some(cell => cell.column >= 2 && cell.column <= 9 && safeColor(cell.fillColor));
    const statusTint = hasSourceRangeFill ? undefined : safeColor(row.colorGroup?.color);
    // The display-only ordinal takes the first column in the shared table's filter model.
    return {row, cells, color, statusTint, values: [null, ...sourceValues, color.label, kindLabel(row), row.row]};
  }), [columns, data.rows, data.date1904, showHidden]);
  const colorOrder = useMemo(() => new Map(colorGroups.map(({label}, index) => [label, index])), [colorGroups]);
  const ordered = useMemo(() => {
    if (!sort && !groupByColor) return prepared;
    return [...prepared].sort((a, b) => {
      if (groupByColor && a.color.label !== b.color.label) {
        const aOrder = colorOrder.get(a.color.label) ?? colorOrder.size;
        const bOrder = colorOrder.get(b.color.label) ?? colorOrder.size;
        return aOrder - bOrder || a.color.label.localeCompare(b.color.label, 'zh-CN');
      }
      return sort ? compareValues(a.values[sort.column], b.values[sort.column], sort.dir) : a.row.row - b.row.row;
    });
  }, [prepared, sort, groupByColor, colorOrder]);
  const model = useExcelColumnFilters(ordered, historyRowValues);
  const tableModel = {...model, sort: {value: sort, set: setSort}};
  const canQueryDetails = detail && detail !== 'source';
  const detailColor = canQueryDetails ? rowColor(detail) : null;
  const selectedCells = new Map(canQueryDetails ? detail.cells.map(cell => [cell.column, cell]) : []);
  const columnsInDetail = canQueryDetails ? data.columns.filter(column => !column.hidden || showHidden) : [];

  function openDetail(event: MouseEvent<HTMLButtonElement>, target: Row | 'source') {
    opener.current = event.currentTarget;
    setDownloadError('');
    setDetail(target);
  }

  async function download() {
    if (downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadBusinessTeamFile(`/api/workspace/ar-history-maintenance-file?id=${encodeURIComponent(archive.id)}`, archive.filename);
    } catch (error) {
      setDownloadError((error as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  return <>
    <div className="ar-history-source">
      <Button type="button" variant="link" size="sm" className="ar-history-link" onClick={event => openDetail(event, 'source')}>{archive.filename}</Button>
      <span>工作表 {archive.sheet}{data.sourceRange ? ` · ${data.sourceRange}` : ''} · 表头下 {data.sourceRowCount} 行 · {archive.rowCount} 行有内容</span>
      <span>公式显示保存值，用 Excel／WPS 打开原件可重算和按原版式打印。</span>
      {!!(archive.missingFormulaCaches || archive.errorCells) && <span>缺缓存 {archive.missingFormulaCaches} 个 · 原表错误 {archive.errorCells} 个</span>}
    </div>
    {colorGroups.length > 0 && <div className="ar-history-legend" aria-label="原表颜色图例">
      {colorGroups.map(group => <span key={group.color}><Swatch color={group.color}/>{group.label}</span>)}
    </div>}
    <div className="ar-history-options">
      <span role="status">匹配 {model.rows.length} / {model.total} 条</span>
      <label><input type="checkbox" checked={groupByColor} onChange={event => setGroupByColor(event.target.checked)}/> 按原表颜色分组</label>
      {hasHidden && <label><input type="checkbox" checked={showHidden} onChange={event => {setShowHidden(event.target.checked); model.clearFilters(); setSort(null);}}/> 显示原表隐藏行列</label>}
    </div>
    <div ref={setToolbar} className="ar-history-table-toolbar"/>
    <div className="ar-preview-table-wrap ar-history-grid-scroll" role="region" aria-label="历史应收表格横向滚动" tabIndex={0}>
      <ExcelTable aria-label="历史应收明细" filterModel={tableModel} toolbarContainer={toolbar}>
        <thead><tr>
          <th scope="col" className="ar-history-ordinal" data-excel-no-filter="">序号</th>
          {columns.map(column => <th scope="col" key={column.column} title={`${column.letter} · ${column.label}${column.hidden ? '（原表隐藏列）' : ''}`}>{caption(column)}</th>)}
          <th scope="col">原表颜色</th><th scope="col">行类型</th><th scope="col">原行号</th>
          <th scope="col" data-excel-no-filter="">操作</th>
        </tr></thead>
        <tbody>
          {model.rows.map(({row, cells, values, color, statusTint}, position) => <tr key={row.row} data-row-kind={row.kind} data-source-status-tint={statusTint} style={statusTint ? {'--ar-history-status-fill': statusTint} as CSSProperties : undefined}>
            <td className="ar-history-ordinal">{position + 1}</td>
            {columns.map((column, index) => {
              const cell = cells.get(column.column);
              const isInvoice = column.letter === 'E';
              const fill = safeColor(cell?.fillColor);
              return <td key={column.column} data-filter-value={normalizeExcelValue(values[index + 1])} data-history-source-field={column.column <= 9 ? '' : undefined} data-source-cell-fill={fill} style={fill ? {'--ar-history-source-fill': fill, '--ar-history-source-ink': fillInk(fill)} as CSSProperties : undefined}>
                {row.kind !== 'blank' && (isInvoice && cell?.display ? <Button type="button" variant="link" size="xs" className="ar-history-link" onClick={event => openDetail(event, row)}><CellValue cell={cell}/></Button> : <CellValue cell={cell}/>)}
              </td>;
            })}
            <td data-filter-value={color.label}><span className="ar-history-group"><Swatch color={color.color}/>{color.label}</span></td>
            <td>{kindLabel(row)}</td>
            <td data-filter-value={String(row.row)}><Button type="button" variant="link" size="xs" className="ar-history-link" aria-label={`查看第 ${row.row} 行详情`} onClick={event => openDetail(event, row)}>{row.row}</Button>{row.hidden && '（隐藏）'}</td>
            <td><Button type="button" variant="link" size="xs" className="ar-history-link" onClick={event => openDetail(event, row)}>查看详情</Button></td>
          </tr>)}
          {!model.rows.length && <tr><td colSpan={columns.length + 5}>当前条件没有匹配的原表行。</td></tr>}
        </tbody>
      </ExcelTable>
    </div>
    <Dialog open={detail !== null} onOpenChange={open => {if (!open) setDetail(null);}}>
      <DialogContent className="ar-history-dialog" showCloseButton={false} onCloseAutoFocus={event => {event.preventDefault(); if (opener.current?.isConnected) opener.current.focus();}}>
        <DialogHeader>
          <DialogTitle>{detail === 'source' ? '历史应收原件' : '历史应收详情'}</DialogTitle>
          <DialogDescription className="ar-history-description">{archive.filename} · {archive.sheet}{canQueryDetails ? ` · 第 ${detail.row} 行` : ''}</DialogDescription>
        </DialogHeader>
        {canQueryDetails && detailColor ? <>
          <div className="ar-history-options"><strong>{kindLabel(detail)}</strong><span className="ar-history-group"><Swatch color={detailColor.color}/>{detailColor.label}</span></div>
          <dl className="ar-history-field-list">
            {columnsInDetail.map(column => {
              const cell = selectedCells.get(column.column);
              const origin = cell?.address || `${column.letter}${detail.row}`;
              const raw = cell?.cacheStatus === 'not-formula' ? cell.value : cell?.cachedValue;
              return <div key={column.column}>
                <dt>{caption(column)} <small>{origin}</small></dt>
                <dd><CellValue cell={cell}/>
                  {cell && cell.cacheStatus !== 'not-formula' && <div className="ar-history-formula"><span>公式</span><code>{cell.formula ? `=${cell.formula}` : '原件中查看'}</code></div>}
                  {cell?.correctedFrom && <div className="ar-history-formula"><span>原表总计 {cell.correctedFrom.display}</span><code>={cell.correctedFrom.formula}</code></div>}
                  {cell && typeof raw === 'number' && String(raw) !== cell.display && <small>底层数值 {raw}</small>}
                  {cell?.numberFormat && cell.numberFormat !== 'General' && <small className="ar-history-format">原格式 {cell.numberFormat}</small>}
                </dd>
              </div>;
            })}
          </dl>
        </> : <dl className="ar-history-field-list">
          <div><dt>归档时间</dt><dd>{dateTime(archive.createdAt)}</dd></div>
          <div><dt>归档人</dt><dd>{archive.createdBy}</dd></div>
          <div><dt>工作表范围</dt><dd>{data.sourceRange || archive.range}</dd></div>
          <div><dt>原件大小</dt><dd>{(archive.size / (1024 * 1024)).toFixed(2)} MiB</dd></div>
          <div><dt>SHA-256</dt><dd><code>{archive.sha256}</code></dd></div>
        </dl>}
        <div className="ar-history-dialog-foot">
          <p>完整原件包含其他工作表。网页查询范围为「{archive.sheet}」。</p>
          {downloadError && <p role="alert" className="error">{downloadError}</p>}
          <div className="ar-history-options">
            <Button type="button" variant="outline" size="sm" disabled={downloading} onClick={() => void download()}><Download size={14}/>{downloading ? '正在下载…' : '下载完整原工作簿'}</Button>
            <DialogClose asChild><Button type="button" variant="outline" size="sm">关闭</Button></DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

function historyRowValues(entry: {values: unknown[]}) {
  return entry.values;
}

function HistoryUpload({onSaved}: {onSaved: (archive: Archive, alreadyPresent: boolean) => void}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  function openChange(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) {setFile(null); setError('');}
  }

  async function upload() {
    if (!file || busy) return;
    if (!/\.xlsx$/i.test(file.name) || file.size === 0 || file.size > maxBytes) {
      setError('请选择 20 MiB 以内的非空 .xlsx 工作簿。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('file', file);
      const result = await request('ar-history-maintenance-upload', form) as {archive: Archive; alreadyPresent: boolean};
      onSaved(result.archive, result.alreadyPresent);
      setOpen(false);
      setFile(null);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Button ref={trigger} type="button" variant="outline" size="sm" onClick={() => openChange(true)}><Upload size={14}/>导入工作簿</Button>
    <Dialog open={open} onOpenChange={openChange}>
      <DialogContent showCloseButton={false} onCloseAutoFocus={event => {event.preventDefault(); trigger.current?.focus();}}>
        <DialogHeader>
          <DialogTitle>导入历史应收</DialogTitle>
          <DialogDescription>读取「应付款」工作表，按上传版本保留完整原件。上传上限 20 MiB（.xlsx）。</DialogDescription>
        </DialogHeader>
        <form className="ar-history-upload" onSubmit={event => {event.preventDefault(); void upload();}}>
          <label htmlFor="ar-history-workbook">历史应收工作簿</label>
          <Input id="ar-history-workbook" type="file" accept=".xlsx" disabled={busy} onChange={event => {setFile(event.target.files?.[0] || null); setError('');}}/>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="ar-history-options">
            <DialogClose asChild><Button type="button" variant="outline" size="sm" disabled={busy}>取消</Button></DialogClose>
            <Button type="submit" size="sm" disabled={busy || !file}>{busy ? '正在导入…' : '确认导入'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}

export function ArHistoryMaintenancePanel({scopeKey, teamId, companyAccess, revision}: {scopeKey: string; teamId: string; companyAccess: boolean; revision?: number}) {
  const cache = useQueryClient();
  const [archiveId, setArchiveId] = useState('');
  const [notice, setNotice] = useState('');
  const enabled = companyAccess && !teamId;
  const query = useQuery<HistoryData>({
    queryKey: [queryRoot, scopeKey, revision, archiveId],
    queryFn: ({signal}) => request(dataAction + (archiveId ? `?id=${encodeURIComponent(archiveId)}` : ''), undefined, {signal}),
    enabled,
  });
  const data = query.isError ? undefined : query.data;
  const onSaved = (archive: Archive, alreadyPresent: boolean) => {
    setArchiveId(archive.id);
    setNotice(alreadyPresent ? '该工作簿已归档，已打开原版本。' : '「应付款」已导入。');
    void cache.invalidateQueries({queryKey: [queryRoot, scopeKey]});
  };
  return <section id="ar-history-maintenance" className="ar-preview-card ar-history-panel" aria-labelledby="ar-history-heading">
    <div className="ar-preview-card-head">
      <h3 id="ar-history-heading">历史应收维护</h3>
      {enabled && <div className="ar-history-options">
        <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={14}/>刷新</Button>
        {data?.canManage && <HistoryUpload onSaved={onSaved}/>}
      </div>}
    </div>
    {!companyAccess && <p>历史应收维护需要公司范围的财务查看权限。</p>}
    {companyAccess && teamId && <p>请选择顶部的「全部授权组」查看公司范围的历史应收。</p>}
    {enabled && query.isPending && <p role="status">正在读取历史应收工作表…</p>}
    {enabled && query.isError && <p role="alert" className="error">{query.error.message}</p>}
    {enabled && notice && <p role="status">{notice}</p>}
    {enabled && data && !data.archive && <p>暂无已导入的「应付款」工作表。</p>}
    {enabled && data?.archive && <>
      {data.archives.length > 1 && <label className="ar-history-versions">工作簿版本
        <select aria-label="工作簿版本" value={data.archive.id} onChange={event => {setArchiveId(event.target.value); setNotice('');}}>
          {data.archives.map(archive => <option key={archive.id} value={archive.id}>{archive.filename} · {dateTime(archive.createdAt)}</option>)}
        </select>
      </label>}
      <HistoryTable key={data.archive.id} data={data} archive={data.archive}/>
    </>}
  </section>;
}
