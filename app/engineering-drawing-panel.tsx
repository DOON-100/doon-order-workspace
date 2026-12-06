'use client';
import {ExcelTable,useExcelColumnFilters} from './excel-table';
import {useQueryClient} from '@tanstack/react-query';
import {engineeringDataQuery} from './engineering-data-query';

import {Children,cloneElement,isValidElement,useCallback,useEffect,useMemo,useRef,useState,type ChangeEvent,type CSSProperties,type KeyboardEvent,type ReactElement,type ReactNode} from 'react';
import {AlertTriangle,Check,Download,Plus,RefreshCw,Trash2,X} from 'lucide-react';
import {EngineeringDrawingBoards,boardFocusLabel,boardToday,matchesBoardFocus,type BoardFilterJump,type BoardFocus,type SopBoardSummary} from './engineering-drawing-boards';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Select,SelectContent,SelectGroup,SelectItem,SelectLabel,SelectTrigger,SelectValue} from '@/components/ui/select';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {Calendar} from '@/components/ui/calendar';
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from '@/components/ui/alert-dialog';
import {zhCN} from 'react-day-picker/locale';
import {clientId} from '@/lib/client-id';
import {dateTime,request} from './ui';
import type {Data} from './workspace';
import './engineering-drawings.css';

type Assignee={id:string;name:string};
type AssigneeOption=Assignee&{custom?:boolean;version?:number};
type RemoveAssignee=(person:AssigneeOption)=>Promise<void>;
type AssignmentPatch={assignee:string;assigneeId:string;assignees?:Assignee[]};
const selectedPeople=(r:AssignmentPatch):Assignee[]=>r.assignees?.length?r.assignees:r.assignee?[{id:r.assigneeId,name:r.assignee}]:[];
const personKey=(p:Assignee)=>p.id||'name:'+p.name;
function AssigneeTags({people,onRemove,disabled=false}:{people:Assignee[];onRemove?:(person:Assignee)=>void;disabled?:boolean}){
 return <span className="ed-assignee-tags">{people.map(person=>
  <span key={personKey(person)} className="ed-assignee-tag">
   <span>{person.name}</span>
   {onRemove&&<button type="button" className="ed-tag-remove" disabled={disabled} aria-label={`移除 ${person.name}`} onClick={()=>onRemove(person)}>×</button>}
  </span>)}</span>;
}
function assignmentPatch(people:Assignee[]):AssignmentPatch{
 return {assignees:people.map(({id,name})=>({id,name})),assignee:people.map(p=>p.name).join('、'),assigneeId:people.length===1?people[0].id:''};
}
type Drawing={id:string;version:number;customerId:string;customerCode:string;drawingType:string;requestedDate:string;newCount:number|null;revisionCount:number|null;requester:string;modelNo:string;drawingNotes:string;assigneeId:string;assignee:string;assignees?:Assignee[];deadline:string;completedDate:string;approval:string;status:string;sheetStatus?:'⌛️'|'❗❗';upstreamDepartment:string;priority:string;requirement:string;downstream:string;deliveredDate:string;deliveryNote:string;updatedAt:string;updatedBy:string;createdAt?:string;createdBy?:string;submittedAt?:string;submittedBy?:string;approvalNote?:string;approvalBy?:string;approvalAt?:string;legacyNeedsReview?:boolean;qualityIssues?:string[];source?:{type:string;filename?:string;sheet?:string;row?:number;hash?:string;messageId?:string;threadId?:string;itemKey?:string;rawColumns?:Record<string,string|number>};canEdit?:boolean;canManage?:boolean;canApprove?:boolean;canDelete?:boolean;deleteBlockedReason?:string};
export function DrawingReadOnlyDetails({record:r}:{record:Drawing}){
 const fields=[['记录编号',r.id],['版本',r.version],['客户编号',r.customerCode],['画图类型',r.drawingType],['需求发出时间',r.requestedDate],['新款数量',r.newCount],['改图数量',r.revisionCount],['需求者',r.requester],['款号',r.modelNo],['画图备注',r.drawingNotes],['画图人员',r.assignee],['截止日期',r.deadline],['完成日期',r.completedDate],['状态',r.status],['原表状态',sheetStatus(r)],['提交审核人',r.submittedBy],['提交审核时间',r.submittedAt?dateTime(r.submittedAt):''],['审批结果',r.approval],['审批说明',r.approvalNote],['审批人',r.approvalBy],['审批时间',r.approvalAt?dateTime(r.approvalAt):''],['上游部门',r.upstreamDepartment],['优先级',r.priority],['需求说明',r.requirement],['接收部门',r.downstream],['交接日期',r.deliveredDate],['交接说明',r.deliveryNote],['创建人',r.createdBy],['创建时间',r.createdAt?dateTime(r.createdAt):''],['更新人',r.updatedBy],['更新时间',r.updatedAt?dateTime(r.updatedAt):''],['历史资料待核对',r.legacyNeedsReview?'是':'否']];
 return <><p className="muted">只读查看；修改仍在跟进表内按原有授权填写。</p><dl className="ed-record-detail-grid">{fields.map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{label==='画图人员'&&selectedPeople(r).length?<AssigneeTags people={selectedPeople(r)}/>:value===null||value===undefined||value===''?'—':value}</dd></div>)}</dl>{!!r.qualityIssues?.length&&<section><h3>待核对事项</h3><ul>{r.qualityIssues.map((issue,i)=><li key={i}>{issue}</li>)}</ul></section>}{r.source&&<section><h3>原始来源</h3><dl className="ed-record-detail-grid">{[['来源类型',r.source.type],['来源文件',r.source.filename],['工作表',r.source.sheet],['原行号',r.source.row],['文件摘要',r.source.hash],['邮件编号',r.source.messageId],['邮件会话',r.source.threadId],['来源条目',r.source.itemKey]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{value===undefined||value===''?'—':value}</dd></div>)}</dl>{r.source.rawColumns&&<><h4>原表字段（只读）</h4><dl className="ed-record-detail-grid">{Object.entries(r.source.rawColumns).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{String(value??'')}</dd></div>)}</dl></>}</section>}</>;
}

