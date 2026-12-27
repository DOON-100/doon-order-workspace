'use client';

import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ComponentProps,type Ref} from 'react';
import {createPortal} from 'react-dom';
import {ChevronDown,Filter} from 'lucide-react';
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconClose,
  IconColumns,
  IconCopy,
  IconEyeOff,
  IconPalette,
  IconPin,
  IconPinOff,
  IconPlus,
  IconReset,
  IconRows,
  IconSortAsc,
  IconSortDesc,
  IconTrash,
  IconWrap,
} from './excel-table-icons';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Popover,PopoverTrigger} from '@/components/ui/popover';
import {normalizeExcelValue,compileExcelFilters,excelConditionError,describeExcelFilter,type ExcelColumnFilter,type ExcelCondition,type ExcelFilters} from '@/lib/excel-filters';
import {
  compareExcelValues,
  copyPlainText,
  DEFAULT_EXCEL_PREFS,
  EXCEL_COND_OPS,
  EXCEL_FREEZE_LIMIT,
  EXCEL_MARK_COLORS,
  EXCEL_MARK_LABELS,
  EXCEL_RULE_LIMIT,
  isDefaultExcelPrefs,
  loadExcelPrefs,
  makeExcelPrefsKey,
  makeRowMarkKey,
  matchExcelCondRule,
  saveExcelPrefs,
  summarizeSelectedTexts,
  toTsvLine,
  type ExcelAlign,
  type ExcelCondOp,
  type ExcelCondRule,
  type ExcelMarkColor,
  type ExcelTablePrefs,
  type ExcelTableStyle,
} from './excel-table-prefs';
import {followOuterScroll,positionFrozenColumns} from './excel-table-scroll';
import './styles/excel-table.css';

export {normalizeExcelValue,matchesExcelFilters} from '@/lib/excel-filters';
export type {ExcelColumnFilter,ExcelCondition,ExcelFilters} from '@/lib/excel-filters';
export type ExcelSortState={column:number;dir:'asc'|'desc'}|null;
type LoadColumnValues=(column:number,signal:AbortSignal)=>Promise<string[]>;
export type ExcelFilterModel<T=unknown>={
  rows:T[];
  total:number;
  filters:ExcelFilters;
  setFilter:(column:number,values:ExcelColumnFilter|null)=>void;
  clearFilters:()=>void;
  values:(column:number)=>string[];
  sort?:{value:ExcelSortState;set:(value:ExcelSortState)=>void};
};
export type PagedExcelFilterModel<T=unknown>=Omit<ExcelFilterModel<T>,'values'>&{
  filteredCount:number;
  loadValues:LoadColumnValues;
};
const collator=new Intl.Collator('zh-CN',{numeric:true});
const unique=(values:string[])=>[...new Set(values)].sort(collator.compare);

export function useExcelColumnFilters<T>(records:T[],getValues:(row:T)=>unknown[]):ExcelFilterModel<T> {
  const [filters,setFilters]=useState<ExcelFilters>({});
  const rows=useMemo(()=>{
    if(!Object.keys(filters).length)return records.slice();
    const accepts=compileExcelFilters(filters);
    return records.filter(row=>accepts(getValues(row)));
  },[records,getValues,filters]);
  const setFilter=useCallback((column:number,values:ExcelColumnFilter|null)=>setFilters(previous=>{
    const next={...previous};
    if(values===null)delete next[column];else next[column]=Array.isArray(values)?[...new Set(values.map(normalizeExcelValue))]:{...values};
    return next;
  }),[]);
  const clearFilters=useCallback(()=>setFilters(previous=>Object.keys(previous).length?{}:previous),[]);
  const values=useCallback((column:number)=>unique(records.map(row=>normalizeExcelValue(getValues(row)[column]))),[records,getValues]);
  return {rows,total:records.length,filters,setFilter,clearFilters,values};
}

export function useSortedExcelColumnFilters<T>(records:T[],getValues:(row:T)=>unknown[]){
  const model=useExcelColumnFilters(records,getValues)
  const [sort,setSort]=useState<ExcelSortState>(null)
  const rows=useMemo(()=>{
    if(!sort)return model.rows
    const sign=sort.dir==='asc'?1:-1
    return model.rows.map(row=>({row,key:getValues(row)[sort.column]})).sort((a,b)=>sign*(
      typeof a.key==='number'&&typeof b.key==='number'?a.key-b.key:collator.compare(String(a.key??''),String(b.key??''))
    )).map(entry=>entry.row)
  },[model.rows,getValues,sort])
  return {...model,rows,sort:{value:sort,set:setSort}}
}

type Header={cell:HTMLTableCellElement;host:HTMLSpanElement|null;column:number;label:string};
type RowGroup={rows:HTMLTableRowElement[];values:string[][]};
type Snapshot={headers:Header[];groups:RowGroup[];columns:number};
const emptySnapshot:Snapshot={headers:[],groups:[],columns:1};

function indexRowMarks(groups:RowGroup[]){
  const byRow=new Map<HTMLTableRowElement,{key:string;values:string[]}>();
  const byKey=new Map<string,HTMLTableRowElement[]>();
  for(const group of groups){
    group.rows.forEach((row,index)=>{
      const values=group.values[index]||group.values[0]||[];
      const key=makeRowMarkKey(values,byRow.size);
      byRow.set(row,{key,values});
      const matches=byKey.get(key);
      if(matches)matches.push(row);else byKey.set(key,[row]);
    });
  }
  return {byRow,byKey};
}

function cellText(node:Node):string {
  if(node.nodeType===Node.TEXT_NODE)return node.textContent||'';
  if(!(node instanceof Element))return '';
  if(node.matches('[data-excel-ui],svg,script,style,[aria-hidden="true"],[hidden],.sr-only'))return '';
  const explicit=node.getAttribute('data-filter-value');
  if(explicit!==null)return explicit;
  if(node instanceof HTMLInputElement){
    if(['hidden','password','file','button','submit','reset'].includes(node.type))return '';
    return node.type==='checkbox'||node.type==='radio'?(node.checked?'是':'否'):node.value;
  }
  if(node instanceof HTMLTextAreaElement)return node.value;
  if(node instanceof HTMLSelectElement)return Array.from(node.selectedOptions).map(option=>option.text).join(' ');
  if(node instanceof HTMLImageElement)return node.alt;
  if(node instanceof HTMLDetailsElement&&!node.open)return node.querySelector('summary')?.textContent||'';
  if(node.childNodes.length===1&&node.firstChild?.nodeType===Node.TEXT_NODE)return node.firstChild.textContent||'';
  return Array.from(node.childNodes).map(cellText).filter(Boolean).join(' ');
}

function origColOf(cell:Element,fallback:number):number {
  const raw=cell.getAttribute('data-excel-orig-col');
  if(raw===null)return fallback;
  const parsed=Number(raw);
  return Number.isInteger(parsed)&&parsed>=0?parsed:fallback;
}

function isSimpleReorderableTable(table:HTMLTableElement):boolean {
  const headRows=Array.from(table.tHead?.rows||[]);
  if(headRows.length!==1)return false;
  const cells=Array.from(headRows[0].cells);
  if(cells.length<2)return false;
  return cells.every(c=>c.tagName==='TH'&&c.colSpan===1&&c.rowSpan===1);
}

function normalizeColOrder(order:number[],totalCols:number):number[] {
  const columns=new Set(order.filter(col=>Number.isInteger(col)&&col>=0&&col<totalCols));
  for(let col=0;col<totalCols;col++)columns.add(col);
  return [...columns];
}

function isIdentityOrder(order:number[]):boolean {
  return order.every((v,i)=>v===i);
}

function indexOriginalColumns(items:Element[]):Element[] {
  const byOrig:Element[]=[];
  for(const item of items){
    const n=origColOf(item,-1);
    if(n<0||n>=items.length||byOrig[n]){
      items.forEach((cell,idx)=>cell.setAttribute('data-excel-orig-col',String(idx)));
      return items;
    }
    byOrig[n]=item;
  }
  return byOrig;
}

function reorderElementsByOrder(parent:Element,items:Element[],targetOrder:number[]):boolean {
  if(items.length!==targetOrder.length)return false;
  const byOrig=indexOriginalColumns(items);
  if(targetOrder.every((col,i)=>items[i]===byOrig[col]))return false;
  for(const col of targetOrder)parent.appendChild(byOrig[col]);
  return true;
}

function findColElement(cols:HTMLTableColElement[],origCol:number):HTMLTableColElement|undefined {
  return cols.find((col,idx)=>origColOf(col,idx)===origCol);
}

function setExcelAttribute(element:Element,name:string,value?:string) {
  const current=element.getAttribute(name);
  if(value){
    if(current!==value)element.setAttribute(name,value);
  }else if(current!==null)element.removeAttribute(name);
}

