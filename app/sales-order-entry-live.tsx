import {CheckCircle2,CloudDownload,LoaderCircle,TriangleAlert} from 'lucide-react'
import type {SalesEntryDraftLiveRun,SalesEntryDraftCounts,SalesEntryDraftSummary} from '@/lib/sales-order-entry-contract'

export function SalesEntryFilling({update}:{update:SalesEntryDraftCounts}){
  const {phase,processed,total,processedRows,totalRows,skipped}=update
  const pending=phase==='filling'||phase==='saving'
  const Icon=phase==='failed'?TriangleAlert:pending?LoaderCircle:CheckCircle2
  return <div role="status" aria-label="开单填表进度" className="soe-live no-print" data-soe-live="" data-phase={phase}>
    <Icon size={16} aria-hidden="true" className={pending?'motion-safe:animate-spin':undefined}/>
    <strong>{phase==='failed'?'CLI 填写未完成，请核对草稿':phase==='unchanged'?'无需修改':
      phase==='saving'?'正在保存草稿…':total?'CLI 正在填写订单…':'CLI 正在调整表头…'}</strong>
    {pending&&total>0&&<>
      <progress aria-label="已处理格数" value={processed} max={total}/>
      <span>已处理 {processed}/{total} 格{totalRows>0&&' · '+processedRows+'/'+totalRows+' 行'}</span>
    </>}
    {skipped>0&&<span>保留 {skipped} 格</span>}
  </div>
}

export function SalesEntryLive({run,row,applied,loading}:{
  run:SalesEntryDraftLiveRun;row:SalesEntryDraftSummary;applied:boolean;loading?:boolean
}){
  const Icon=applied?CheckCircle2:CloudDownload
  return <div role="status" aria-label="开单填表进度" className="soe-live no-print" data-soe-live="" data-applied={applied}>
    <Icon size={16} aria-hidden="true"/>
    <strong>{loading?'正在更新表格…':applied?'CLI 填写完成':'CLI 已保存'}</strong>
    <span>{row.po||row.customerPo||row.customer} · {row.lineCount} 行 · {run.totalChanges?'已填写 '+run.totalChanges+' 格':'已调整表头'} · 保留 {run.skipped} 格</span>
  </div>
}
