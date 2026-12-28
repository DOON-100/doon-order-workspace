'use client';
import {srmFileLabel} from '@/lib/srm-contract';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Box,FileImage,Paperclip,Printer,Undo2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {CompanyLogo} from '@/components/company-logo';
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import type {SrmFile,SrmInvitation,SrmQuoteInput} from '@/lib/srm-contract';
import {request} from './ui';
import {srmDate,SrmStatus,taxLabel} from './srm-overview';
import {SrmPreview} from './srm-preview';
import {SrmSheet} from './srm-sheet';
import {editPrices,inspectPrices,priceFields,srmPriceHeaders,type SheetPrices} from './srm-price-editor';
import './styles/srm-quote.css';

type Props={
  invitation:SrmInvitation;company:string;userId:string;onDirty:(dirty:boolean)=>void;onBack:()=>void;
  onSaved:(value:SrmInvitation)=>void;onBusy:(busy:boolean)=>void;onRefresh:()=>Promise<void>;blocked:boolean;
};
type Submission={action:'srm-save'|'srm-submit';input:SrmQuoteInput};
type Edit={base:SrmInvitation;prices:SheetPrices};
type Review='draft'|'submit'|null;
const sameVersion=(a:SrmInvitation,b:SrmInvitation)=>a.quoteVersion===b.quoteVersion&&a.version===b.version;

