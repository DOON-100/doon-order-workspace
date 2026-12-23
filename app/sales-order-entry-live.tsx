import {CheckCircle2,CloudDownload} from 'lucide-react'
import type {SalesEntryDraftLiveRun,SalesEntryDraftSummary} from '@/lib/sales-order-entry-contract'

export function SalesEntryLive({run,row,applied,loading}:{
  run:SalesEntryDraftLiveRun;row:SalesEntryDraftSummary;applied:boolean;loading?:boolean
}){
  const Icon=applied?CheckCircle2:CloudDownload
  return <div role="status" aria-label="开单填表进度" className="soe-live no-print" data-soe-live="" data-applied={applied}>
    <Icon size={16} aria-hidden="true"/>
    <strong>{loading?'正在同步整表…':applied?'CLI 填写完成':'CLI 已保存新版'}</strong>
    <span>{row.po||row.customerPo||row.customer} · {row.lineCount} 行 · 已填写 {run.totalChanges} 格 · 保留 {run.skipped} 格</span>
    {!loading&&!applied&&<span>当前表单已保留，请在同步草稿中核对。</span>}
  </div>
}