function applyColumnWidth(cell:HTMLTableCellElement,col:HTMLTableColElement|undefined,width:number|undefined,dragging=false) {
  const target=col??cell;
  if(col&&!dragging&&!col.hasAttribute('data-excel-orig-width'))col.setAttribute('data-excel-orig-width',col.style.width);
  if(!width&&!target.hasAttribute('data-excel-resized'))return;
  const size=width?`${width}px`:'';
  target.style.width=size||col?.getAttribute('data-excel-orig-width')||'';
  if(!col){
    cell.style.minWidth=size;
    if(!dragging)cell.style.maxWidth=size;
  }
  setExcelAttribute(target,'data-excel-resized',width?'1':undefined);
}

function visualPosition({cell,column}:Header) {
  return (cell.closest('thead')?.rows.length===1?cell.cellIndex:column)+1;
}

function headerControl(cell:HTMLTableCellElement,kind:'header-host'|'resizer') {
  const attribute='data-excel-'+kind;
  for(const child of cell.children)if(child.hasAttribute(attribute))return child as HTMLSpanElement;
  const control=document.createElement('span');
  control.setAttribute(attribute,'');
  control.setAttribute('data-excel-ui','');
  control.className=kind==='header-host'?'excel-header-filter':'excel-col-resizer';
  if(kind==='resizer')control.title='拖动调整列宽（双击恢复默认）';
  return cell.appendChild(control);
}

function tableSnapshot(table:HTMLTableElement):Snapshot {
  const headers:Header[]=[],headerGrid:HTMLTableCellElement[][]=[];
  for(const [rowIndex,row] of Array.from(table.tHead?.rows||[]).entries()){
    headerGrid[rowIndex]??=[];
    let column=0;
    for(const cell of Array.from(row.cells)){
      while(headerGrid[rowIndex][column])column++;
      for(let down=0;down<cell.rowSpan;down++)for(let across=0;across<cell.colSpan;across++){
        headerGrid[rowIndex+down]??=[];
        if(cell.tagName==='TH')headerGrid[rowIndex+down][column+across]=cell;
      }
      column+=cell.colSpan;
    }
  }
  const columns=Math.max(1,...headerGrid.map(row=>row.length));
  const leaves=Array.from({length:columns},(_,column)=>headerGrid.map(row=>row[column]).filter(Boolean).at(-1));
  for(const [visualCol,cell] of leaves.entries()){
    if(!cell||cell.colSpan>1||cell.hasAttribute('data-excel-no-filter')||headers.some(header=>header.cell===cell))continue;
    const column=origColOf(cell,visualCol);
    const hasExternal=!!cell.querySelector('.pmc-filter-trigger');
    const label=normalizeExcelValue(cellText(cell));
    if(!label||(!hasExternal&&cell.querySelector('input[type="checkbox"],[role="checkbox"]')))continue;
    headers.push({cell,host:hasExternal?null:headerControl(cell,'header-host'),column,label});
  }
  const groups:RowGroup[]=[];
  for(const body of Array.from(table.tBodies)){
    if(body.hasAttribute('data-excel-ui'))continue;
    const spans=new Map<number,{value:string;remaining:number}>();
    let group:RowGroup|undefined,joinedUntil=-1;
    for(const [rowIndex,row] of Array.from(body.rows).entries()){
      if(row.hasAttribute('data-excel-ui'))continue;
      const cells=Array.from(row.cells);
      const companion=row.classList.contains('business-followup-record-row')||(cells.length===1&&cells[0].colSpan>=columns&&columns>1);
      if(companion){if(group)group.rows.push(row);continue;}
      if(!group||rowIndex>joinedUntil){group={rows:[],values:[]};groups.push(group);}
      const values:string[]=[],occupied=new Set<number>();
      for(const [column,span] of spans){values[column]=span.value;occupied.add(column);if(--span.remaining<=0)spans.delete(column);}
      let column=0;
      for(const cell of cells){
        while(occupied.has(column))column++;
        joinedUntil=Math.max(joinedUntil,rowIndex+cell.rowSpan-1);
        const value=normalizeExcelValue(cellText(cell));
        if(cell.colSpan===1&&cell.rowSpan===1&&cell.hasAttribute('data-excel-orig-col')){
          values[origColOf(cell,column)]=value;
        }else{
          for(let across=0;across<cell.colSpan;across++){
            values[column+across]=value;
            if(cell.rowSpan>1)spans.set(column+across,{value,remaining:cell.rowSpan-1});
          }
        }
        column+=cell.colSpan;
      }
      group.rows.push(row);group.values.push(values);
    }
  }
  return {headers,groups,columns};
}
function sameValues(a:string[],b:string[]):boolean {
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}

function sameSnapshot(a:Snapshot,b:Snapshot):boolean {
  return a.columns===b.columns&&a.headers.length===b.headers.length&&a.groups.length===b.groups.length&&
    a.headers.every((header,index)=>{const next=b.headers[index];return header.host===next.host&&header.column===next.column&&header.label===next.label;})&&
    a.groups.every((group,index)=>{
      const next=b.groups[index];
      return group.rows.length===next.rows.length&&group.rows.every((row,i)=>row===next.rows[i])&&
        group.values.length===next.values.length&&group.values.every((values,i)=>sameValues(values,next.values[i]));
    });
}

function forEachGridCell(rows:HTMLTableRowElement[],visit:(cell:HTMLTableCellElement,column:number,row:HTMLTableRowElement)=>void):void {
  const occupied=new Map<number,number>();
  for(const row of rows){
    if(row.hasAttribute('data-excel-ui'))continue;
    let column=0;
    for(const cell of Array.from(row.cells)){
      while((occupied.get(column)||0)>0)column++;
      visit(cell,column,row);
      if(cell.rowSpan>1){
        for(let across=0;across<cell.colSpan;across++){
          occupied.set(column+across,Math.max(occupied.get(column+across)||0,cell.rowSpan));
        }
      }
      column+=cell.colSpan;
    }
    for(const [col,remaining] of Array.from(occupied.entries())){
      if(remaining<=1)occupied.delete(col);else occupied.set(col,remaining-1);
    }
  }
}

