'use client';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {workspaceFetch} from './workspace-read-queue';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {CustomerDirectoryPanel} from './customer-directory-panel';
import {ArrowRight,CheckCircle2,Download,FileSpreadsheet,RefreshCw,UploadCloud,UsersRound} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input,Empty,type Act} from './ui';
import {promptAction} from './ui-feedback';
import type {Data} from './workspace';
import type {WorkspaceNavigate,WorkspaceNavigationContext} from '@/lib/handoff-navigation';
import {CustomerTeamFields,customerTeamPayload,type CustomerTeamDraft} from './customer-team-fields';
import {broad,productTypeOf,readsAllOrders,type CustomerAccount,type Order} from '@/lib/domain';

type Side='sales'|'service'|'pmc';
const statusClass=(s:string)=>s.includes('退回')?'red':s.includes('待')?'amber':s.includes('已')||s==='生产中'?'green':'blue';
async function upload(action:string,file:File):Promise<{error?:string;count?:number;item?:unknown}>{const form=new FormData();form.set('file',file);const res=await workspaceFetch('/api/workspace/'+action,{method:'POST',body:form}),body=await res.json() as {error?:string;count?:number;item?:unknown};if(!res.ok)throw new Error(body.error||'上传失败');return body;}
function download(url:string){const a=document.createElement('a');a.href=url;a.click();}
const owns=(a:CustomerAccount|null|undefined,name:string,side:Side)=>a===null?false:!a||(side==='sales'?a.salesName:side==='service'?a.serviceName:a.pmcName).toLowerCase()===name.toLowerCase();