type Draft=Pick<Drawing,'customerId'|'customerCode'|'drawingType'|'requestedDate'|'newCount'|'revisionCount'|'requester'|'modelNo'|'drawingNotes'|'assigneeId'|'assignee'|'assignees'|'deadline'|'completedDate'|'approval'|'status'|'sheetStatus'|'upstreamDepartment'|'priority'|'requirement'|'downstream'|'deliveredDate'|'deliveryNote'>&{id?:string;version?:number;token?:string};
type DrawingEvent={id:string;recordId:string;subject?:string;messageId?:string;status?:string;receivedAt?:string;createdAt?:string;sender?:string;proposal?:Record<string,unknown>;note?:string;[key:string]:unknown};
export type DrawingData={records:Drawing[];customers:{id:string;customer:string;customerCode:string}[];members:{id:string;name:string;canManage?:boolean}[];requesters:string[];assignmentMembers?:AssigneeOption[];events:DrawingEvent[];canCreate:boolean;canManage:boolean;canApprove:boolean;canToggleApproval:boolean};
const originalDrawingTypes=['改图','新款画图','印字资料','配件图','3D图','图纸确认，发图'];
const originalHeaders=['状态','客户编号','画图类型','需求发出时间','新款数量','改图数量','需求者','款号','画图备注','画图人员','截止日期','完成日期','老郑审批确认'];
const leadingColumnWidth=44;
const initialColumnWidths=[130,175,150,160,110,110,150,160,240,170,160,185,180];
function DrawingColumnResize({label,width,defaultWidth,onResize,body=false}:{label:string;width:number;defaultWidth:number;onResize:(width:number)=>void;body?:boolean}){
 const drag=useRef<{id:number;x:number;width:number}|null>(null);
 const resize=(next:number)=>onResize(Math.max(80,Math.min(1200,Math.round(next))));
 return <span data-excel-ui="" className="ed-column-resize" role="separator" aria-label={`调整${label}列宽${body?'（数据行）':''}`} aria-orientation="vertical" aria-valuemin={80} aria-valuemax={1200} aria-valuenow={width} tabIndex={body?-1:0} title="拖动调整列宽，双击恢复默认" onClick={e=>e.stopPropagation()} onDoubleClick={()=>resize(defaultWidth)} onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();drag.current={id:e.pointerId,x:e.clientX,width};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{const start=drag.current;if(start?.id===e.pointerId)resize(start.width+e.clientX-start.x);}} onPointerUp={e=>{drag.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='Home'){e.preventDefault();e.stopPropagation();resize(e.key==='Home'?defaultWidth:width+(e.key==='ArrowRight'?10:-10));}}}/>;
}
type DrawingColumnLayout={columnWidths:number[];onResizeColumn:(index:number,width:number)=>void};
function DrawingTableRow({children,className,columnWidths,onResizeColumn}:DrawingColumnLayout&{children:ReactNode;className?:string}){
 return <tr className={className}>{Children.map(children,(child,index)=>isValidElement<{children?:ReactNode}>(child)?cloneElement(child,{},child.props.children,index>=1&&index<originalHeaders.length&&<DrawingColumnResize body label={originalHeaders[index-1]} width={columnWidths[index-1]} defaultWidth={initialColumnWidths[index-1]} onResize={width=>onResizeColumn(index-1,width)}/>):child)}</tr>;
}
const drawingPeople=['邓铠','杨林峰','黄智翔'];
const day=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
const blank=(name:string):Draft=>({token:clientId(),customerId:'',customerCode:'',drawingType:'新款画图',requestedDate:day(),newCount:null,revisionCount:null,requester:name,modelNo:'',drawingNotes:'',assigneeId:'',assignee:'',deadline:'',completedDate:'',approval:'待审核',status:'待分配',sheetStatus:'⌛️',upstreamDepartment:'业务部',priority:'普通',requirement:'',downstream:'',deliveredDate:'',deliveryNote:''});
const sheetStatus=(r:Drawing)=>r.approval==='通过'?'✅已完成':r.sheetStatus||((r.source?.rawColumns?.['状态']==='❗❗')?'❗❗':'⌛️');
const unfinished=(r:Drawing)=>r.approval!=='通过'&&!['已完成','已交接','已取消'].includes(r.status);
const originalDate=(value:string)=>value?`${Number(value.slice(0,4))}年${Number(value.slice(5,7))}月${Number(value.slice(8,10))}日`:'';
function Field({label,children,wide=false}:{label:string;children:ReactNode;wide?:boolean}){return <label className={'ed-field'+(wide?' ed-wide':'')}><span>{label}</span>{isValidElement(children)?cloneElement(children as ReactElement<{'aria-label'?:string}>,{'aria-label':label}):children}</label>;}
const initial:DrawingData={records:[],customers:[],members:[],requesters:[],events:[],canCreate:false,canManage:false,canApprove:false,canToggleApproval:false};

type DrawingOption=string|{value:string;label?:string;disabled?:boolean};
function DrawingSelect({label,value,options,onChange,disabled=false,toolbar=false,display}:{label:string;value:string;display?:ReactNode;options:DrawingOption[];onChange:(value:string)=>void;disabled?:boolean;toolbar?:boolean}){
 return <Select value={'value:'+value} disabled={disabled} onValueChange={next=>onChange(next.slice(6))}><SelectTrigger aria-label={label} className={'ed-dropdown-trigger'+(toolbar?' ed-filter-select':'')}><SelectValue>{display}</SelectValue></SelectTrigger><SelectContent className="ed-choice-menu" position="popper" align="start" sideOffset={5} collisionPadding={12}><SelectGroup><SelectLabel className="ed-choice-title">{label.split(' ')[0]}</SelectLabel>{options.map(option=>{const item=typeof option==='string'?{value:option,label:option||'—'}:option;return <SelectItem className="ed-choice-option" key={item.value} value={'value:'+item.value} disabled={item.disabled}>{item.label??(item.value||'—')}</SelectItem>;})}</SelectGroup></SelectContent></Select>;
}
function DrawingAssigneePicker({label,value,members,disabled,onChange,onRemove}:{label:string;value:AssignmentPatch;members?:DrawingData['assignmentMembers'];disabled:boolean;onChange:(patch:AssignmentPatch)=>void;onRemove:RemoveAssignee}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[selected,setSelected]=useState<Assignee[]>([]),[error,setError]=useState('');
 const [pendingDelete,setPendingDelete]=useState<AssigneeOption|null>(null),[removing,setRemoving]=useState(false);
 const remove=async()=>{if(!pendingDelete||removing)return;setRemoving(true);setError('');try{await onRemove(pendingDelete);setSelected(items=>items.filter(p=>p.id!==pendingDelete.id||selectedPeople(value).some(v=>v.id===p.id)));setPendingDelete(null);}catch(e){setError((e as Error).message);}finally{setRemoving(false);}};
 const people=selectedPeople(value);
 if(members===undefined)return <DrawingSelect display={people.length?<AssigneeTags people={people}/>:undefined} label={label} value={value.assignee} disabled={disabled} options={[{value:'',label:'待分配'},...(value.assignee&&!drawingPeople.includes(value.assignee)?[{value:value.assignee,disabled:true}]:[]),...drawingPeople]} onChange={assignee=>onChange({assignee,assigneeId:''})}/>;
 const normalize=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' '),name=normalize(query);
 const options:AssigneeOption[]=[...members,...selected.filter(p=>!p.id&&!members.some(m=>personKey(m)===personKey(p)))];
 const matches=options.filter(p=>p.name.includes(name));
 const canAdd=!!name&&!options.some(p=>normalize(p.name)===name);
 const toggle=(person:Assignee)=>{setError('');setSelected(items=>items.some(p=>personKey(p)===personKey(person))?items.filter(p=>personKey(p)!==personKey(person)):[...items,person]);};
 const add=()=>{if(!canAdd)return;if(name.length>40||/[\p{Cc}\p{Cf}、,，;；/\\]/u.test(query)){setError('请填写一个有效姓名（最多40字），多人请分别添加。');return;}if(!selected.some(p=>normalize(p.name)===name))setSelected(items=>[...items,{id:'',name}]);setQuery('');setError('');};
 const initialSelection=()=>selectedPeople(value).map(p=>p.id?p:members.find(m=>m.name===p.name)||p);
 const save=()=>{
  const original=initialSelection();
  if(original.length===selected.length&&original.every(p=>selected.some(q=>personKey(q)===personKey(p)))){setOpen(false);return;}
  if(selected.length>20||selected.map(p=>p.name).join('、').length>500){setError('最多选择20人，姓名合计不能超过500字。');return;}setOpen(false);onChange(assignmentPatch(selected));};
 return <Popover open={open&&!disabled} onOpenChange={next=>{if(removing||pendingDelete)return;setOpen(next);if(next){setQuery('');setError('');setSelected(initialSelection());}}}>
  <div className="ed-assignee-cell">
   <PopoverTrigger asChild><button type="button" className={people.length?'ed-assignee-open':'ed-dropdown-trigger'} aria-label={label} title="选择画图人员" disabled={disabled}>{people.length?null:'待分配'}</button></PopoverTrigger>
   {!!people.length&&<AssigneeTags people={people} disabled={disabled} onRemove={person=>onChange(assignmentPatch(people.filter(p=>personKey(p)!==personKey(person))))}/>}
  </div><PopoverContent className="ed-choice-menu ed-account-menu ed-assignee-menu" align="start" sideOffset={6} collisionPadding={12}>
  {pendingDelete?<div role="alertdialog" aria-label="删除自定义姓名"><div className="ed-choice-title">删除“{pendingDelete.name}”？</div><p className="muted">只从候选列表移除，已填写的表格和历史记录不变。</p>{error&&<p role="alert" className="error">{error}</p>}<div className="ed-calendar-footer"><button type="button" disabled={removing} onClick={()=>{setPendingDelete(null);setError('');}}>取消删除</button><button type="button" disabled={removing} onClick={()=>void remove()}>{removing?'正在删除…':'确认删除姓名'}</button></div></div>:<>
  <div className="ed-choice-title">画图人员 · 可多选</div><input type="search" aria-label="搜索画图人员姓名" placeholder="搜索姓名，回车添加新姓名" maxLength={160} value={query} onChange={event=>{setQuery(event.target.value);setError('');}} onKeyDown={event=>{if(event.key!=='Enter'||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;event.preventDefault();event.stopPropagation();if(!event.repeat&&canAdd)add();}}/>
  <div className="ed-account-options" role="listbox" aria-label="画图人员姓名" aria-multiselectable="true">{matches.map(person=>{const checked=selected.some(p=>personKey(p)===personKey(person));return <div className="ed-assignee-option-row" key={personKey(person)}><button type="button" className="ed-choice-option" role="option" aria-selected={checked} onClick={()=>toggle(person)}><span>{person.name}</span>{checked&&<Check size={16}/>}</button>{person.custom&&<button type="button" className="ed-assignee-remove" aria-label={`删除自定义姓名 ${person.name}`} title="删除此姓名选项" onClick={()=>{setError('');setPendingDelete(person);}}><Trash2 size={14}/></button>}</div>;})}{!matches.length&&!name&&<span className="ed-choice-empty">暂无可选人员</span>}</div>
  <div className="ed-assignee-summary"><span className="ed-choice-title">已选 {selected.length} 人</span><AssigneeTags people={selected} onRemove={toggle}/></div><p className="muted" style={{fontSize:12,margin:'6px 10px'}}>保存到表格后，新姓名会保留供后续选择。</p>{error&&<p role="alert" className="error">{error}</p>}
  <div className="ed-calendar-footer"><button type="button" onClick={()=>setSelected([])}>清空</button><button type="button" onClick={()=>setOpen(false)}>取消</button><button type="button" className="ed-assignee-save" onClick={save}>保存选择</button></div></>}
 </PopoverContent></Popover>;
}
const calendarDate=(value:string)=>{const [year,month,date]=value.split('-').map(Number);return new Date(year,month-1,date);};
const calendarValue=(date:Date)=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
function DrawingDatePicker({label,value,onChange,disabled=false}:{label:string;value:string;onChange:(value:string)=>void;disabled?:boolean}){
 const [open,setOpen]=useState(false),[month,setMonth]=useState(()=>calendarDate(value||day()));
 const commit=(next:string)=>{setOpen(false);onChange(next);};
 return <Popover open={open&&!disabled} onOpenChange={next=>{setOpen(next);if(next)setMonth(calendarDate(value||day()));}}><PopoverTrigger asChild><button type="button" className="ed-cell-text" disabled={disabled} aria-label={`选择${label}`}>{originalDate(value)||'—'}</button></PopoverTrigger><PopoverContent className="ed-choice-menu ed-calendar-menu" align="start" sideOffset={6} collisionPadding={12} aria-label={`${label}日历`}><div className="ed-choice-title">{label.split(' ')[0]}</div><Calendar mode="single" required autoFocus locale={zhCN} weekStartsOn={1} selected={value?calendarDate(value):undefined} month={month} onMonthChange={setMonth} onSelect={date=>commit(calendarValue(date))} labels={{labelPrevious:()=> '上个月',labelNext:()=> '下个月',labelDayButton:date=>calendarValue(date)}} formatters={{formatCaption:date=>`${date.getFullYear()}年${date.getMonth()+1}月`,formatWeekdayName:date=>['日','一','二','三','四','五','六'][date.getDay()]}}/><div className="ed-calendar-footer"><button type="button" onClick={()=>commit(day())}>今天</button><button type="button" disabled={!value} onClick={()=>commit('')}>清除日期</button></div></PopoverContent></Popover>;
}
function RequesterPicker({value,options,onSelect,disabled=false}:{value:string;options:string[];onSelect:(name:string)=>void;disabled?:boolean}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState('');
 const normalize=(text:string)=>text.toLocaleLowerCase().replace(/\s+/g,'');
 const matches=options.filter(name=>normalize(name).includes(normalize(query)));
 return <Popover open={open&&!disabled} onOpenChange={next=>{setOpen(next);if(next)setQuery('');}}><PopoverTrigger asChild><button type="button" className="ed-cell-text" disabled={disabled}>{value||'点击选择需求者'}</button></PopoverTrigger><PopoverContent className="ed-choice-menu ed-account-menu" align="start" sideOffset={6} collisionPadding={12}><div className="ed-choice-title">需求者账号</div><input type="search" aria-label="搜索需求者账号" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索账号名"/><div className="ed-account-options" role="listbox" aria-label="需求者账号">{matches.map(name=><button type="button" className="ed-choice-option" role="option" aria-selected={name===value} key={name} onClick={()=>{onSelect(name);setOpen(false);}}><span>{name}</span>{name===value&&<Check size={15}/>}</button>)}{!matches.length&&<span className="ed-choice-empty">没有匹配账号</span>}</div></PopoverContent></Popover>;
}