export default function SrmQuote({invitation,company,userId,onDirty,onBack,onSaved,onBusy,onRefresh,blocked}:Props){
  const [edit,setEdit]=useState<Edit|null>(null);
  const [undo,setUndo]=useState<SheetPrices|null>(null);
  const [review,setReview]=useState<Review>(null);
  const [confirm,setConfirm]=useState<SrmInvitation|null>(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [pending,setPending]=useState<Submission|null>(null);
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const [file,setFile]=useState<SrmFile|null>(null);
  useEffect(()=>{
    setFile(null);
    setConfirm(null);
  },[blocked,invitation.id,invitation.version,invitation.quoteVersion]);
  if(blocked)return null;
  const conflict=!!edit&&!sameVersion(edit.base,invitation);
  const item=edit?.base??invitation;
  const prices=edit?.prices??editPrices(item);
  const checked=inspectPrices(item.items,prices,true);
  const done=item.items.length-new Set(checked.errors.map(e=>e.item.id)).size;
  const errors=review==='draft'?inspectPrices(item.items,prices,false).errors:review==='submit'?checked.errors:[];
  const readonly=invitation.status==='expired'||!!invitation.receipt;
  const locked=readonly||busy||!!pending||conflict;
  const receipt=invitation.receipt;
  const files=[
    ...(item.files??[]).map(file=>({file,row:null})),
    ...item.items.flatMap(row=>row.files.map(file=>({file,row})))
  ];

  function update(next:SheetPrices,batch=false){
    if(locked)return;
    setUndo(batch?prices:null);
    setEdit({base:item,prices:next});
    onDirty(true);
    setError('');
    setNotice('');
  }
  function acceptLatest(){
    if(!window.confirm('放弃本次未保存的输入并载入最新记录吗？'))return;
    setEdit(null);
    setUndo(null);
    setReview(null);
    setConfirm(null);
    setError('');
    setNotice('');
    onDirty(false);
  }
  async function write(submission:Submission){
    if(inFlight.current)return;
    inFlight.current=true;
    setBusy(true);
    onBusy(true);
    setConfirm(null);
    setError('');
    setNotice('');
    let reload=false;
    try{
      const saved:SrmInvitation=await request(submission.action,submission.input);
      if(saved.id!==item.id||!Array.isArray(saved.prices)||submission.action==='srm-submit'&&!saved.receipt)
        throw new Error('尚未收到完整回执。');
      setPending(null);
      setEdit(null);
      setUndo(null);
      setReview(null);
      onSaved(saved);
      setNotice(saved.receipt?'报价已完成，可在已交报价回执中查询。':'草稿已保存，仅本企业可见。');
    }catch(e){
      const cause=e as Error&{status?:number};
      if(!cause.status||cause.status>=500){
        setPending(submission);
        onDirty(true);
        setError('暂未确认操作结果，请重试原请求以核对回执。');
      }else{
        setPending(null);
        setError(cause.message);
        reload=[401,403,409,410].includes(cause.status);
      }
    }finally{
      inFlight.current=false;
      setBusy(false);
      onBusy(false);
      if(reload)void onRefresh();
    }
  }
  function send(action:Submission['action']){
    if(locked)return;
    const final=action==='srm-submit';
    setReview(final?'submit':'draft');
    const result=inspectPrices(item.items,prices,final);
    if(result.errors.length)return;
    void write({action,input:{id:item.id,version:item.version,quoteVersion:item.quoteVersion,
      expectedUserId:userId,prices:result.rows,token:crypto.randomUUID()}});
  }
  function check(){
    setReview('submit');
    setError('');
    setNotice('');
    if(!checked.errors.length)setConfirm(item);
  }
  return <>
    <div className="srm-quote-head srm-no-print">
      <div className="srm-actions">
        <Button variant="outline" size="sm" disabled={busy} onClick={onBack}><ArrowLeft/>返回</Button>
        <h1>{item.rfqNo} · {item.title}</h1><SrmStatus status={invitation.status}/>
        {edit&&<span className="srm-tag" data-state="draft">未保存</span>}
      </div>
      <div className="srm-actions">
        <Button size="sm" variant="outline" onClick={()=>window.print()} disabled={busy||conflict}><Printer/>打印</Button>
        {!readonly&&<>
          <Button size="sm" variant="outline" disabled={locked} onClick={()=>send('srm-save')}>保存草稿</Button>
          <Button size="sm" disabled={locked} onClick={check}>正式提交</Button>
        </>}
      </div>
    </div>
    {conflict&&<div className="srm-alert" role="alert">本企业的报价记录已更新，当前输入仅供核对。
      {!pending&&<Button size="sm" variant="outline" onClick={acceptLatest}>载入最新记录</Button>}
    </div>}
    {error&&<div className="srm-alert" role="alert">{error}
      {pending&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void write(pending)}>重试原请求</Button>}
    </div>}
    {notice&&<div className="srm-notice srm-no-print" role="status">{notice}</div>}
    {invitation.status==='expired'&&<div className="srm-alert">该询价已截止，不能继续保存或提交。</div>}
    <section className="srm-panel srm-sheet" aria-label="在线报价表格">
      <div className="srm-paper-header">
        <CompanyLogo/>
        <div><h2>{receipt&&!conflict?'报价回执':'配件询价单'}</h2><small>{receipt&&!conflict?'QUOTATION RECEIPT':'REQUEST FOR QUOTATION'}</small></div>
        <div><div>发布 {srmDate(item.publishedAt).slice(0,10)} · V{item.version}</div><div>截止 <b>{srmDate(item.deadline)}</b></div></div>
      </div>
      <dl className="srm-terms">
        <div><dt>供应商</dt><dd>{company}</dd></div>
        <div><dt>商务口径</dt><dd>人民币 · {taxLabel(item)}</dd></div>
        <div><dt>交期与运费</dt><dd>{item.leadStart} · {item.freight}</dd></div>
        {receipt&&!conflict&&<>
          <div><dt>回执编号</dt><dd>{receipt.receiptNo}</dd></div>
          <div><dt>提交人</dt><dd>{receipt.submittedBy}</dd></div>
          <div><dt>提交时间</dt><dd>{srmDate(receipt.submittedAt)}</dd></div>
        </>}
        <div className="srm-print-only"><dt>询价单号</dt><dd>{item.rfqNo} · {item.title}</dd></div>
      </dl>
      {item.note&&<p className="srm-description">{item.note}</p>}
      {files.length>0&&<details className="srm-files srm-no-print" open>
        <summary><Paperclip size={15}/>图纸与附件 · {files.length} 份</summary>
        <div>{files.map(({row,file:f})=><button key={(row?.id??'invitation')+':'+f.id} onClick={()=>setFile(f)} type="button">
          {/\.(srmcad|dxf|dwg)$/i.test(f.name)?<Box/>:<FileImage/>}
          <span>{srmFileLabel(f.name)}<small>{row?'第 '+row.lineNo+' 行 · '+row.name:'本次询价附件'}</small></span>
        </button>)}</div>
      </details>}
      {!readonly&&<div className="srm-edit-info srm-no-print">
        <span>按 {taxLabel(item)} 报价，支持从 Excel 粘贴。无模具费请填 0。</span>
        {undo&&<Button size="sm" variant="outline" onClick={()=>update(undo)} disabled={locked}><Undo2/>撤销批量修改</Button>}
      </div>}
      {errors.length>0&&<div className="srm-alert" role="alert">
        共 {errors.length} 个字段需要核对。第 {errors[0].item.lineNo} 行「{errors[0].item.name}」{errors[0].error}。
      </div>}
      <SrmSheet items={item.items} prices={prices} errors={errors} readOnly={readonly} disabled={locked} onChange={update} onPreview={setFile}/>
      {checked.warnings.length>0&&<p className="srm-alert">{checked.warnings.join('。')}。原需求量保持不变。</p>}
      <footer>
        <span>共 {item.items.length} 项 · 已填 {done} 项 · 剩余 {item.items.length-done} 项</span>
        <span>{receipt&&!conflict?'正式报价已归档':item.savedAt?'草稿保存于 '+srmDate(item.savedAt):'尚未保存草稿'}</span>
      </footer>
      <QuoteSummary items={item.items} prices={prices} print/>
    </section>
    <Dialog open={!!confirm&&sameVersion(confirm,invitation)&&!locked} onOpenChange={open=>{if(!open)setConfirm(null);}}>
      <DialogContent className="srm-confirm sm:max-w-[960px]">
        <DialogHeader><DialogTitle>核对正式报价</DialogTitle>
          <DialogDescription>{item.rfqNo} · V{item.version} · {company} · 人民币 · {taxLabel(item)}。提交后将生成正式回执，报价不可直接修改。</DialogDescription>
        </DialogHeader>
        <p>{item.title} · {item.leadStart} · {item.freight} · 截止 {srmDate(item.deadline)}</p>
        <div className="srm-scroll"><QuoteSummary items={item.items} prices={prices}/></div>
        {!!checked.warnings.length&&<p className="srm-warning">{checked.warnings.join('。')}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={()=>setConfirm(null)}>返回修改</Button>
          <Button onClick={()=>send('srm-submit')}>确认提交</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {file&&<SrmPreview name={file.name} url={'/api/workspace/srm-file?'+new URLSearchParams({id:item.id,fileId:file.id})} onClose={()=>setFile(null)}/>}
  </>;
}

function QuoteSummary({items,prices,print=false}:{items:SrmInvitation['items'];prices:SheetPrices;print?:boolean}){
  return <table className={'srm-summary'+(print?' srm-print-only':'')} aria-label="整单报价核对">
    <thead><tr><th>序号</th><th>物料与规格</th><th>需求量</th>{priceFields.map(key=><th key={key}>{srmPriceHeaders[key]}</th>)}</tr></thead>
    <tbody>{items.map(row=><tr key={row.id}>
      <td>{row.lineNo}</td><td>{row.name}<small>{row.spec}</small><small>{row.requirement}</small></td>
      <td>{row.qty} {row.unit}</td>{priceFields.map(key=><td key={key}>{prices.get(row.id)![key]||'—'}</td>)}
    </tr>)}</tbody>
  </table>;
}