export function CollaborationPanel({side,data,act,busy,openOrder}:{side:Side;data:Data;act:Act;busy:boolean;openOrder:(o:Order)=>void}){
 const [q,setQ]=useState(''),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(50),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false),accounts=data.customerAccounts||[],assignments=data.collaborationAssignments||[],me=data.me;
 const key=(value:string)=>value.trim().toLowerCase();
 const map=useMemo(()=>{const result=new Map<string,CustomerAccount|null>();for(const account of accounts){const keys=[account.customer,account.customerCode,...assignments.filter(a=>a.customerId===account.id).flatMap(a=>a.orderKeys)];for(const value of keys){const k=key(value);if(!k)continue;const previous=result.get(k);result.set(k,previous===undefined||previous?.id===account.id?account:null);}}return result;},[accounts,assignments]);
 const canChange=(order:Order,targetSide:Side=side)=>{if(!me.active)return false;if(broad(me))return true;if(targetSide==='pmc')return false;const matches=assignments.filter(a=>a.orderKeys.some(value=>key(value)===key(order.customer)));return matches.length===1&&matches[0][targetSide]===true;};
 const rows=useMemo(()=>data.orders.filter(o=>{const a=map.get(key(o.customer));return (readsAllOrders(me)||owns(a,me.name,side))&&(!q||[o.orderNo,o.customer,o.customerPO,o.drawing,productTypeOf(o)].join(' ').toLowerCase().includes(q.toLowerCase()))}),[data.orders,map,q,me,side]);
 const getRowFilterValues=useCallback((o:Order)=>{
  const a=map.get(key(o.customer)),s=o.workflowStatus||'业务待提交';
  return [
   `${o.orderNo} ${o.customer} ${o.customerPO||'无 PO'}`,
   productTypeOf(o)||'未填写',
   `${o.drawing} ${o.color} ${o.lens}`,
   o.quantity,
   o.requestedDate||'待确认',
   a?`${a.salesName} ${a.serviceName} → ${a.pmcName}`:'未配置客户责任',
   s,
  ];
 },[map]);
 const filterModel=useExcelColumnFilters(rows,getRowFilterValues);
 const totalPages=Math.max(1,Math.ceil(filterModel.rows.length/pageSize));
 const safePage=Math.min(page,totalPages);
 const pagedRows=useMemo(()=>filterModel.rows.slice((safePage-1)*pageSize,safePage*pageSize),[filterModel.rows,safePage,pageSize]);
 useEffect(()=>{setPage(1);},[q,side,filterModel.filters,pageSize]);
 // eslint-disable-next-line prefer-const,@typescript-eslint/no-explicit-any
 const run=async(o:Order,action:string)=>{const actionSide:Side=action==='submit-service'?'sales':['return-business','submit-pmc'].includes(action)?'service':'pmc';if(!canChange(o,actionSide)){setNotice('当前订单在此工作台仅可查看，不能修改交接或排期。');return;}let note='';if(action==='return-business'){const entered=await promptAction({title:'退回业务补充',description:`订单 ${o.orderNo} 将退回给业务负责人，请填写具体原因。`,placeholder:'例如：订单资料不齐或数量口径待核对',confirmLabel:'确认退回',minLength:2});if(!entered)return;note=entered;}const body:any={id:o.id,version:o.version,action,note};if(action==='save-pmc'){body.productionStartDate=prompt('计划投产日（YYYY-MM-DD）：',o.productionStartDate||'')||'';body.productionFinishDate=prompt('计划完成日（YYYY-MM-DD）：',o.productionFinishDate||'')||'';body.materialStatus=prompt('物料齐套状态：',o.materialStatus||'待核对')||'';body.scheduleStatus=prompt('排期状态：',o.scheduleStatus||'已排期')||'';body.exceptionReason=prompt('异常原因（无异常可留空）：',o.exceptionReason||'')||'';body.promisedDate=prompt('可回复客户交期（YYYY-MM-DD）：',o.promisedDate||'')||'';}setSaving(true);try{await act('workflow',body);setNotice('交接状态已更新。');}finally{setSaving(false);}};
 const counts={all:rows.length,pending:rows.filter(o=>(o.workflowStatus||'').includes('待')).length,returned:rows.filter(o=>(o.workflowStatus||'').includes('退回')).length,scheduled:rows.filter(o=>o.workflowStatus==='PMC已排期').length};
 return <div className="collab-workspace"><section className={'collab-hero '+side}><div><span className="section-kicker">{side==='sales'?'SALES INTAKE':side==='service'?'CUSTOMER SERVICE REVIEW':'PMC HANDOFF'}</span><h2>{side==='sales'?'业务订单工作台':side==='service'?'客户服务工作台':'PMC 交接工作台'}</h2><p>{side==='sales'?'上传客户订单，补齐资料后交接给客服。':side==='service'?'审核订单和生产资料，齐套后提交 PMC 排期。':'PMC 接单后回填投产、完成、物料、异常和可回复交期。'}</p></div><div className="collab-flow"><span>{side==='sales'?'业务':side==='service'?'客服':'PMC'}</span><ArrowRight/><span>{side==='sales'?'客服':side==='service'?'PMC':'生产'}</span></div></section>
 {notice&&<div className="success mt-4">{notice}</div>}
 <section className="collab-metrics"><div><b>{counts.all}</b><span>可见订单</span></div><div><b>{counts.pending}</b><span>待处理</span></div><div><b>{counts.returned}</b><span>退回补充</span></div><div><b>{counts.scheduled}</b><span>PMC 已排期</span></div></section>
 <section className="panel section-pad mb-5"><div className="panel-title"><div><h3>工作入口</h3><p className="subtitle">Excel 导入后使用同一条订单记录交接，不重复建表。</p></div></div><div className="collab-actions">{side==='sales'&&<><Button onClick={()=>document.getElementById('business-order-file')?.click()}><UploadCloud/>上传订单 Excel</Button><input id="business-order-file" type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={()=>{setNotice('请在“上传与更新”中完成列映射和预览，系统会自动识别业务负责的客户。');}}/><Button variant="outline" onClick={()=>download('/imports')}><FileSpreadsheet/>进入导入页</Button></>}<Button variant="outline" onClick={()=>location.reload()}><RefreshCw/>刷新</Button></div></section>
 <section className="panel"><div className="panel-tools"><b>{side==='sales'?'业务订单':side==='service'?'客服审核队列':'PMC 交接队列'} <span className="muted">{filterModel.rows.length}{filterModel.rows.length!==rows.length?` / ${rows.length}`:''} 条</span></b><Input value={q} onChange={e=>setQ(e.target.value)} placeholder="搜索客户、订单、PO、图号或产品类型"/></div><div className="order-table"><ExcelTable filterModel={filterModel}><thead><tr><th>订单 / 客户</th><th>产品类型</th><th>图号·色号·镜片</th><th>数量</th><th>客户交期</th><th>责任链</th><th>当前状态</th><th data-excel-no-filter="" className="excel-col-actions">操作</th></tr></thead><tbody>{pagedRows.length?pagedRows.map(o=>{const a=map.get(key(o.customer)),s=o.workflowStatus||'业务待提交';return <tr key={o.id}><td><button className="text-link" onClick={()=>openOrder(o)}><b>{o.orderNo}</b><span className="subline">{o.customer} · {o.customerPO||'无 PO'}</span></button></td><td><b>{productTypeOf(o)||'未填写'}</b></td><td>{o.drawing}<span className="subline">{o.color} · {o.lens}</span></td><td><b>{o.quantity.toLocaleString()}</b></td><td>{o.requestedDate||'待确认'}</td><td>{a?<><span>{a.salesName}</span><span className="subline">{a.serviceName} → {a.pmcName}</span></>:'未配置客户责任'}</td><td><span className={'pill '+statusClass(s)}>{s}</span></td><td className="excel-col-actions"><div className="row-actions"><Button size="sm" variant="outline" onClick={()=>openOrder(o)}>详情</Button>{!canChange(o)&&<span className="muted">仅查看</span>}{side==='sales'&&canChange(o)&&['业务待提交','退回业务补充'].includes(s)&&<Button size="sm" disabled={busy||saving||!a} onClick={()=>run(o,'submit-service')}>提交客服</Button>}{side==='service'&&canChange(o)&&s==='客服待审核'&&<><Button size="sm" variant="outline" disabled={busy||saving} onClick={()=>run(o,'return-business')}>退回</Button><Button size="sm" disabled={busy||saving} onClick={()=>run(o,'submit-pmc')}>提交 PMC</Button></>}{side==='pmc'&&canChange(o)&&s==='PMC待接单'&&<Button size="sm" disabled={busy||saving} onClick={()=>run(o,'accept-pmc')}>接单</Button>}{side==='pmc'&&canChange(o)&&['PMC已接单','PMC已排期'].includes(s)&&<Button size="sm" disabled={busy||saving} onClick={()=>run(o,'save-pmc')}>回填排期</Button>}</div></td></tr>}):<tr><td colSpan={8}><Empty title="当前没有待处理订单" detail="请检查客户责任清单或导入新订单。"/></td></tr>}</tbody></ExcelTable></div>{filterModel.rows.length>0&&<div className="table-footer"><span>共 {filterModel.rows.length} 条 · 第 {safePage} / {totalPages} 页</span><div className="flex items-center gap-2"><select aria-label="每页显示条数" value={pageSize} onChange={e=>setPageSize(Number(e.target.value))} style={{height:30,padding:'0 8px',fontSize:12}}>{[30,50,100,200].map(n=><option key={n} value={n}>每页 {n} 条</option>)}</select><Button variant="outline" size="sm" disabled={safePage<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>上一页</Button><Button variant="outline" size="sm" disabled={safePage>=totalPages} onClick={()=>setPage(p=>Math.min(totalPages,p+1))}>下一页</Button></div></div>}</section></div>;
}

export function CustomerMasterPanel(props:{data:Data;act:Act;busy:boolean;onNavigate:WorkspaceNavigate;onDirtyChange?:(dirty:boolean)=>void;initialContext?:WorkspaceNavigationContext}){return <CustomerDirectoryPanel {...props}/>;}