const conditionOperators:Record<ExcelCondition['kind'],[string,string][]>= {
  text:[['contains','包含'],['notContains','不包含'],['equals','等于'],['notEquals','不等于'],['startsWith','开头是'],['endsWith','结尾是']],
  number:[['equals','等于'],['notEquals','不等于'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['between','区间（含两端）']],
  date:[['equals','当天'],['before','早于'],['after','晚于'],['between','日期区间（含两端）']],
  blank:[['empty','空白'],['notEmpty','非空']],
};
function initialCondition(kind:ExcelCondition['kind']):ExcelCondition {
  if(kind==='blank')return {kind,operator:'empty'};
  if(kind==='text')return {kind,operator:'contains',value:''};
  return {kind,operator:'between',value:'',to:''};
}

type ColumnFilterProps={
  label:string;
  column:number;
  getOptions:(column:number)=>string[];
  loadValues?:LoadColumnValues;
  selected:ExcelColumnFilter|undefined;
  onChange:(values:ExcelColumnFilter|null)=>void;
  disabled:boolean;
  container?:HTMLElement;
  align?:ExcelAlign;
  onAlignChange:(align:ExcelAlign|undefined)=>void;
  sortDir?:'asc'|'desc';
  onSortChange?:(dir:'asc'|'desc'|undefined)=>void;
  isFrozenEdge:boolean;
  onToggleFreeze:()=>void;
  onHideColumn:()=>void;
  canHide:boolean;
};

function ColumnFilter({
  label,
  column,
  getOptions,
  loadValues,
  selected,
  onChange,
  disabled,
  container,
  align,
  onAlignChange,
  sortDir,
  onSortChange,
  isFrozenEdge,
  onToggleFreeze,
  onHideColumn,
  canHide,
}:ColumnFilterProps){
  const [open,setOpen]=useState<boolean>(),[search,setSearch]=useState(''),[draft,setDraft]=useState<string[]|null>(null);
  const [mode,setMode]=useState<'values'|'condition'>('values'),[condition,setCondition]=useState<ExcelCondition>(initialCondition('text'));
  const [remote,setRemote]=useState<{source:LoadColumnValues;values?:string[];error?:string}>();
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!open||disabled||!loadValues||mode!=='values')return;
    const controller=new AbortController();
    setRemote(undefined);
    loadValues(column,controller.signal).then(values=>{
      if(!controller.signal.aborted)setRemote({source:loadValues,values});
    },error=>{
      if(!controller.signal.aborted)setRemote({source:loadValues,error:error.message||'读取筛选值失败'});
    });
    return ()=>controller.abort();
  },[open,disabled,loadValues,column,mode,attempt]);
  const loaded=remote?.source===loadValues?remote:undefined;
  const waiting=mode==='values'&&!!loadValues&&!loaded?.values;
  const options=useMemo(()=>!open?[]:loadValues?loaded?.values??[]:getOptions(column),[open,getOptions,column,loadValues,loaded]);
  const choices=useMemo(()=>open&&Array.isArray(selected)?unique([...options,...selected]):options,[open,options,selected]);
  const checked=useMemo(()=>new Set(draft??options),[draft,options]);
  const query=search.toLocaleLowerCase();
  const shown=query?choices.filter(value=>(value||'（空白）').toLocaleLowerCase().includes(query)):choices;
  const problem=mode==='condition'?excelConditionError(condition):'';
  const updateBound=(key:'value'|'to',value:string)=>setCondition(previous=>({...previous,[key]:value} as ExcelCondition));
  const begin=(next:boolean)=>{setOpen(next);if(next){setSearch('');setDraft(Array.isArray(selected)?selected:null);setMode(selected&&!Array.isArray(selected)?'condition':'values');setCondition(selected&&!Array.isArray(selected)?{...selected}:initialCondition('text'));}};
  const toggleAlign=(next:ExcelAlign)=>onAlignChange(align===next?undefined:next);
  // 未打开过的列只挂载按钮。首次点击或键盘激活后保留弹层触发器，关闭时可归还焦点。
  const trigger=<button type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={!!open&&!disabled} className={'excel-filter-trigger'+(selected!==undefined?' is-filtered':'')+(sortDir?' is-sorted':'')} aria-label={'筛选'+label} title={label+(selected===undefined?'：列设置、排序与筛选':'：'+describeExcelFilter(selected))} onClick={event=>{event.stopPropagation();if(open===undefined)begin(true);}}>{selected!==undefined?<Filter size={12} aria-hidden="true"/>:sortDir==='asc'?<IconSortAsc size={12}/>:sortDir==='desc'?<IconSortDesc size={12}/>:<ChevronDown size={12} aria-hidden="true"/>}</button>;
  if(open===undefined)return trigger;
  return <Popover open={open&&!disabled} onOpenChange={begin}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    {open&&!disabled&&<PopoverPrimitive.Portal container={container}><PopoverPrimitive.Content data-excel-ui="" className="excel-filter-popover" align="start" sideOffset={6} collisionPadding={12} aria-label={'筛选'+label} onClick={event=>event.stopPropagation()}>
      <div className="excel-popover-head">
        <strong>{label}</strong>
      </div>
      {onSortChange&&<div className="excel-sort-row" role="group" aria-label="列排序">
        <button type="button" className={sortDir==='asc'?'is-active':''} onClick={()=>{onSortChange(sortDir==='asc'?undefined:'asc');setOpen(false);}}><IconSortAsc size={13}/><span>升序 (A→Z)</span></button>
        <button type="button" className={sortDir==='desc'?'is-active':''} onClick={()=>{onSortChange(sortDir==='desc'?undefined:'desc');setOpen(false);}}><IconSortDesc size={13}/><span>降序 (Z→A)</span></button>
      </div>}
      <div className="excel-col-quickbar" aria-label="列显示设置">
        <div className="excel-align-group" role="group" aria-label="列对齐方式">
          <button type="button" className={align==='left'?'is-active':''} title="左对齐（表头与内容同步）" aria-label="左对齐" onClick={()=>toggleAlign('left')}><IconAlignLeft size={13}/></button>
          <button type="button" className={align==='center'?'is-active':''} title="居中对齐（表头与内容同步）" aria-label="居中对齐" onClick={()=>toggleAlign('center')}><IconAlignCenter size={13}/></button>
          <button type="button" className={align==='right'?'is-active':''} title="右对齐（表头与内容同步）" aria-label="右对齐" onClick={()=>toggleAlign('right')}><IconAlignRight size={13}/></button>
        </div>
        <button type="button" className={'excel-col-action'+(isFrozenEdge?' is-active':'')} title={isFrozenEdge?'取消冻结列':'冻结至此列（横向滚动固定左侧）'} onClick={()=>{onToggleFreeze();setOpen(false);}}>
          {isFrozenEdge?<IconPinOff size={12}/>:<IconPin size={12}/>}
          <span>{isFrozenEdge?'取消冻结':'冻结至此列'}</span>
        </button>
        {canHide&&<button type="button" className="excel-col-action" title="隐藏此列（可在上方列管理恢复）" onClick={()=>{onHideColumn();setOpen(false);}}>
          <IconEyeOff size={12}/>
          <span>隐藏</span>
        </button>}
      </div>
      <div className="excel-filter-modes" aria-label="筛选方式"><button type="button" aria-pressed={mode==='values'} onClick={()=>setMode('values')}>按值选择</button><button type="button" aria-pressed={mode==='condition'} onClick={()=>setMode('condition')}>按条件筛选</button></div>
      {waiting?<div className="excel-filter-options">
        {loaded?.error?<p role="alert">{loaded.error} <button type="button" onClick={()=>retry(n=>n+1)}>重试</button></p>:<p role="status">正在读取筛选值…</p>}
      </div>:mode==='values'?<>
      <input type="search" aria-label={'搜索'+label+'筛选值'} placeholder="搜索筛选值" value={search} onChange={event=>setSearch(event.target.value)}/>
      <div className="excel-filter-select-actions"><button type="button" onClick={()=>setDraft(choices)}>全选</button><button type="button" onClick={()=>setDraft(choices.filter(value=>!checked.has(value)))}>反选</button>{search&&<button type="button" onClick={()=>setDraft(shown)}>仅选搜索结果</button>}<button type="button" onClick={()=>setDraft([])}>全不选</button></div>
      <div className="excel-filter-options">{shown.map(value=><label key={value} title={value||'（空白）'}><input type="checkbox" checked={checked.has(value)} onChange={event=>setDraft(event.currentTarget.checked?[...checked,value]:[...checked].filter(item=>item!==value))}/><span>{value||'（空白）'}</span></label>)}{!shown.length&&<p>没有匹配的值</p>}</div>
      </>:<div className="excel-filter-condition">
        <label>字段类型<select aria-label={'筛选'+label+'字段类型'} value={condition.kind} onChange={event=>setCondition(initialCondition(event.target.value as ExcelCondition['kind']))}><option value="text">文字</option><option value="number">数值</option><option value="date">日期</option><option value="blank">空白 / 非空</option></select></label>
        <label>条件<select aria-label={'筛选'+label+'条件'} value={condition.operator} onChange={event=>{const operator=event.target.value;setCondition(previous=>({...previous,operator} as ExcelCondition));}}>{conditionOperators[condition.kind].map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>
        {condition.kind!=='blank'&&<label>{condition.operator==='between'?'起始值':'筛选值'}<input aria-label={'筛选'+label+'起始值'} type={condition.kind==='date'?'date':'text'} inputMode={condition.kind==='number'?'decimal':undefined} value={condition.value} onInput={event=>updateBound('value',event.currentTarget.value)} onChange={event=>updateBound('value',event.target.value)}/></label>}
        {(condition.kind==='number'||condition.kind==='date')&&condition.operator==='between'&&<label>结束值<input aria-label={'筛选'+label+'结束值'} type={condition.kind==='date'?'date':'text'} inputMode={condition.kind==='number'?'decimal':undefined} value={condition.to||''} onInput={event=>updateBound('to',event.currentTarget.value)} onChange={event=>updateBound('to',event.target.value)}/></label>}
        {condition.kind==='number'&&<small>只匹配完整数值；支持千分位和百分号，空白不会当作 0。</small>}
        {condition.kind==='date'&&<small>按字段显示的年月日比较，不转换时区；只匹配日期值。</small>}
        {problem&&<small role="status" className="excel-filter-error">{problem}</small>}
      </div>}
      <small className="excel-filter-hint">同列多选满足任一值；不同列条件同时满足。</small>
      <button type="button" className="excel-filter-clear" disabled={selected===undefined} onClick={()=>{onChange(null);setOpen(false);}}>清除此列筛选</button>
      <div className="excel-filter-confirm"><button type="button" onClick={()=>setOpen(false)}>取消</button><button type="button" disabled={waiting||!!problem} onClick={()=>{if(disabled||waiting||problem)return;onChange(mode==='condition'?condition:options.length>0&&options.every(value=>checked.has(value))?null:[...checked]);setOpen(false);}}>确定</button></div>
    </PopoverPrimitive.Content></PopoverPrimitive.Portal>}
  </Popover>;
}

type ContextMenuState={
  x:number;
  y:number;
  rowKey:string;
  currentMark:ExcelMarkColor|undefined;
  cellValue:string;
  rowValues:string[];
  column:number;
  columnLabel:string;
};

export type ExcelTableProps=ComponentProps<'table'>&{filterModel?:ExcelFilterModel|PagedExcelFilterModel;enhance?:boolean;filterDisabled?:boolean;toolbarContainer?:HTMLElement|null;persistView?:boolean};
function assignRef(ref:Ref<HTMLTableElement>|undefined,value:HTMLTableElement|null){if(typeof ref==='function')ref(value);else if(ref)ref.current=value;}