function DrawingGridEditor({value,work,drawingTypes,busy,onChange,onCommit,onRemoveAssignee,columnWidths,onResizeColumn}:DrawingColumnLayout&{value:Draft;work:DrawingData;drawingTypes:string[];busy:boolean;onChange:(patch:Partial<Draft>)=>void;onCommit:(patch?:Partial<Draft>)=>void;onRemoveAssignee:RemoveAssignee}){
 const [editing,setEditing]=useState<keyof Draft|null>(null),cancelled=useRef(false);
 const text=(label:string,key:keyof Draft,kind='text',allowed=true)=>editing===key?<input autoFocus className="ed-cell-editor" aria-label={label} type={kind} min={kind==='number'?'0':undefined} step={kind==='number'?'1':undefined} value={String(value[key]??'')} disabled={busy||!allowed} onChange={e=>onChange({[key]:kind==='number'?(e.target.value===''?null:Number(e.target.value)):e.target.value})} onBlur={()=>{setEditing(null);if(!cancelled.current)onCommit();}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>:<button type="button" className="ed-cell-text" aria-label={`填写${label}`} disabled={busy||!allowed} onClick={()=>{cancelled.current=false;setEditing(key);}}>{String(value[key]??'')||'—'}</button>;
 const date=(label:string,key:'requestedDate'|'deadline'|'completedDate',allowed=true)=><DrawingDatePicker label={label} value={value[key]} disabled={busy||!allowed} onChange={date=>onCommit({[key]:date})}/>;
 return <DrawingTableRow className="ed-grid-edit" columnWidths={columnWidths} onResizeColumn={onResizeColumn}><td className="ed-lead-td" data-excel-ui=""><span className="muted">新增</span></td><td><DrawingSelect label="状态" value={value.sheetStatus||'⌛️'} disabled={busy||!work.canManage} options={['⌛️','❗❗']} onChange={sheetStatus=>onCommit({sheetStatus:sheetStatus as '⌛️'|'❗❗'})}/></td>
 <td>{text('客户编号','customerCode')}</td><td><DrawingSelect label="画图类型" value={value.drawingType} disabled={busy} options={['',...drawingTypes]} onChange={drawingType=>onCommit({drawingType})}/></td>
 <td>{date('需求发出时间','requestedDate')}</td><td>{text('新款数量','newCount','number')}</td><td>{text('改图数量','revisionCount','number')}</td><td><RequesterPicker value={value.requester} options={work.requesters} disabled={busy} onSelect={requester=>onCommit({requester})}/></td>
 <td>{text('款号','modelNo','text',work.canManage)}</td><td>{text('画图备注','drawingNotes','text',work.canManage)}</td><td><DrawingAssigneePicker label="画图人员" value={value} members={work.assignmentMembers} onRemove={onRemoveAssignee} disabled={busy||!work.canManage} onChange={patch=>onCommit(patch)}/></td>
 <td>{date('截止日期','deadline',work.canManage)}</td><td>{date('完成日期','completedDate',work.canManage)}</td><td><span className="muted">制图中</span></td></DrawingTableRow>;
}

export function EngineeringDrawingPanel({data,initialRecordId='',initialData,sopSummary,onOpenSop,onDirtyChange}:{data:Data;initialRecordId?:string;initialData?:DrawingData;sopSummary?:SopBoardSummary;onOpenSop?:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
 const cache=useQueryClient();
 const [columnWidths,setColumnWidths]=useState(initialColumnWidths);
 const resizeColumn=(index:number,width:number)=>setColumnWidths(previous=>previous.map((value,i)=>i===index?width:value));
 const [work,setWork]=useState<DrawingData>(()=>({...initial,...initialData})),[loading,setLoading]=useState(!initialData),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [search,setSearch]=useState(''),[queue,setQueue]=useState('未完成'),[type,setType]=useState(''),[owner,setOwner]=useState(''),[boardFocus,setBoardFocus]=useState<BoardFocus>(''),[customerFilter,setCustomerFilter]=useState(''),[requesterFilter,setRequesterFilter]=useState(''),[page,setPage]=useState(0);
 const tableSectionRef=useRef<HTMLElement>(null);
 const [detailSelection,setDetailSelection]=useState<{id:string;actor:string}|null>(null);
 const loadedActor=useRef(data.me.id);
 const detail=loadedActor.current===data.me.id&&detailSelection?.actor===data.me.id?work.records.find(row=>row.id===detailSelection.id):undefined;
 const [eventNote,setEventNote]=useState(''),[eventId,setEventId]=useState('');
 const [inline,setInline]=useState<Draft|null>(null),[inlineBaseline,setInlineBaseline]=useState('');
 const savingNew=useRef(false);
 const [activeCell,setActiveCell]=useState<{id:string;key:keyof Draft;value:string}|null>(null),cancelCell=useRef(false);
 const [deleteTarget,setDeleteTarget]=useState<Drawing|null>(null),[deleteReason,setDeleteReason]=useState(''),[deleteError,setDeleteError]=useState(''),deleting=useRef(false);
 const [selectedIds,setSelectedIds]=useState<string[]>([]),[batchDeleteOpen,setBatchDeleteOpen]=useState(false),[batchDeleteReason,setBatchDeleteReason]=useState('误建或重复记录'),[batchDeleteError,setBatchDeleteError]=useState('');
 const [rejectTarget,setRejectTarget]=useState<Drawing|null>(null),[rejectNote,setRejectNote]=useState('');
 const drawingTypes=useMemo(()=>[...new Set([...originalDrawingTypes,...work.records.map(r=>r.drawingType.trim()).filter(Boolean)])],[work.records]);
 const loadSeq=useRef(0),seeded=useRef(!!initialData);
 const inlineDirty=!!inline&&JSON.stringify(inline)!==inlineBaseline,cellDirty=!!activeCell&&String((work.records.find(r=>r.id===activeCell.id) as unknown as Record<string,unknown>|undefined)?.[activeCell.key]??'')!==activeCell.value,hasUnsavedInput=inlineDirty||cellDirty||!!eventNote;
 const quickBlocked=busy||cellDirty||!!eventNote;
 const reload=useCallback(async()=>{const seq=++loadSeq.current;setLoading(true);try{const result=await cache.fetchQuery({...engineeringDataQuery<DrawingData>(data.me.id,'drawing-data'),staleTime:0});if(seq!==loadSeq.current)return;loadedActor.current=data.me.id;setWork({...initial,...result});}finally{if(seq===loadSeq.current)setLoading(false);}},[cache,data.me.id]);
 // Refresh the authorized drawing/SOP index after a confirmed write, including
 // SOP obligations created by that write. A read failure must not retry the write.
 const refreshAfterSave=async(operation='保存')=>{
  const results=await Promise.allSettled([reload(),cache.invalidateQueries({queryKey:engineeringDataQuery(data.me.id,'sop-data').queryKey,exact:true},{throwOnError:true})]);
  const failed=results.find(result=>result.status==='rejected');
  if(failed)setError(operation+'成功，但刷新工程资料失败：'+(failed.reason instanceof Error?failed.reason.message:'请刷新后核对。'));
 };
 useEffect(()=>{if(!seeded.current)void reload().catch(e=>setError(e.message));return()=>{loadSeq.current++;};},[reload]);
 const navigationDirty=hasUnsavedInput||busy;
 useEffect(()=>{onDirtyChange?.(navigationDirty);return()=>onDirtyChange?.(false);},[navigationDirty,onDirtyChange]);
 useEffect(()=>{if(!hasUnsavedInput)return;const leave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};addEventListener('beforeunload',leave);return()=>removeEventListener('beforeunload',leave);},[hasUnsavedInput]);
 useEffect(()=>setPage(0),[search,queue,type,owner,boardFocus,customerFilter,requesterFilter]);
 useEffect(()=>{if(initialRecordId){setSearch(initialRecordId);setQueue('全部');setBoardFocus('');setCustomerFilter('');setRequesterFilter('');}},[initialRecordId]);
 const leave=()=>!hasUnsavedInput||confirm('有尚未保存的修改，是否放弃？');
 const add=()=>{if(busy||!leave())return;setActiveCell(null);const row={...blank(''),drawingType:'',requestedDate:'',requester:''};setInline(row);setInlineBaseline(JSON.stringify(row));setError('');setNotice('');};
 const askDelete=(r:Drawing)=>{if(busy||hasUnsavedInput||!r.canDelete)return;setDeleteTarget(r);setDeleteReason('误建或重复记录');setDeleteError('');};
 const deleteRow=async()=>{
  if(!deleteTarget||busy||deleting.current||!deleteReason.trim())return;
  const target=deleteTarget;deleting.current=true;setBusy(true);setDeleteError('');setError('');setNotice('');
  try{
   const result=await request('drawing-delete',{id:target.id,version:target.version,reason:deleteReason.trim()});
   if(result.deleted!==true||result.id!==target.id)throw new Error('删除结果无法核对，请刷新后检查该行。');
   const remove=(value:DrawingData)=>({...value,records:value.records.filter(r=>r.id!==target.id)});
   setWork(remove);cache.setQueryData<DrawingData>(engineeringDataQuery(data.me.id,'drawing-data').queryKey,value=>value?remove(value):value);
   setDeleteTarget(null);setActiveCell(null);setNotice('记录已删除，操作记录已保留。');await refreshAfterSave('删除');
  }catch(e){setDeleteError((e as Error).message);}finally{deleting.current=false;setBusy(false);}
 };
 const inlineChange=(patch:Partial<Draft>)=>setInline(value=>value?{...value,...patch}:value);
 const saveInline=async(patch:Partial<Draft>={})=>{if(!inline||busy||savingNew.current)return;const row={...inline,...patch};setInline(row);if(!['customerCode','drawingType','requestedDate','newCount','revisionCount','requester','modelNo','drawingNotes','assignee','deadline','completedDate'].some(k=>String(row[k as keyof Draft]??'').trim())&&row.sheetStatus!=='❗❗')return;savingNew.current=true;setBusy(true);setError('');setNotice('');try{await request('drawing-save',{...row,tableEntry:true});setInline(null);setInlineBaseline('');setNotice('已自动保存。');try{await refreshAfterSave();}catch(e){setError('保存成功，但刷新失败：'+(e as Error).message);}}catch(e){setError((e as Error).message+'；该行输入已保留。');}finally{savingNew.current=false;setBusy(false);}};
 const openCell=(r:Drawing,key:keyof Draft)=>{if(busy||!leave())return;setInline(null);setInlineBaseline('');cancelCell.current=false;setActiveCell({id:r.id,key,value:String((r as unknown as Record<string,unknown>)[key]??'')});setError('');setNotice('');};
 const applySavedRecord=(saved?:Drawing,invalidateSop=true)=>{
  if(!saved?.id)return false;
  const patch=(value:DrawingData)=>{
   const idx=value.records.findIndex(item=>item.id===saved.id);
   const existing=idx>=0?value.records[idx]:undefined;
   const merged:Drawing=existing
    ?{...existing,...saved,canEdit:saved.canEdit??existing.canEdit,canManage:saved.canManage??existing.canManage,canApprove:saved.canApprove??existing.canApprove,canDelete:saved.canDelete??existing.canDelete}
    :{...saved,canEdit:saved.canEdit??value.canManage,canManage:saved.canManage??value.canManage,canApprove:saved.canApprove??value.canApprove,canDelete:saved.canDelete??value.canToggleApproval};
   const nextRecords=idx>=0?value.records.map((item,i)=>i===idx?merged:item):[merged,...value.records];
   return {...value,records:nextRecords};
  };
  setWork(patch);
  cache.setQueryData<DrawingData>(engineeringDataQuery(data.me.id,'drawing-data').queryKey,value=>value?patch(value):value);
  if(invalidateSop)void cache.invalidateQueries({queryKey:engineeringDataQuery(data.me.id,'sop-data').queryKey,exact:true,refetchType:'none'});
  return true;
 };
 const saveCell=async(r:Drawing,key:keyof Draft,value:string)=>{if(cancelCell.current)return;const before=String((r as unknown as Record<string,unknown>)[key]??'');if(value===before){setActiveCell(null);return;}const field=key==='newCount'||key==='revisionCount'?(value===''?null:Number(value)):value;setBusy(true);setError('');setNotice('');try{const res=await request('drawing-save',{id:r.id,version:r.version,[key]:field});setActiveCell(null);setNotice('该项已保存。');if(!applySavedRecord(res.record))await refreshAfterSave();}catch(e){setError((e as Error).message+'；输入已保留。');}finally{setBusy(false);}};
 const toggleApproval=async(r:Drawing,checked:boolean,nextSheetStatus?:'⌛️'|'❗❗')=>{if(busy||!leave())return;setInline(null);setInlineBaseline('');setBusy(true);setError('');setNotice('');try{const res=await request('drawing-approval-toggle',{id:r.id,version:r.version,checked,...(nextSheetStatus?{sheetStatus:nextSheetStatus}:{})});setNotice(checked?'审批已确认。':'审批确认已取消。');if(!applySavedRecord(res.record))await refreshAfterSave();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const validateBeforeSubmitOrApprove=(r:Drawing,actionLabel:string)=>{
  const missing:string[]=[];
  if(!r.modelNo?.trim())missing.push('款号');
  if(!selectedPeople(r).length)missing.push('画图人员');
  if(!r.completedDate?.trim())missing.push('完成日期');
  if(missing.length)return `${actionLabel}前请先填写：${missing.join('、')}。`;
  if(r.deadline&&r.requestedDate&&r.deadline<r.requestedDate)return '截止日期不能早于需求发出时间，请先修正日期。';
  if(r.completedDate&&r.requestedDate&&r.completedDate<r.requestedDate)return '完成日期不能早于需求发出时间，请先修正日期。';
  if(r.deliveredDate&&r.completedDate&&r.deliveredDate<r.completedDate)return '交接日期不能早于完成日期，请先修正日期。';
  if(work.events.some(e=>e.recordId===r.id&&(e.status==='pending'||e.status==='待核对')))return `存在未核对的邮件变更，请先在页面底部核对后再${actionLabel}。`;
  return '';
 };
 const submitForReview=async(r:Drawing)=>{
  if(busy||!leave())return;
  const issue=validateBeforeSubmitOrApprove(r,'提交审核');
  if(issue){setError(issue);return;}
  setInline(null);setInlineBaseline('');setBusy(true);setError('');setNotice('');
  try{const res=await request('drawing-save',{id:r.id,version:r.version,status:'待审核'});setNotice('已提交审核，等待审批确认。');if(!applySavedRecord(res.record))await refreshAfterSave('提交审核');}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const reviewRow=async(r:Drawing,approval:'通过'|'退回',note:string)=>{
  if(busy||!leave()||!note.trim())return;
  if(approval==='通过'){
   const issue=validateBeforeSubmitOrApprove(r,'审批通过');
   if(issue){setError(issue);return;}
  }
  setInline(null);setInlineBaseline('');setBusy(true);setError('');setNotice('');
  try{
   const res=await request('drawing-review',{id:r.id,version:r.version,approval,note:note.trim()});
   setRejectTarget(null);setRejectNote('');
   setNotice(approval==='通过'?'审图已通过，任务已完成。':'已退回画图组修改。');
   if(!applySavedRecord(res.record))await refreshAfterSave(approval==='通过'?'审图通过':'审图退回');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const mutate=async(action:string,body:unknown,message:string)=>{setBusy(true);setError('');setNotice('');try{await request(action,body);setNotice(message);try{await refreshAfterSave();}catch(e){setError('操作已保存，但刷新失败：'+(e as Error).message);}return true;}catch(e){setError((e as Error).message+'；当前输入已保留。');return false;}finally{setBusy(false);}};
 const pendingEvents=work.events.filter(e=>e.status==='pending'||e.status==='待核对');
 const today=boardToday();
 const baseRows=useMemo(()=>work.records.filter(r=>(!search||[r.id,r.customerCode,r.requester,r.modelNo,r.requirement,r.drawingNotes,r.assignee].join(' ').toLowerCase().includes(search.toLowerCase()))&&(!type||r.drawingType===type)&&(!owner||selectedPeople(r).some(p=>p.name===owner))&&(!customerFilter||(r.customerCode||'').trim()===customerFilter)&&(!requesterFilter||(r.requester||'').trim()===requesterFilter)&&matchesBoardFocus(r,boardFocus,today)&&(queue==='全部'||queue==='✅已完成'&&sheetStatus(r)===queue||unfinished(r)&&(queue==='未完成'||sheetStatus(r)===queue))).sort((a,b)=>b.requestedDate.localeCompare(a.requestedDate)||b.updatedAt.localeCompare(a.updatedAt)),[work.records,search,type,owner,customerFilter,requesterFilter,boardFocus,today,queue]);
 const hasActiveBoardFilter=Boolean(boardFocus||customerFilter||requesterFilter||type||owner||search);
 const clearFilters=()=>{setBoardFocus('');setCustomerFilter('');setRequesterFilter('');setType('');setOwner('');setSearch('');setQueue('未完成');};
 const applyBoardFilter=(f:BoardFilterJump)=>{
  setQueue(f.queue??'未完成');
  setBoardFocus(f.boardFocus??'');
  setOwner(f.owner??'');
  setType(f.type??'');
  setCustomerFilter(f.customerFilter??'');
  setRequesterFilter(f.requesterFilter??'');
  setSearch(f.search??'');
  setTimeout(()=>tableSectionRef.current?.scrollIntoView({behavior:'smooth',block:'start'}),0);
 };
 const columnModel=useExcelColumnFilters(baseRows,r=>['',sheetStatus(r),r.customerCode||'',r.drawingType,r.requestedDate||'',r.newCount,r.revisionCount,r.requester||'',r.modelNo||'',r.drawingNotes||'',r.assignee||'',r.deadline||'',r.completedDate||'',r.approval==='通过'?'✅':'□']);
 const rows=columnModel.rows;
 useEffect(()=>setPage(0),[columnModel.filters]);
 useEffect(()=>{const valid=new Set(work.records.map(r=>r.id));setSelectedIds(prev=>prev.every(id=>valid.has(id))?prev:prev.filter(id=>valid.has(id)));},[work.records]);
 const pages=Math.max(1,Math.ceil(rows.length/50)),visible=rows.slice(Math.min(page,pages-1)*50,(Math.min(page,pages-1)+1)*50);
 const selectedSet=useMemo(()=>new Set(selectedIds),[selectedIds]);
 const selectedRows=useMemo(()=>work.records.filter(r=>selectedSet.has(r.id)),[work.records,selectedSet]);
 const visibleIds=useMemo(()=>visible.map(r=>r.id),[visible]);
 const allVisibleSelected=visibleIds.length>0&&visibleIds.every(id=>selectedSet.has(id));
 const toggleSelect=(id:string)=>setSelectedIds(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id]);
 const toggleSelectVisible=()=>setSelectedIds(prev=>allVisibleSelected?prev.filter(id=>!visibleIds.includes(id)):[...new Set([...prev,...visibleIds])]);
 const canBatchManage=selectedRows.length>0&&selectedRows.some(r=>r.canManage);
 const deletableSelected=selectedRows.filter(r=>r.canDelete);
 const batchPatch=async(label:string,patch:Partial<Draft>)=>{
  const targets=selectedRows.filter(r=>r.canManage);
  if(!targets.length||busy||!leave())return;
  setBusy(true);setError('');setNotice('');
  let ok=0;const failed:string[]=[];
  try{
   for(const r of targets){
    try{await request('drawing-save',{id:r.id,version:r.version,...patch});ok++;}
    catch(e){failed.push(`${r.customerCode||r.modelNo||r.id}：${(e as Error).message}`);}
   }
   await refreshAfterSave(label);
   if(failed.length){setError(`${label}：成功 ${ok} 条，失败 ${failed.length} 条（${failed.slice(0,2).join('；')}）。`);}
   else{setSelectedIds([]);setNotice(`${label}已完成，共更新 ${ok} 条记录。`);}
  }finally{setBusy(false);}
 };
 const batchDelete=async()=>{
  if(!deletableSelected.length||busy||deleting.current||!batchDeleteReason.trim())return;
  deleting.current=true;setBusy(true);setBatchDeleteError('');setError('');setNotice('');
  let ok=0;const failed:string[]=[];const removed=new Set<string>();
  try{
   for(const target of deletableSelected){
    try{
     const result=await request('drawing-delete',{id:target.id,version:target.version,reason:batchDeleteReason.trim()});
     if(result.deleted!==true||result.id!==target.id)throw new Error('删除结果无法核对');
     ok++;removed.add(target.id);
    }catch(e){failed.push(`${target.customerCode||target.modelNo||target.id}：${(e as Error).message}`);}
   }
   if(removed.size){
    const prune=(value:DrawingData)=>({...value,records:value.records.filter(r=>!removed.has(r.id))});
    setWork(prune);cache.setQueryData<DrawingData>(engineeringDataQuery(data.me.id,'drawing-data').queryKey,value=>value?prune(value):value);
   }
   setBatchDeleteOpen(false);
   setSelectedIds(prev=>prev.filter(id=>!removed.has(id)));
   await refreshAfterSave('批量删除');
   if(failed.length)setError(`批量删除：已删除 ${ok} 条，失败 ${failed.length} 条（${failed.slice(0,2).join('；')}）。`);
   else setNotice(`已删除 ${ok} 条记录，原内容及操作记录均已保留。`);
  }catch(e){setBatchDeleteError((e as Error).message);}finally{deleting.current=false;setBusy(false);}
 };
 const batchAssigneeOptions=useMemo(()=>{
  const names=work.assignmentMembers?work.assignmentMembers.map(p=>p.name):drawingPeople;
  return [...new Set(names.filter(Boolean))];
 },[work.assignmentMembers]);
 const exportRows=()=>{const cell=(v:unknown)=>{let text=String(v??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};const values=rows.map(r=>[sheetStatus(r),r.customerCode,r.drawingType,originalDate(r.requestedDate),r.newCount??'',r.revisionCount??'',r.requester,r.modelNo,r.drawingNotes,r.assignee,originalDate(r.deadline),originalDate(r.completedDate),r.approval==='通过'?'✅':'□']);const url=URL.createObjectURL(new Blob(['\uFEFF'+[originalHeaders,...values].map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='工程画图跟进-'+day()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const saveQuick=async(r:Drawing,patch:Partial<Draft>)=>{if(busy||Object.entries(patch).every(([key,value])=>(r as unknown as Record<string,unknown>)[key]===value)||!leave())return;setInline(null);setInlineBaseline('');setBusy(true);setError('');setNotice('');try{const res=await request('drawing-save',{id:r.id,version:r.version,...patch});setNotice('该项已保存。');if(!applySavedRecord(res.record))await refreshAfterSave();else if(patch.assignees?.some(p=>!p.id))void reload().catch(()=>{});}catch(e){setError((e as Error).message+'；未修改该项。');}finally{setBusy(false);}};
 const quickDate=(r:Drawing,key:'requestedDate'|'deadline'|'completedDate',label:string,allowed:boolean)=>allowed?<DrawingDatePicker label={`${label} ${r.customerCode||r.id}`} value={r[key]} disabled={quickBlocked} onChange={date=>void saveQuick(r,{[key]:date})}/>:originalDate(r[key])||'—';
 const removeAssignee:RemoveAssignee=async person=>{await request('drawing-person-delete',{id:person.id,version:person.version||1});const remove=(value:DrawingData)=>({...value,assignmentMembers:value.assignmentMembers?.filter(p=>p.id!==person.id)});setWork(remove);cache.setQueryData<DrawingData>(engineeringDataQuery(data.me.id,'drawing-data').queryKey,value=>value?remove(value):value);};
 const quickPerson=(r:Drawing)=>r.canManage?<DrawingAssigneePicker label={`画图人员 ${r.customerCode||r.id}`} value={r} members={work.assignmentMembers} onRemove={removeAssignee} disabled={quickBlocked} onChange={patch=>void saveQuick(r,patch)}/>:selectedPeople(r).length?<AssigneeTags people={selectedPeople(r)}/>: '待分配';
 const quickType=(r:Drawing)=>r.canEdit||r.canManage?<DrawingSelect label={`画图类型 ${r.customerCode||r.id}`} value={r.drawingType} disabled={quickBlocked} options={[...new Set(['',...drawingTypes,r.drawingType])]} onChange={drawingType=>void saveQuick(r,{drawingType})}/>:r.drawingType;
 const quickStatus=(r:Drawing)=>r.canManage?<DrawingSelect label={`状态 ${r.customerCode||r.id}`} value={sheetStatus(r)} disabled={quickBlocked||r.approval==='通过'&&!work.canToggleApproval} options={['⌛️','❗❗',{value:'✅已完成',disabled:!work.canToggleApproval}]} onChange={value=>{const next=value as '⌛️'|'❗❗'|'✅已完成';if(next==='✅已完成')void toggleApproval(r,true);else if(r.approval==='通过')void toggleApproval(r,false,next);else void saveQuick(r,{sheetStatus:next});}}/>:<span className={'ed-status '+(r.approval==='通过'?'done':'')}>{sheetStatus(r)}</span>;
 const textCell=(r:Drawing,key:'customerCode'|'newCount'|'revisionCount'|'requester'|'modelNo'|'drawingNotes',label:string,allowed:boolean)=>{
  const raw=r[key],display=raw===null||raw===''?'—':String(raw),editing=activeCell?.id===r.id&&activeCell.key===key;
  if(!allowed)return display;
  if(editing){const common={autoFocus:true,'aria-label':`${label} ${r.customerCode||r.id}`,value:activeCell.value,disabled:busy,onChange:(e:ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setActiveCell({...activeCell,value:e.target.value}),onBlur:()=>void saveCell(r,key,activeCell.value),onKeyDown:(e:KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>{if(e.key==='Escape'){e.preventDefault();cancelCell.current=true;setActiveCell(null);}else if(e.key==='Enter'&&key!=='drawingNotes'){e.preventDefault();e.currentTarget.blur();}}};return key==='drawingNotes'?<textarea className="ed-cell-editor" {...common}/>:<input className="ed-cell-editor" type={key==='newCount'||key==='revisionCount'?'number':'text'} min={key==='newCount'||key==='revisionCount'?'0':undefined} step={key==='newCount'||key==='revisionCount'?'1':undefined} {...common}/>;}
  return <button type="button" className="ed-cell-text" aria-label={`编辑${label} ${r.customerCode||r.id}`} disabled={quickBlocked} onClick={()=>openCell(r,key)}>{display}</button>;
 };
 const leadCell=(r:Drawing)=><div className="ed-lead-cell" data-excel-ui="">
  <input type="checkbox" aria-label={`选择画图记录 ${r.customerCode||r.modelNo||r.id}`} checked={selectedSet.has(r.id)} disabled={busy||hasUnsavedInput} onChange={()=>toggleSelect(r.id)}/>
 </div>;
 const approvalCell=(r:Drawing)=>{
  if(r.approval==='通过'){
   return <div className="ed-approval-cell">
    <span className="pill green">✅ 已通过</span>
    {work.canToggleApproval&&!['已交接','已取消'].includes(r.status)&&<button type="button" className="ed-approval-link" disabled={quickBlocked} onClick={()=>void toggleApproval(r,false)}>撤销</button>}
   </div>;
  }
  if(['已交接','已取消'].includes(r.status)){
   return <span className="pill">{r.status}</span>;
  }
  if(r.status==='待审核'){
   if(work.canApprove){
    return <div className="ed-approval-cell">
     <Button type="button" size="sm" disabled={quickBlocked} onClick={()=>void reviewRow(r,'通过','审图通过')}>通过</Button>
     <Button type="button" size="sm" variant="outline" disabled={quickBlocked} onClick={()=>{setRejectTarget(r);setRejectNote('');}}>退回</Button>
    </div>;
   }
   return <span className="pill blue">待审核</span>;
  }
  if(r.approval==='退回'){
   return <div className="ed-approval-cell">
    <span className="pill red" title={r.approvalNote||'已退回修改'}>已退回</span>
    {r.canManage&&<Button type="button" size="sm" variant="outline" disabled={quickBlocked} onClick={()=>void submitForReview(r)}>重提审核</Button>}
   </div>;
  }
  if(r.canManage){
   return <div className="ed-approval-cell">
    <Button type="button" size="sm" variant="outline" disabled={quickBlocked} onClick={()=>void submitForReview(r)}>提交审核</Button>
   </div>;
  }
  return <span className="pill">{selectedPeople(r).length?'制图中':'待分配'}</span>;
 };
 const customerCell=(r:Drawing)=>textCell(r,'customerCode','客户编号',!!r.canManage||!!r.canEdit);
 return <div className="engineering-drawings">
  <Dialog open={!!detail} onOpenChange={open=>{if(!open)setDetailSelection(null);}}><DialogContent className="dialog-scroll sm:max-w-[950px] ed-record-detail"><DialogHeader><DialogTitle>画图记录详情 · {detail?.customerCode||'未填客户编号'} · {detail?.modelNo||'款号待填'}</DialogTitle><DialogDescription>完整查看当前授权画图需求、执行情况、审批和原始来源。</DialogDescription></DialogHeader>{detail&&<DrawingReadOnlyDetails record={detail}/>}<Button type="button" variant="outline" onClick={()=>setDetailSelection(null)}>关闭详情</Button></DialogContent></Dialog>
  <AlertDialog open={!!deleteTarget} onOpenChange={open=>{if(!open&&!busy)setDeleteTarget(null);}}><AlertDialogContent onEscapeKeyDown={e=>{if(busy)e.preventDefault();}}><AlertDialogHeader><AlertDialogTitle>删除这条画图记录？</AlertDialogTitle><AlertDialogDescription>删除后将从跟进表和看板移除，原内容及操作记录保留。请核对以下信息。</AlertDialogDescription></AlertDialogHeader>{deleteTarget&&<dl className="ed-delete-summary">{[['客户编号',deleteTarget.customerCode],['需求发出时间',originalDate(deleteTarget.requestedDate)],['画图类型',deleteTarget.drawingType],['需求者',deleteTarget.requester],['款号',deleteTarget.modelNo],['画图备注',deleteTarget.drawingNotes]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'未填写'}</dd></div>)}</dl>}<label className="ed-delete-reason">删除原因<input aria-label="删除原因" value={deleteReason} maxLength={1000} disabled={busy} onChange={e=>setDeleteReason(e.target.value)}/></label>{deleteError&&<p role="alert" className="error">{deleteError}</p>}<AlertDialogFooter><AlertDialogCancel disabled={busy}>取消</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy||!deleteReason.trim()} onClick={e=>{e.preventDefault();void deleteRow();}}>{busy?'正在删除…':'确认删除'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  <AlertDialog open={batchDeleteOpen} onOpenChange={open=>{if(!open&&!busy)setBatchDeleteOpen(false);}}>
   <AlertDialogContent onEscapeKeyDown={e=>{if(busy)e.preventDefault();}}>
    <AlertDialogHeader>
     <AlertDialogTitle>批量删除已选的 {deletableSelected.length} 条画图记录？</AlertDialogTitle>
     <AlertDialogDescription>删除后将从跟进表和看板移除，原内容与操作审计记录均会保留。请确认以下待删条目并填写原因。</AlertDialogDescription>
    </AlertDialogHeader>
    <ul className="ed-batch-delete-list">{deletableSelected.slice(0,8).map(r=><li key={r.id}><strong>{r.customerCode||'未填客户编号'}</strong> · {r.drawingType||'未填类型'} · {r.modelNo||r.drawingNotes||'无款号'}</li>)}{deletableSelected.length>8&&<li className="muted">… 以及其余 {deletableSelected.length-8} 条记录</li>}</ul>
    <label className="ed-delete-reason">删除原因<input aria-label="批量删除原因" value={batchDeleteReason} maxLength={1000} disabled={busy} onChange={e=>setBatchDeleteReason(e.target.value)}/></label>
    {batchDeleteError&&<p role="alert" className="error">{batchDeleteError}</p>}
    <AlertDialogFooter>
     <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
     <AlertDialogAction variant="destructive" disabled={busy||!batchDeleteReason.trim()||!deletableSelected.length} onClick={e=>{e.preventDefault();void batchDelete();}}>{busy?'正在删除…':`确认删除 ${deletableSelected.length} 条`}</AlertDialogAction>
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
  <AlertDialog open={!!rejectTarget} onOpenChange={open=>{if(!open&&!busy)setRejectTarget(null);}}>
   <AlertDialogContent className="bg-[var(--surface)] border-[var(--border)] rounded-[var(--r-xl)] shadow-[var(--sh-lg)] sm:max-w-[460px]" onEscapeKeyDown={e=>{if(busy)e.preventDefault();}}>
    <AlertDialogHeader>
     <AlertDialogTitle>退回画图修改</AlertDialogTitle>
     <AlertDialogDescription>{rejectTarget?.customerCode||'未填客户编号'} · {rejectTarget?.modelNo||'未填款号'}，请说明需要修改的地方，退回后画图组修改完成可重新提交审核。</AlertDialogDescription>
    </AlertDialogHeader>
    <label className="ed-delete-reason">退回原因<textarea aria-label="退回原因" rows={3} maxLength={6000} disabled={busy} value={rejectNote} placeholder="请填写具体修改意见…" onChange={e=>setRejectNote(e.target.value)}/></label>
    <AlertDialogFooter>
     <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
     <AlertDialogAction variant="destructive" disabled={busy||!rejectNote.trim()||!rejectTarget} onClick={e=>{e.preventDefault();if(rejectTarget)void reviewRow(rejectTarget,'退回',rejectNote);}}>{busy?'正在退回…':'确认退回'}</AlertDialogAction>
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
  <AlertDialog open={!!error} onOpenChange={open=>{if(!open)setError('');}}>
   <AlertDialogContent className="bg-[var(--surface)] border-[var(--border)] rounded-[var(--r-xl)] shadow-[var(--sh-lg)] sm:max-w-[440px]">
    <AlertDialogHeader>
     <div className="flex items-start gap-3.5 text-left">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full" style={{background:'var(--danger-bg)',color:'var(--danger)'}}>
       <AlertTriangle className="size-5" aria-hidden="true"/>
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
       <AlertDialogTitle className="text-[16px] font-semibold text-[var(--text)]">无法完成当前操作</AlertDialogTitle>
       <AlertDialogDescription className="text-[13px] leading-relaxed text-[var(--text-2)] whitespace-pre-line">{error}</AlertDialogDescription>
      </div>
     </div>
    </AlertDialogHeader>
    <AlertDialogFooter className="pt-2">
     <AlertDialogAction onClick={()=>setError('')}>知道了</AlertDialogAction>
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
  <EngineeringDrawingBoards userId={data.me.id} records={work.records} sopSummary={sopSummary} onApplyFilter={applyBoardFilter} onOpenSop={onOpenSop}/>
  <section ref={tableSectionRef} className="panel">
   <div className="ed-table-headbar">
    <div><h2>工程画图跟进表</h2><p>点击上方看板任意维度即可联动筛选并定位到下方跟进表，单元格点击即改并自动保存。</p></div>
    <div className="ed-actions">
     <Button variant="outline" size="sm" onClick={()=>reload().catch(e=>setError(e.message))} disabled={loading||busy}><RefreshCw size={15}/>刷新</Button>
     <Button variant="outline" size="sm" onClick={exportRows} disabled={!rows.length}><Download size={15}/>导出当前列表</Button>
     <Button size="sm" onClick={add} disabled={!work.canCreate||busy}><Plus size={15}/>新增空行</Button>
    </div>
   </div>
   {notice&&<div role="status" className="success notice" style={{margin:'12px 18px 0'}}>{notice}</div>}
   <div className="ed-toolbar">
    {(boardFocus||customerFilter||requesterFilter)&&<div className="ed-active-chips" aria-label="当前看板筛选">
     {boardFocus&&<button type="button" className="ed-chip" onClick={()=>setBoardFocus('')}><span>看板：{boardFocusLabel(boardFocus)}</span><X size={13}/></button>}
     {customerFilter&&<button type="button" className="ed-chip" onClick={()=>setCustomerFilter('')}><span>客户：{customerFilter}</span><X size={13}/></button>}
     {requesterFilter&&<button type="button" className="ed-chip" onClick={()=>setRequesterFilter('')}><span>需求者：{requesterFilter}</span><X size={13}/></button>}
     {hasActiveBoardFilter&&<button type="button" className="ed-chip-clear" onClick={clearFilters}>重置全部筛选</button>}
    </div>}
    <div className="ed-filters"><input aria-label="搜索画图需求" value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索客户、款号、需求者、备注"/><DrawingSelect toolbar label="记录范围筛选" value={queue} onChange={next=>{setQueue(next);setBoardFocus('');}} options={[{value:'未完成',label:'⌛️ 未完成'},{value:'❗❗',label:'❗❗ 需处理'},{value:'✅已完成',label:'✅ 已完成'},{value:'全部',label:'全部记录'}]}/><DrawingSelect toolbar label="画图类型筛选" value={type} onChange={setType} options={[{value:'',label:'全部画图类型'},...drawingTypes]}/><DrawingSelect toolbar label="画图人员筛选" value={owner} onChange={setOwner} options={[{value:'',label:'全部画图人员'},...[...new Set(work.records.flatMap(r=>selectedPeople(r).map(p=>p.name)).filter(Boolean))].sort()]}/></div>
    {selectedRows.length>0&&<div className="ed-batch-bar" role="region" aria-label="批量操作栏">
     <span className="ed-batch-count">已选 <strong>{selectedRows.length}</strong> 条</span>
     {canBatchManage&&<>
      <Button type="button" variant="outline" size="sm" disabled={busy||hasUnsavedInput} onClick={()=>void batchPatch('批量设为 ⌛️',{sheetStatus:'⌛️'})}>设为 ⌛️</Button>
      <Button type="button" variant="outline" size="sm" disabled={busy||hasUnsavedInput} onClick={()=>void batchPatch('批量设为 ❗❗',{sheetStatus:'❗❗'})}>设为 ❗❗</Button>
      <DrawingSelect toolbar label="批量指派画图人员" value="" display="批量指派人员…" disabled={busy||hasUnsavedInput} options={[{value:'',label:'选择画图人员'},...batchAssigneeOptions]} onChange={name=>{if(!name)return;const match=work.assignmentMembers?.find(m=>m.name===name);const patch=work.assignmentMembers?assignmentPatch([match||{id:'',name}]):{assignee:name,assigneeId:''};void batchPatch(`批量指派给 ${name}`,patch);}}/>
     </>}
     {deletableSelected.length>0&&<Button type="button" variant="destructive" size="sm" disabled={busy||hasUnsavedInput} onClick={()=>{setBatchDeleteReason('误建或重复记录');setBatchDeleteError('');setBatchDeleteOpen(true);}}><Trash2 size={14}/>批量删除 ({deletableSelected.length})</Button>}
     <button type="button" className="ed-chip-clear" disabled={busy} onClick={()=>setSelectedIds([])}>取消选择</button>
    </div>}
   </div>
   <div className="ed-table-wrap"><ExcelTable className="ed-table" filterModel={columnModel} style={{width:leadingColumnWidth+columnWidths.reduce((sum,width)=>sum+width,0),'--ed-lead-column':`${leadingColumnWidth}px`,'--ed-status-column':`${columnWidths[0]}px`} as CSSProperties}><colgroup><col style={{width:leadingColumnWidth}}/>{columnWidths.map((width,i)=><col key={originalHeaders[i]} style={{width}}/>)}</colgroup><thead><tr><th data-excel-no-filter="" className="ed-lead-th"><div className="ed-lead-cell" data-excel-ui=""><input type="checkbox" aria-label="全选当前页画图记录" checked={allVisibleSelected} disabled={!visibleIds.length||busy||hasUnsavedInput} onChange={toggleSelectVisible}/></div></th>{originalHeaders.map((h,i)=><th key={h} data-excel-no-filter={i===originalHeaders.length-1?'':undefined}>{h}{i<originalHeaders.length-1&&<DrawingColumnResize label={h} width={columnWidths[i]} defaultWidth={initialColumnWidths[i]} onResize={width=>resizeColumn(i,width)}/>}</th>)}</tr></thead><tbody onClick={e=>{const target=e.target as HTMLElement;if(target.closest('.ed-lead-td'))return;if(!target.matches('td,.ed-assignee-cell'))return;const cell=target.closest('td');if(!cell)return;const control=cell.querySelector<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)');if(!control)return;if(control instanceof HTMLSelectElement||control instanceof HTMLInputElement&&control.type==='date')control.showPicker?.();else control.click();}}>
    {inline&&<DrawingGridEditor columnWidths={columnWidths} onResizeColumn={resizeColumn} value={inline} work={work} drawingTypes={drawingTypes} busy={busy} onChange={inlineChange} onRemoveAssignee={removeAssignee} onCommit={patch=>void saveInline(patch)}/>}
    {visible.filter(r=>r.id!==inline?.id).map(r=><DrawingTableRow columnWidths={columnWidths} onResizeColumn={resizeColumn} key={r.id} className={(sheetStatus(r)==='❗❗'?'ed-overdue':'')+(selectedSet.has(r.id)?' ed-row-selected':'')}><td className="ed-lead-td" data-excel-ui="">{leadCell(r)}</td><td>{quickStatus(r)}</td><td>{customerCell(r)}</td><td>{quickType(r)}</td><td>{quickDate(r,'requestedDate','需求发出时间',!!r.canEdit||!!r.canManage)}</td><td>{textCell(r,'newCount','新款数量',!!r.canEdit||!!r.canManage)}</td><td>{textCell(r,'revisionCount','改图数量',!!r.canEdit||!!r.canManage)}</td><td>{r.canEdit||r.canManage?<RequesterPicker value={r.requester} options={work.requesters} disabled={quickBlocked} onSelect={name=>void saveQuick(r,{requester:name})}/>:r.requester||'—'}</td><td className="ed-wrap">{textCell(r,'modelNo','款号',!!r.canManage)}</td><td className="ed-wrap">{textCell(r,'drawingNotes','画图备注',!!r.canManage)}</td><td>{quickPerson(r)}</td><td>{quickDate(r,'deadline','截止日期',!!r.canManage)}</td><td>{quickDate(r,'completedDate','完成日期',!!r.canManage)}</td><td className="ed-approval-td" data-excel-ui="">{approvalCell(r)}</td></DrawingTableRow>)}
   </tbody></ExcelTable>{!visible.length&&!inline&&<div className="ed-empty">{loading?'正在读取跟进表…':work.records.length?'没有符合筛选条件的需求。':'暂无画图需求。'}</div>}</div>
   <div className="ed-pagination"><span>共 {rows.length} 条 · 第 {Math.min(page,pages-1)+1} / {pages} 页</span><div><Button variant="outline" size="sm" disabled={page===0} onClick={()=>setPage(p=>p-1)}>上一页</Button><Button variant="outline" size="sm" disabled={page>=pages-1} onClick={()=>setPage(p=>p+1)}>下一页</Button></div></div>
  </section>
  {(work.canManage||pendingEvents.length>0)&&<section className="panel ed-email"><h3>邮件变更待核对 <span>{pendingEvents.length}</span></h3><p>邮件后续补充先保留为变更建议。核对后在画图跟进表中填写已确认的内容。</p>{!pendingEvents.length?<p className="muted">暂无待核对邮件变更。</p>:pendingEvents.map(event=><details key={event.id}><summary>{event.subject||event.messageId||event.id}</summary><p>{event.sender} · {dateTime(event.receivedAt||event.createdAt||'')}</p><pre>{JSON.stringify(event.proposal||event.request||event,null,2)}</pre>{work.canManage&&<><Field label="邮件核对说明"><textarea value={eventId===event.id?eventNote:''} onChange={e=>{setEventId(event.id);setEventNote(e.target.value);}}/></Field><div className="ed-actions">{['accepted','rejected'].map(decision=><Button key={decision} variant="outline" disabled={busy||inlineDirty||cellDirty||eventId!==event.id||!eventNote.trim()} onClick={async()=>{const r=work.records.find(r=>r.id===event.recordId);if(!r){setError('请先确认这封邮件关联的需求。');return;}if(inlineDirty||cellDirty){setError('请先保存当前需求的修改，再核对邮件。');return;}if(await mutate('drawing-event-review',{eventId:event.id,recordId:r.id,version:r.version,decision,note:eventNote},'邮件核对结果已记录。')){setEventNote('');setEventId('');}}}>{decision==='accepted'?'已核对，保留建议':'不采纳，记录原因'}</Button>)}</div></>}</details>)}</section>}
 </div>;
}