export function ExcelTable({children,className,filterModel,enhance=true,filterDisabled=false,toolbarContainer,persistView=true,ref,...props}:ExcelTableProps){
  const table=useRef<HTMLTableElement|null>(null),scan=useRef<()=>void>(()=>{}),schema=useRef('');
  const sortingDom=useRef(false),origRowOrder=useRef(new WeakMap<HTMLTableRowElement,number>()),origRowSeq=useRef(0);
  const appliedColOrder=useRef(false);
  const dragBlockedRef=useRef(false);
  const [snapshot,setSnapshot]=useState<Snapshot>(emptySnapshot),[filters,setFilters]=useState<ExcelFilters>({});
  const [localSort,setLocalSort]=useState<ExcelSortState>(null);
  const sort=filterModel?.sort?filterModel.sort.value:localSort;
  const setSort=filterModel?.sort?.set||setLocalSort;
  const [schemaKey,setSchemaKey]=useState('');
  const [prefs,setPrefs]=useState<ExcelTablePrefs>(DEFAULT_EXCEL_PREFS);
  const [copiedState,setCopiedState]=useState<'idle'|'table'|'sel'>('idle');
  const [selectedCells,setSelectedCells]=useState<HTMLTableCellElement[]>([]);
  const [contextMenu,setContextMenu]=useState<ContextMenuState|null>(null);
  const [condDraft,setCondDraft]=useState<{column:number;op:ExcelCondOp;value:string;color:ExcelMarkColor}>({
    column:0,
    op:'contains',
    value:'',
    color:'yellow',
  });

  const activeFilters=filterModel?.filters||filters;
  const domOptions=useCallback((column:number)=>unique(snapshot.groups.flatMap(group=>group.values.map(values=>values[column]??''))),[snapshot]);
  const setFilter=filterModel?.setFilter||((column:number,values:ExcelColumnFilter|null)=>setFilters(previous=>{const next={...previous};if(values===null)delete next[column];else next[column]=values;return next;}));
  const clearFilters=filterModel?.clearFilters||(()=>setFilters({}));
  const controller=useRef({clearFilters});controller.current={clearFilters};
  const bind=useCallback((value:HTMLTableElement|null)=>{table.current=value;assignRef(ref,value);},[ref]);

  const storageKey=useMemo(()=>{
    if(!persistView||!schemaKey||typeof window==='undefined')return '';
    return makeExcelPrefsKey(window.location.pathname,schemaKey);
  },[persistView,schemaKey]);

  useEffect(()=>{
    if(!storageKey)return;
    const saved=loadExcelPrefs(storageKey);
    setPrefs(isDefaultExcelPrefs(saved)?DEFAULT_EXCEL_PREFS:saved);
  },[storageKey]);

  const updatePrefs=useCallback((updater:(prev:ExcelTablePrefs)=>ExcelTablePrefs)=>{
    setPrefs(prev=>{
      const next=updater(prev);
      if(storageKey)saveExcelPrefs(storageKey,next);
      return next;
    });
  },[storageKey]);

  useEffect(()=>{
    if(!snapshot.headers.length)return;
    setCondDraft(prev=>snapshot.headers.some(h=>h.column===prev.column)?prev:{...prev,column:snapshot.headers[0].column});
  },[snapshot.headers]);

  useLayoutEffect(()=>{
    const element=table.current;if(!element||!enhance)return;
    let frame=0,disposed=false;
    const update=()=>{
      if(disposed)return;
      const next=tableSnapshot(element),nextSchema=JSON.stringify([...next.headers].sort((a,b)=>a.column-b.column).map(header=>[header.column,header.label]));
      if(schema.current&&schema.current!==nextSchema)controller.current.clearFilters();
      schema.current=nextSchema;
      setSchemaKey(prev=>prev===nextSchema?prev:nextSchema);
      setSnapshot(previous=>sameSnapshot(previous,next)?previous:next);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;update();});};
    const observer=new MutationObserver(mutations=>{
      if(sortingDom.current)return;
      if(mutations.some(mutation=>{
        const target=mutation.target instanceof Element?mutation.target:mutation.target.parentElement;
        if(target?.closest('[data-excel-ui]'))return false;
        if(mutation.type==='childList'&&[...mutation.addedNodes,...mutation.removedNodes].every(node=>node instanceof Element&&node.hasAttribute('data-excel-ui')))return false;
        return true;
      }))schedule();
    });
    observer.observe(element,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['value','checked','selected','data-filter-value','colspan','rowspan','open']});
    scan.current=()=>{observer.takeRecords();cancelAnimationFrame(frame);frame=0;update();};
    element.addEventListener('input',schedule);element.addEventListener('change',schedule);
    return()=>{
      disposed=true;observer.disconnect();cancelAnimationFrame(frame);scan.current=()=>{};
      element.removeEventListener('input',schedule);element.removeEventListener('change',schedule);
      element.querySelectorAll('.excel-filtered-row').forEach(row=>{if(row.closest('table')===element)row.classList.remove('excel-filtered-row');});
      element.querySelectorAll('[data-excel-header-host]').forEach(host=>{if(host.closest('table')===element)host.remove();});
    };
  },[enhance]);
  useLayoutEffect(()=>{scan.current();},[children,enhance]);

  const active=enhance&&Object.keys(activeFilters).length>0;
  const hiddenGroups=useMemo(()=>{
    if(!active||filterModel)return null;
    const accepts=compileExcelFilters(activeFilters);
    return new Set(snapshot.groups.filter(group=>!group.values.some(accepts)));
  },[active,filterModel,snapshot,activeFilters]);
  useLayoutEffect(()=>{
    if(!hiddenGroups)return;
    const hide=(hidden:boolean)=>{for(const group of hiddenGroups)for(const row of group.rows)row.classList.toggle('excel-filtered-row',hidden);};
    hide(true);
    return ()=>hide(false);
  },[hiddenGroups]);

  const canDomSort=enhance&&!filterModel&&!className?.includes('excel-table-windowed');
  const everSorted=useRef(false);
  useLayoutEffect(()=>{
    const element=table.current;
    if(!element||!canDomSort||!snapshot.groups.length)return;
    if(!sort&&!everSorted.current)return;
    everSorted.current=true;
    const byBody=new Map<HTMLTableSectionElement,RowGroup[]>();
    for(const group of snapshot.groups){
      const lead=group.rows[0];
      if(!origRowOrder.current.has(lead))origRowOrder.current.set(lead,origRowSeq.current++);
      const body=lead.parentElement;
      if(body instanceof HTMLTableSectionElement&&body.tagName==='TBODY'){
        const list=byBody.get(body)||[];
        list.push(group);
        byBody.set(body,list);
      }
    }
    sortingDom.current=true;
    try{
      for(const [body,groups] of byBody){
        if(groups.length<=1)continue;
        groups.sort((a,b)=>{
          const cmp=sort?compareExcelValues(a.values[0][sort.column]??'',b.values[0][sort.column]??'',sort.dir):0;
          return cmp||(origRowOrder.current.get(a.rows[0])??0)-(origRowOrder.current.get(b.rows[0])??0);
        });
        const flatTarget=groups.flatMap(g=>g.rows);
        const currentRows=Array.from(body.rows).filter(r=>!r.hasAttribute('data-excel-ui'));
        const changed=flatTarget.length===currentRows.length&&flatTarget.some((r,i)=>r!==currentRows[i]);
        if(changed){
          const frag=document.createDocumentFragment();
          for(const r of flatTarget)frag.appendChild(r);
          body.appendChild(frag);
        }
      }
    }finally{
      sortingDom.current=false;
    }
  },[snapshot,sort,canDomSort]);

  useLayoutEffect(()=>{
    if(table.current)return followOuterScroll(table.current);
  },[]);

  const appliedDomPrefs=useRef({cells:false,widths:false});

  useLayoutEffect(()=>{
    const element=table.current;
    if(!element||!enhance)return;
    const hasAligns=Object.keys(prefs.aligns).length>0;
    const hasHidden=prefs.hidden.length>0;
    const hasFrozen=prefs.frozenCount>0;
    const hasWidths=Object.keys(prefs.widths).length>0;
    const hasColOrder=prefs.colOrder.length>0;
    const hasCellPrefs=hasAligns||hasHidden||hasFrozen;
    const syncCells=hasCellPrefs||appliedDomPrefs.current.cells;
    const syncWidths=hasWidths||appliedDomPrefs.current.widths;
    appliedDomPrefs.current={cells:hasCellPrefs,widths:hasWidths};

    const canReorder=isSimpleReorderableTable(element);
    const headRow=canReorder?element.tHead!.rows[0]:null;
    const headCells=headRow?Array.from(headRow.cells):[];
    const totalCols=headCells.length;

    if(headRow){
      for(const th of headCells){
        if(!th.hasAttribute('data-excel-no-reorder')){
          if(th.getAttribute('draggable')!=='true')th.setAttribute('draggable','true');
          if(!th.hasAttribute('data-excel-draggable'))th.setAttribute('data-excel-draggable','1');
        }
      }
      if(hasColOrder||appliedColOrder.current){
        const targetOrder=normalizeColOrder(prefs.colOrder,totalCols);
        let headChanged=false;
        sortingDom.current=true;
        try{
          headChanged=reorderElementsByOrder(headRow,headCells,targetOrder);
          const colgroup=element.querySelector(':scope > colgroup');
          if(colgroup){
            const cgCols=Array.from(colgroup.querySelectorAll(':scope > col')) as HTMLTableColElement[];
            if(cgCols.length===totalCols&&cgCols.every(c=>c.span<=1)){
              reorderElementsByOrder(colgroup,cgCols,targetOrder);
            }
          }
          const reorderRows=(rows:HTMLTableRowElement[])=>{
            for(const row of rows){
              if(row.hasAttribute('data-excel-ui'))continue;
              const cells=Array.from(row.cells);
              if(cells.length!==totalCols)continue;
              if(cells.some(c=>c.colSpan>1||c.rowSpan>1))continue;
              reorderElementsByOrder(row,cells,targetOrder);
            }
          };
          for(const body of Array.from(element.tBodies)){
            if(body.hasAttribute('data-excel-ui'))continue;
            reorderRows(Array.from(body.rows));
          }
          if(element.tFoot)reorderRows(Array.from(element.tFoot.rows));
        }finally{
          sortingDom.current=false;
        }
        appliedColOrder.current=hasColOrder&&!isIdentityOrder(targetOrder);
        if(headChanged)scan.current();
      }else indexOriginalColumns(headCells);
    }

    const cols=Array.from(element.querySelectorAll(':scope > colgroup > col')) as HTMLTableColElement[];
    for(const h of snapshot.headers){
      headerControl(h.cell,'resizer');
      if(syncWidths)applyColumnWidth(h.cell,findColElement(cols,h.column),prefs.widths[h.column]);
    }

    if(!syncCells&&!syncWidths)return;

    const hiddenSet=new Set(prefs.hidden);
    const frozenCount=prefs.frozenCount;

    const frozen=new Map<number,{header:HTMLTableCellElement;cells:HTMLTableCellElement[]}>();
    let lastFrozenCol=-1;
    if(frozenCount>0){
      const visualOrder:Array<{col:number;cell:HTMLTableCellElement}>=[];
      if(canReorder&&headRow){
        Array.from(headRow.cells).forEach((cell,idx)=>{
          visualOrder.push({col:origColOf(cell,idx),cell});
        });
      }else{
        const headerByCol=new Map<number,HTMLTableCellElement>();
        if(element.tHead){
          forEachGridCell(Array.from(element.tHead.rows),(cell,col)=>{
            if(cell.tagName==='TH'&&cell.colSpan===1)headerByCol.set(col,cell);
          });
        }
        for(const h of snapshot.headers)headerByCol.set(h.column,h.cell);
        for(let col=0;col<frozenCount;col++){
          const cell=headerByCol.get(col);
          if(cell)visualOrder.push({col,cell});
        }
      }
      for(let pos=0;pos<frozenCount&&pos<visualOrder.length;pos++){
        const {col,cell}=visualOrder[pos];
        if(hiddenSet.has(col))continue;
        if(!cell||cell.colSpan>1)break;
        frozen.set(col,{header:cell,cells:[]});
        lastFrozenCol=col;
      }
    }

    if(syncCells){
      const applyCellPrefs=(cell:HTMLTableCellElement,gridCol:number)=>{
        const column=cell.colSpan===1&&cell.rowSpan===1?origColOf(cell,gridCol):gridCol;
        const align=cell.colSpan===1?prefs.aligns[column]:undefined;
        setExcelAttribute(cell,'data-excel-align',align);

        const isHidden=cell.colSpan===1&&hiddenSet.has(column);
        setExcelAttribute(cell,'data-excel-hidden',isHidden?'1':undefined);

        const target=cell.colSpan===1?frozen.get(column):undefined;
        if(target){
          setExcelAttribute(cell,'data-excel-sticky','1');
          setExcelAttribute(cell,'data-excel-sticky-edge',column===lastFrozenCol?'1':undefined);
          target.cells.push(cell);
        }else if(cell.hasAttribute('data-excel-sticky')){
          cell.removeAttribute('data-excel-sticky');
          cell.removeAttribute('data-excel-sticky-edge');
          cell.style.left='';
        }
      };

      if(element.tHead)forEachGridCell(Array.from(element.tHead.rows),applyCellPrefs);
      for(const body of Array.from(element.tBodies)){
        if(body.hasAttribute('data-excel-ui'))continue;
        forEachGridCell(Array.from(body.rows),applyCellPrefs);
      }
    }
    if(cols.length){
      if(hasWidths){
        if(!element.hasAttribute('data-excel-orig-table-width'))element.setAttribute('data-excel-orig-table-width',element.style.width);
        const totalW=cols.reduce((sum,col,idx)=>{
          const origCol=origColOf(col,idx);
          if(hiddenSet.has(origCol))return sum;
          const parsed=parseFloat(col.style.width||'0');
          return sum+(Number.isFinite(parsed)&&parsed>0?parsed:110);
        },0);
        if(totalW>0)element.style.width=`${Math.round(totalW)}px`;
      }else if(syncWidths&&element.hasAttribute('data-excel-orig-table-width')){
        element.style.width=element.getAttribute('data-excel-orig-table-width')||'';
        element.removeAttribute('data-excel-orig-table-width');
      }
      cols.forEach((col,idx)=>{
        const origCol=origColOf(col,idx);
        setExcelAttribute(col,'data-excel-hidden',hiddenSet.has(origCol)?'1':undefined);
      });
    }

    // 表头、数据行和 colgroup 同步显隐后再量宽，避免刚恢复的列仍按零宽计算。
    if(frozen.size)return positionFrozenColumns(frozen);
  },[snapshot,enhance,prefs.aligns,prefs.hidden,prefs.frozenCount,prefs.widths,prefs.colOrder,prefs.style,prefs.density,prefs.wrap]);

  // 仅在首次右键或需要恢复标记时建立索引，换页、换数据后按新快照重建。
  const getMarkIndex=useMemo(()=>{
    let index:ReturnType<typeof indexRowMarks>|undefined;
    return ()=>index??=indexRowMarks(snapshot.groups);
  },[snapshot]);
  const appliedMarks=useRef(new Map<HTMLTableRowElement,ExcelMarkColor>());
  useLayoutEffect(()=>{
    const previous=appliedMarks.current;
    const next=new Map<HTMLTableRowElement,ExcelMarkColor>();
    if(enhance){
      for(const [key,color] of Object.entries(prefs.rowMarks)){
        for(const row of getMarkIndex().byKey.get(key)??[]){
          next.set(row,color);
          if(previous.get(row)!==color)setExcelAttribute(row,'data-excel-mark',color);
        }
      }
    }
    for(const row of previous.keys())if(!next.has(row))row.removeAttribute('data-excel-mark');
    appliedMarks.current=next;
  },[getMarkIndex,enhance,prefs.rowMarks]);

  const appliedConditions=useRef(new Set<HTMLTableRowElement>());
  useLayoutEffect(()=>{
    const previous=appliedConditions.current;
    if(!enhance||!prefs.condRules.length){
      for(const row of previous)row.removeAttribute('data-excel-cond');
      previous.clear();
      return;
    }
    const next=new Set<HTMLTableRowElement>();
    for(const group of snapshot.groups){
      group.rows.forEach((row,idx)=>{
        const values=group.values[idx]||group.values[0]||[];
        const match=prefs.condRules.find(rule=>matchExcelCondRule(values[rule.column]??'',rule));
        if(match){
          next.add(row);
          setExcelAttribute(row,'data-excel-cond',match.color);
        }
      });
    }
    for(const row of previous)if(!next.has(row))row.removeAttribute('data-excel-cond');
    appliedConditions.current=next;
  },[snapshot,enhance,prefs.condRules]);

  useEffect(()=>{
    setSelectedCells(prev=>{
      const alive=prev.filter(cell=>cell.isConnected);
      return alive.length===prev.length?prev:alive;
    });
  },[snapshot]);

  const clearSelectedCells=useCallback(()=>{
    setSelectedCells(prev=>{
      prev.forEach(cell=>cell.removeAttribute('data-excel-cell-selected'));
      return prev.length?[]:prev;
    });
  },[]);

  const toggleHiddenCol=useCallback((col:number)=>{
    updatePrefs(prev=>{
      const exists=prev.hidden.includes(col);
      if(!exists&&snapshot.headers.length-prev.hidden.length<=1)return prev;
      return {...prev,hidden:exists?prev.hidden.filter(c=>c!==col):[...prev.hidden,col]};
    });
  },[snapshot.headers.length,updatePrefs]);

  const setColumnAlign=useCallback((column:number,align?:ExcelAlign)=>{
    updatePrefs(prev=>{
      const aligns={...prev.aligns};
      if(align)aligns[column]=align;else delete aligns[column];
      return {...prev,aligns};
    });
  },[updatePrefs]);

  const toggleFreeze=useCallback((position:number)=>{
    updatePrefs(prev=>({...prev,frozenCount:prev.frozenCount===position?0:Math.min(EXCEL_FREEZE_LIMIT,position)}));
  },[updatePrefs]);

  useEffect(()=>{
    const element=table.current;
    if(!element||!enhance)return;

    const findScrollHost=(start:HTMLElement):HTMLElement|null=>{
      let cur:HTMLElement|null=start.parentElement;
      while(cur&&cur!==document.body){
        if(cur.scrollWidth>cur.clientWidth+2){
          const ox=window.getComputedStyle(cur).overflowX;
          if(ox==='auto'||ox==='scroll'||ox==='overlay')return cur;
        }
        cur=cur.parentElement;
      }
      return null;
    };

    const onWheel=(event:WheelEvent)=>{
      if(!event.shiftKey||event.deltaY===0)return;
      const host=findScrollHost(element);
      if(!host)return;
      host.scrollLeft+=event.deltaY;
      event.preventDefault();
    };

    const dataCell=(event:MouseEvent,exclude:string)=>{
      const target=event.target as HTMLElement|null;
      if(!target||target.closest(exclude))return;
      const td=target.closest('td');
      if(!td||td.closest('table')!==element||td.closest('tbody[data-excel-ui]')||!td.closest('tbody'))return;
      return td;
    };

    const onClick=(event:MouseEvent)=>{
      if(!(event.ctrlKey||event.metaKey))return;
      const td=dataCell(event,'button,a,input,select,textarea,[data-excel-ui]');
      if(!td)return;
      event.preventDefault();
      setSelectedCells(prev=>{
        if(prev.includes(td)){
          td.removeAttribute('data-excel-cell-selected');
          return prev.filter(item=>item!==td);
        }
        td.setAttribute('data-excel-cell-selected','1');
        return [...prev,td];
      });
    };

    const onContextMenu=(event:MouseEvent)=>{
      if(window.getSelection()?.toString().trim())return;
      const td=dataCell(event,'input,textarea,select,a[href],[contenteditable="true"],[data-excel-ui]');
      const tr=td?.closest('tr');
      if(!td||!tr)return;

      const entry=getMarkIndex().byRow.get(tr);
      if(!entry)return;
      const colIndex=origColOf(td,Array.from(tr.cells).indexOf(td));
      const headerMatch=snapshot.headers.find(h=>h.column===colIndex);
      event.preventDefault();
      const menuW=228,menuH=210;
      const x=Math.min(event.clientX,Math.max(8,window.innerWidth-menuW-12));
      const y=Math.min(event.clientY,Math.max(8,window.innerHeight-menuH-12));
      setContextMenu({
        x,
        y,
        rowKey:entry.key,
        currentMark:appliedMarks.current.get(tr),
        cellValue:normalizeExcelValue(cellText(td)),
        rowValues:entry.values,
        column:colIndex,
        columnLabel:headerMatch?.label||`第 ${colIndex+1} 列`,
      });
    };

    const onExternalColAction=(event:Event)=>{
      const detail=(event as CustomEvent<{th?:HTMLTableCellElement;action:'align'|'hide'|'freeze';align?:ExcelAlign}>).detail;
      if(!detail?.th)return;
      const match=snapshot.headers.find(h=>h.cell===detail.th);
      if(!match)return;
      if(detail.action==='align')setColumnAlign(match.column,detail.align);
      else if(detail.action==='hide')toggleHiddenCol(match.column);
      else if(detail.action==='freeze')toggleFreeze(visualPosition(match));
    };

    const resizeTarget=(event:MouseEvent)=>{
      const resizer=(event.target as HTMLElement|null)?.closest('[data-excel-resizer]');
      const th=resizer?.closest('th');
      if(!resizer||!th||th.closest('table')!==element)return;
      const match=snapshot.headers.find(h=>h.cell===th);
      if(!match)return;
      event.preventDefault();
      event.stopPropagation();
      return {resizer,th,column:match.column};
    };

    const onMouseDown=(event:MouseEvent)=>{
      const target=event.target as HTMLElement|null;
      dragBlockedRef.current=!!target?.closest('[data-excel-resizer],button,a,input,select,textarea,[data-excel-ui]');
      const resize=resizeTarget(event);
      if(!resize)return;
      const {resizer,th,column}=resize;
      resizer.classList.add('is-resizing');
      const startX=event.clientX;
      const startWidth=Math.max(48,Math.round(th.getBoundingClientRect().width));
      const cols=Array.from(element.querySelectorAll(':scope > colgroup > col')) as HTMLTableColElement[];
      const colEl=findColElement(cols,column);
      const startTableW=cols.length?Math.round(element.getBoundingClientRect().width):0;
      let latestWidth=startWidth;

      const onMove=(moveEvent:MouseEvent)=>{
        latestWidth=Math.max(56,Math.min(900,Math.round(startWidth+(moveEvent.clientX-startX))));
        applyColumnWidth(th,colEl,latestWidth,true);
        if(colEl&&startTableW>0)element.style.width=`${Math.max(300,startTableW+(latestWidth-startWidth))}px`;
      };
      const onUp=()=>{
        resizer.classList.remove('is-resizing');
        window.removeEventListener('mousemove',onMove);
        window.removeEventListener('mouseup',onUp);
        if(latestWidth!==startWidth){
          updatePrefs(prev=>({...prev,widths:{...prev.widths,[column]:latestWidth}}));
        }
      };
      window.addEventListener('mousemove',onMove);
      window.addEventListener('mouseup',onUp);
    };

    const onDblClick=(event:MouseEvent)=>{
      const resize=resizeTarget(event);
      if(!resize)return;
      updatePrefs(prev=>{
        if(!(resize.column in prev.widths))return prev;
        const next={...prev.widths};
        delete next[resize.column];
        return {...prev,widths:next};
      });
    };

    let dragSrcCol:number|null=null;
    let dragOverTh:HTMLTableCellElement|null=null;
    let dragSide:'before'|'after'='before';

    const dragHeader=(event:DragEvent,fallback:HTMLTableCellElement|null=null)=>{
      const target=event.target as HTMLElement|null;
      const th=target?.closest<HTMLTableCellElement>('th[data-excel-draggable="1"]')||fallback;
      const row=element.tHead?.rows[0];
      if(!th||!row||th.closest('table')!==element)return;
      return {th,cells:Array.from(row.cells)};
    };

    const clearDrop=()=>{
      dragOverTh?.removeAttribute('data-excel-drop');
      dragOverTh=null;
    };

    const clearDragVisuals=()=>{
      element.querySelectorAll('th[data-excel-dragging],th[data-excel-drop]').forEach(node=>{
        node.removeAttribute('data-excel-dragging');
        node.removeAttribute('data-excel-drop');
      });
      dragSrcCol=null;
      dragOverTh=null;
    };

    const onDragStart=(event:DragEvent)=>{
      const header=dragHeader(event);
      if(!header||dragBlockedRef.current||!isSimpleReorderableTable(element)){
        event.preventDefault();
        return;
      }
      const {th,cells}=header;
      indexOriginalColumns(cells);
      const srcCol=origColOf(th,cells.indexOf(th));
      dragSrcCol=srcCol;
      th.setAttribute('data-excel-dragging','1');
      if(event.dataTransfer){
        event.dataTransfer.effectAllowed='move';
        try{event.dataTransfer.setData('text/plain',String(srcCol));}catch{}
      }
    };

    const onDragOver=(event:DragEvent)=>{
      if(dragSrcCol===null)return;
      const header=dragHeader(event);
      if(!header)return;
      const {th,cells}=header;
      const targetCol=origColOf(th,cells.indexOf(th));
      if(targetCol===dragSrcCol)return clearDrop();
      event.preventDefault();
      if(event.dataTransfer)event.dataTransfer.dropEffect='move';
      const rect=th.getBoundingClientRect();
      const side:'before'|'after'=event.clientX<rect.left+rect.width/2?'before':'after';
      if(dragOverTh&&dragOverTh!==th)dragOverTh.removeAttribute('data-excel-drop');
      dragOverTh=th;
      dragSide=side;
      th.setAttribute('data-excel-drop',side);
    };

    const onDragLeave=(event:DragEvent)=>{
      if(dragSrcCol===null)return;
      const related=event.relatedTarget as Node|null;
      if(related&&element.tHead?.contains(related))return;
      clearDrop();
    };

    const onDrop=(event:DragEvent)=>{
      if(dragSrcCol===null)return;
      const header=dragHeader(event,dragOverTh);
      const srcCol=dragSrcCol;
      const side=dragSide;
      clearDragVisuals();
      if(!header||header.cells.length<2)return;
      const {th,cells}=header;
      const targetCol=origColOf(th,cells.indexOf(th));
      if(targetCol===srcCol)return;
      event.preventDefault();
      const withoutSrc=cells.map(origColOf).filter(c=>c!==srcCol);
      const targetIdx=withoutSrc.indexOf(targetCol);
      if(targetIdx<0)return;
      withoutSrc.splice(side==='after'?targetIdx+1:targetIdx,0,srcCol);
      updatePrefs(prev=>({...prev,colOrder:isIdentityOrder(withoutSrc)?[]:withoutSrc}));
    };

    const onDragEnd=()=>{
      dragBlockedRef.current=false;
      clearDragVisuals();
    };

    element.addEventListener('wheel',onWheel,{passive:false});
    element.addEventListener('click',onClick);
    element.addEventListener('contextmenu',onContextMenu);
    element.addEventListener('mousedown',onMouseDown);
    element.addEventListener('dblclick',onDblClick);
    element.addEventListener('dragstart',onDragStart);
    element.addEventListener('dragover',onDragOver);
    element.addEventListener('dragleave',onDragLeave);
    element.addEventListener('drop',onDrop);
    element.addEventListener('dragend',onDragEnd);
    element.addEventListener('doon-excel-col-action',onExternalColAction);
    return()=>{
      clearDragVisuals();
      element.removeEventListener('wheel',onWheel);
      element.removeEventListener('click',onClick);
      element.removeEventListener('contextmenu',onContextMenu);
      element.removeEventListener('mousedown',onMouseDown);
      element.removeEventListener('dblclick',onDblClick);
      element.removeEventListener('dragstart',onDragStart);
      element.removeEventListener('dragover',onDragOver);
      element.removeEventListener('dragleave',onDragLeave);
      element.removeEventListener('drop',onDrop);
      element.removeEventListener('dragend',onDragEnd);
      element.removeEventListener('doon-excel-col-action',onExternalColAction);
    };
  },[enhance,snapshot,getMarkIndex,updatePrefs,toggleHiddenCol,setColumnAlign,toggleFreeze]);

  useEffect(()=>{
    if(!contextMenu&&!selectedCells.length)return;
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        setContextMenu(null);
        clearSelectedCells();
      }
    };
    const onPointerDown=(event:MouseEvent)=>{
      if(!contextMenu)return;
      const target=event.target as HTMLElement|null;
      if(!target?.closest('.excel-context-menu'))setContextMenu(null);
    };
    window.addEventListener('keydown',onKey);
    window.addEventListener('mousedown',onPointerDown);
    return()=>{
      window.removeEventListener('keydown',onKey);
      window.removeEventListener('mousedown',onPointerDown);
    };
  },[contextMenu,selectedCells.length,clearSelectedCells]);

  const total=useMemo(()=>filterModel?.total??snapshot.groups.reduce((sum,group)=>sum+group.values.length,0),[filterModel?.total,snapshot]);
  const filteredCount=filterModel&&'filteredCount' in filterModel?filterModel.filteredCount:filterModel?.rows.length;
  const visible=useMemo(()=>filteredCount??(hiddenGroups?total-[...hiddenGroups].reduce((sum,group)=>sum+group.values.length,0):total),[filteredCount,hiddenGroups,total]);
  const hasCustomPrefs=!isDefaultExcelPrefs(prefs);
  const showViewBar=enhance&&snapshot.headers.length>=2;
  const hiddenCount=prefs.hidden.filter(col=>snapshot.headers.some(h=>h.column===col)).length;

  const selectionSummary=useMemo(()=>{
    if(!selectedCells.length)return null;
    const texts=selectedCells.map(cell=>normalizeExcelValue(cellText(cell)));
    return {texts,...summarizeSelectedTexts(texts)};
  },[selectedCells]);

  const copyWithFeedback=useCallback(async(text:string,source:'table'|'sel')=>{
    if(!await copyPlainText(text))return;
    setCopiedState(source);
    window.setTimeout(()=>setCopiedState(s=>s===source?'idle':s),source==='table'?1800:1500);
  },[]);

  const handleCopyVisibleTable=useCallback(()=>{
    const hiddenSet=new Set(prefs.hidden);
    const visibleHeaders=snapshot.headers.filter(h=>!hiddenSet.has(h.column));
    const lines:string[]=[toTsvLine(visibleHeaders.map(h=>h.label))];
    for(const group of snapshot.groups){
      if(hiddenGroups?.has(group))continue;
      for(const values of group.values){
        lines.push(toTsvLine(visibleHeaders.map(h=>values[h.column]??'')));
      }
    }
    return copyWithFeedback(lines.join('\n'),'table');
  },[prefs.hidden,snapshot,hiddenGroups,copyWithFeedback]);

  const handleAddCondRule=useCallback(()=>{
    const value=condDraft.op==='empty'?'':condDraft.value.trim();
    if(prefs.condRules.length>=EXCEL_RULE_LIMIT||(condDraft.op!=='empty'&&!value))return;
    const rule:ExcelCondRule={
      id:`r_${Date.now().toString(36)}`,
      ...condDraft,
      value,
    };
    updatePrefs(prev=>({...prev,condRules:[...prev.condRules,rule]}));
    setCondDraft(prev=>({...prev,value:''}));
  },[condDraft,prefs.condRules.length,updatePrefs]);

  const setRowMark=useCallback((rowKey:string,color:ExcelMarkColor|null)=>{
    updatePrefs(prev=>{
      const nextMarks={...prev.rowMarks};
      if(color===null)delete nextMarks[rowKey];else nextMarks[rowKey]=color;
      return {...prev,rowMarks:nextMarks};
    });
  },[updatePrefs]);

  const dialogContainer=table.current?.closest('dialog')||undefined;

  const viewBarNode=showViewBar?<div data-excel-ui="" className={'excel-view-bar'+(toolbarContainer?' is-inlined':'')} role="toolbar" aria-label="表格个人视图工具栏">
      <div className="excel-view-segment" role="group" aria-label="表格风格">
        {([['grid','网格'],['minimal','横线'],['zebra','斑马纹']] as Array<[ExcelTableStyle,string]>).map(([value,text])=>
          <button key={value} type="button" className={prefs.style===value?'is-active':''} onClick={()=>updatePrefs(p=>({...p,style:value}))}>{text}</button>
        )}
      </div>
      <button type="button" className={'excel-view-btn'+(prefs.density==='compact'?' is-active':'')} title="切换紧凑/标准行高" onClick={()=>updatePrefs(p=>({...p,density:p.density==='compact'?'normal':'compact'}))}>
        <IconRows size={13}/><span>{prefs.density==='compact'?'紧凑':'标准'}</span>
      </button>
      <button type="button" className={'excel-view-btn'+(prefs.wrap?' is-active':'')} title="开启/关闭单元格自动换行" onClick={()=>updatePrefs(p=>({...p,wrap:!p.wrap}))}>
        <IconWrap size={13}/><span>换行</span>
      </button>

      <button type="button" className={'excel-view-btn'+(prefs.frozenCount>0?' is-active':'')} title={prefs.frozenCount>0?`当前已冻结前 ${prefs.frozenCount} 列，点击取消冻结`:'快速冻结前 1 列（也可点击任意表头 ▾ 冻结至指定列）'} onClick={()=>updatePrefs(p=>({...p,frozenCount:p.frozenCount>0?0:1}))}>
        {prefs.frozenCount>0?<IconPinOff size={13}/>:<IconPin size={13}/>}<span>{prefs.frozenCount>0?`已冻结 ${prefs.frozenCount} 列`:'冻结首列'}</span>
      </button>

      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={'excel-view-btn'+(hiddenCount>0?' is-active':'')} title="显示或隐藏列（仅影响个人视图）">
            <IconColumns size={13}/><span>列{hiddenCount>0?` ${snapshot.headers.length-hiddenCount}/${snapshot.headers.length}`:''}</span>
          </button>
        </PopoverTrigger>
        <PopoverPrimitive.Portal container={dialogContainer}>
          <PopoverPrimitive.Content data-excel-ui="" className="excel-view-popover" align="start" sideOffset={6} collisionPadding={12}>
            <div className="excel-view-popover-head">
              <strong>显示列</strong>
              <div style={{display:'inline-flex',gap:8,alignItems:'center'}}>
                {prefs.colOrder.length>0&&<button type="button" onClick={()=>updatePrefs(p=>({...p,colOrder:[]}))}>恢复默认列序</button>}
                {hiddenCount>0&&<button type="button" onClick={()=>updatePrefs(p=>({...p,hidden:[]}))}>全部显示</button>}
              </div>
            </div>
            <div className="excel-view-col-list">
              {snapshot.headers.map(h=>{
                const checked=!prefs.hidden.includes(h.column);
                return <label key={h.column}><input type="checkbox" checked={checked} onChange={()=>toggleHiddenCol(h.column)}/><span>{h.label}</span></label>;
              })}
            </div>
            <small className="excel-filter-hint">提示：点击表头 ▾ 可单独设置对齐、冻结列或隐藏；右键数据行可标记个人底色。</small>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </Popover>

      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={'excel-view-btn'+(prefs.condRules.length>0?' is-active':'')} title="按条件自动标记柔和底色（仅本地视图，不改数据）">
            <IconPalette size={13}/><span>底色规则{prefs.condRules.length>0?` (${prefs.condRules.length})`:''}</span>
          </button>
        </PopoverTrigger>
        <PopoverPrimitive.Portal container={dialogContainer}>
          <PopoverPrimitive.Content data-excel-ui="" className="excel-view-popover excel-cond-popover" align="start" sideOffset={6} collisionPadding={12}>
            <div className="excel-view-popover-head">
              <strong>个人条件底色</strong>
              {prefs.condRules.length>0&&<button type="button" onClick={()=>updatePrefs(p=>({...p,condRules:[]}))}>清空规则</button>}
            </div>
            <small className="excel-filter-hint">命中条件的行自动呈现柔和底色，仅保存在本机，不影响原始数据或他人视图。</small>
            {prefs.condRules.length>0&&<div className="excel-cond-list">
              {prefs.condRules.map(rule=>{
                const colName=snapshot.headers.find(h=>h.column===rule.column)?.label||`列 ${rule.column+1}`;
                const opLabel=EXCEL_COND_OPS.find(([k])=>k===rule.op)?.[1]||rule.op;
                return <div key={rule.id} className="excel-cond-item">
                  <span className={`excel-swatch excel-swatch-${rule.color}`} aria-hidden="true"/>
                  <span className="excel-cond-desc" title={`${colName} ${opLabel} ${rule.value}`}>{colName} {opLabel}{rule.op==='empty'?'':`「${rule.value}」`}</span>
                  <button type="button" aria-label="删除规则" onClick={()=>updatePrefs(p=>({...p,condRules:p.condRules.filter(r=>r.id!==rule.id)}))}><IconTrash size={12}/></button>
                </div>;
              })}
            </div>}
            {prefs.condRules.length<EXCEL_RULE_LIMIT&&<div className="excel-cond-form">
              <div className="excel-cond-row">
                <select aria-label="规则字段" value={condDraft.column} onChange={e=>setCondDraft(p=>({...p,column:Number(e.target.value)}))}>
                  {snapshot.headers.map(h=><option key={h.column} value={h.column}>{h.label}</option>)}
                </select>
                <select aria-label="规则条件" value={condDraft.op} onChange={e=>setCondDraft(p=>({...p,op:e.target.value as ExcelCondOp}))}>
                  {EXCEL_COND_OPS.map(([k,v])=><option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              {condDraft.op!=='empty'&&<input type="text" placeholder="输入关键词或数值（如：逾期 / 1000）" value={condDraft.value} onChange={e=>setCondDraft(p=>({...p,value:e.target.value}))} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();handleAddCondRule();}}}/>}
              <div className="excel-cond-colors">
                <div className="excel-swatch-group" role="group" aria-label="底色选择">
                  {EXCEL_MARK_COLORS.map(c=>
                    <button key={c} type="button" className={`excel-swatch-btn excel-swatch-${c}${condDraft.color===c?' is-selected':''}`} title={EXCEL_MARK_LABELS[c]} aria-label={EXCEL_MARK_LABELS[c]} onClick={()=>setCondDraft(p=>({...p,color:c}))}/>
                  )}
                </div>
                <button type="button" className="excel-cond-add" disabled={condDraft.op!=='empty'&&!condDraft.value.trim()} onClick={handleAddCondRule}>
                  <IconPlus size={12}/><span>添加</span>
                </button>
              </div>
            </div>}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </Popover>

      <button type="button" className="excel-view-btn" title="复制当前筛选后可见表格（可直接粘贴到 Excel）" onClick={handleCopyVisibleTable}>
        <IconCopy size={13}/><span>{copiedState==='table'?'已复制':'复制表'}</span>
      </button>

      {hasCustomPrefs||sort?<button type="button" className="excel-view-btn excel-view-reset" title="恢复此表默认视图（清除排序、对齐、列宽、冻结、隐藏、规则与行标记）" onClick={()=>{updatePrefs(()=>({...DEFAULT_EXCEL_PREFS}));setSort(null);clearSelectedCells();}}>
        <IconReset size={12}/><span>重置视图</span>
      </button>:null}

      <span className="excel-view-tip">拖动表头换列 · 拖边缘调宽 · Shift+滚轮横滑 · 右键行标色</span>
    </div>:null;

  return <>
    {viewBarNode&&(toolbarContainer?createPortal(viewBarNode,toolbarContainer):viewBarNode)}

    <table
      {...props}
      ref={bind}
      data-excel-style={enhance?prefs.style:undefined}
      data-excel-density={enhance?prefs.density:undefined}
      data-excel-wrap={enhance&&prefs.wrap?'1':undefined}
      className={['excel-table',(filterModel||!enhance)&&'excel-table-windowed',className].filter(Boolean).join(' ')}
    >
      {children}
      {active&&<tbody data-excel-ui="" className="excel-filter-status"><tr><td colSpan={snapshot.columns}><span role="status">{visible===0?'没有匹配记录 · ':''}已筛选 {visible} / {total} 条</span><button type="button" disabled={filterDisabled} onClick={clearFilters}>清除全部筛选</button><div className="excel-filter-summary">{Object.entries(activeFilters).map(([column,filter])=><span key={column} title={describeExcelFilter(filter)}>{snapshot.headers.find(header=>header.column===Number(column))?.label||'字段 '+(Number(column)+1)}：{describeExcelFilter(filter)}</span>)}</div></td></tr></tbody>}
    </table>

    {enhance&&snapshot.headers.filter((header):header is Header&{host:HTMLSpanElement}=>!!header.host).map(header=>createPortal(
      <ColumnFilter
        label={header.label}
        column={header.column}
        getOptions={filterModel&&'values' in filterModel?filterModel.values:domOptions}
        loadValues={filterModel&&'loadValues' in filterModel?filterModel.loadValues:undefined}
        selected={activeFilters[header.column]}
        onChange={values=>setFilter(header.column,values)}
        disabled={filterDisabled}
        container={header.cell.closest('dialog')||undefined}
        align={prefs.aligns[header.column]}
        onAlignChange={nextAlign=>setColumnAlign(header.column,nextAlign)}
        sortDir={sort?.column===header.column?sort.dir:undefined}
        onSortChange={canDomSort||filterModel?.sort?dir=>setSort(dir?{column:header.column,dir}:null):undefined}
        isFrozenEdge={prefs.frozenCount===visualPosition(header)}
        onToggleFreeze={()=>toggleFreeze(visualPosition(header))}
        onHideColumn={()=>toggleHiddenCol(header.column)}
        canHide={snapshot.headers.length-prefs.hidden.length>1}
      />,
      header.host,
      String(header.column)+':'+header.label,
    ))}

    {contextMenu&&typeof document!=='undefined'&&createPortal(
      <div data-excel-ui="" className="excel-context-menu" style={{left:contextMenu.x,top:contextMenu.y}} role="menu">
        <div className="excel-context-section-label">个人行底色标记（仅本机可见）</div>
        <div className="excel-context-swatches">
          <button type="button" className={'excel-swatch-btn excel-swatch-none'+(!contextMenu.currentMark?' is-selected':'')} title="无底色" onClick={()=>{setRowMark(contextMenu.rowKey,null);setContextMenu(null);}}>×</button>
          {EXCEL_MARK_COLORS.map(c=>
            <button key={c} type="button" className={`excel-swatch-btn excel-swatch-${c}${contextMenu.currentMark===c?' is-selected':''}`} title={EXCEL_MARK_LABELS[c]} onClick={()=>{setRowMark(contextMenu.rowKey,c);setContextMenu(null);}}/>
          )}
        </div>
        <div className="excel-context-sep"/>
        <button type="button" className="excel-context-item" onClick={()=>{void copyPlainText(contextMenu.cellValue);setContextMenu(null);}}>
          <IconCopy size={13}/><span>复制此单元格</span>
        </button>
        <button type="button" className="excel-context-item" onClick={()=>{void copyPlainText(toTsvLine(contextMenu.rowValues));setContextMenu(null);}}>
          <IconCopy size={13}/><span>复制整行（Excel 格式）</span>
        </button>
        {snapshot.headers.some(h=>h.column===contextMenu.column)&&snapshot.headers.length-prefs.hidden.length>1&&<button type="button" className="excel-context-item" onClick={()=>{toggleHiddenCol(contextMenu.column);setContextMenu(null);}}>
          <IconEyeOff size={13}/><span>隐藏「{contextMenu.columnLabel}」列</span>
        </button>}
      </div>,
      dialogContainer||document.body,
    )}

    {selectionSummary&&typeof document!=='undefined'&&createPortal(
      <div data-excel-ui="" className="excel-summary-pill" role="status" aria-live="polite">
        <span>已选 <strong>{selectionSummary.count}</strong> 格</span>
        {selectionSummary.numericCount>0&&<>
          <span className="excel-summary-sep">·</span>
          <span>数值 <strong>{selectionSummary.numericCount}</strong></span>
          <span className="excel-summary-sep">·</span>
          <span>求和 <strong>{selectionSummary.sum.toLocaleString('zh-CN',{maximumFractionDigits:4})}</strong></span>
          <span className="excel-summary-sep">·</span>
          <span>均值 <strong>{selectionSummary.avg.toLocaleString('zh-CN',{maximumFractionDigits:4})}</strong></span>
        </>}
        <button type="button" onClick={()=>copyWithFeedback(selectionSummary.texts.join('\t'),'sel')}>{copiedState==='sel'?'已复制':'复制'}</button>
        <button type="button" className="excel-summary-close" aria-label="清除选择" title="清除选择 (Esc)" onClick={clearSelectedCells}><IconClose size={13}/></button>
      </div>,
      dialogContainer||document.body,
    )}
  </>;
}
