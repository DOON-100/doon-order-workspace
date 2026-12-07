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
import {normalizeExcelValue,matchesExcelFilters,excelConditionError,describeExcelFilter,type ExcelColumnFilter,type ExcelCondition,type ExcelFilters} from '@/lib/excel-filters';
import {
  compareExcelValues,
  copyPlainText,
  DEFAULT_EXCEL_PREFS,
  EXCEL_COND_OPS,
  EXCEL_MARK_LABELS,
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
import './excel-table.css';

export {normalizeExcelValue,matchesExcelFilters} from '@/lib/excel-filters';
export type {ExcelColumnFilter,ExcelCondition,ExcelFilters} from '@/lib/excel-filters';
export type ExcelSortState={column:number;dir:'asc'|'desc'}|null;
export type ExcelFilterModel<T=unknown>={
  rows:T[];
  total:number;
  filters:ExcelFilters;
  setFilter:(column:number,values:ExcelColumnFilter|null)=>void;
  clearFilters:()=>void;
  values:(column:number)=>string[];
  sort?:{value:ExcelSortState;set:(value:ExcelSortState)=>void};
};
const unique=(values:string[])=>[...new Set(values)].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}));

/** Filter the complete authorized list before a caller paginates or virtualizes it. */
export function useExcelColumnFilters<T>(records:T[],getValues:(row:T)=>unknown[]):ExcelFilterModel<T> {
  const [filters,setFilters]=useState<ExcelFilters>({});
  const prepared=useMemo(()=>records.map(row=>({row,values:getValues(row)})),[records,getValues]);
  const rows=useMemo(()=>prepared.filter(entry=>matchesExcelFilters(entry.values,filters)).map(entry=>entry.row),[prepared,filters]);
  const setFilter=useCallback((column:number,values:ExcelColumnFilter|null)=>setFilters(previous=>{
    const next={...previous};
    if(values===null)delete next[column];else next[column]=Array.isArray(values)?[...new Set(values.map(normalizeExcelValue))]:{...values};
    return next;
  }),[]);
  const clearFilters=useCallback(()=>setFilters(previous=>Object.keys(previous).length?{}:previous),[]);
  const values=useCallback((column:number)=>unique(prepared.map(entry=>normalizeExcelValue(entry.values[column]))),[prepared]);
  return {rows,total:records.length,filters,setFilter,clearFilters,values};
}

type Header={cell:HTMLTableCellElement;host:HTMLSpanElement|null;column:number;label:string;externalFilter?:boolean};
type RowGroup={rows:HTMLTableRowElement[];values:string[][]};
type Snapshot={headers:Header[];groups:RowGroup[];columns:number};
const emptySnapshot:Snapshot={headers:[],groups:[],columns:1};

/** Read displayed values, including current editors, without invoking a cell component. */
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
  const seen=new Set<number>();
  const out:number[]=[];
  for(const col of order){
    if(Number.isInteger(col)&&col>=0&&col<totalCols&&!seen.has(col)){
      seen.add(col);
      out.push(col);
    }
  }
  for(let col=0;col<totalCols;col++){
    if(!seen.has(col))out.push(col);
  }
  return out;
}

function isIdentityOrder(order:number[]):boolean {
  return order.every((v,i)=>v===i);
}

function ensureOrigColTags(items:Element[],totalCols:number):boolean {
  if(items.length!==totalCols)return false;
  let valid=true;
  const seen=new Set<number>();
  for(const item of items){
    const raw=item.getAttribute('data-excel-orig-col');
    if(raw===null){valid=false;break;}
    const n=Number(raw);
    if(!Number.isInteger(n)||n<0||n>=totalCols||seen.has(n)){valid=false;break;}
    seen.add(n);
  }
  if(!valid){
    items.forEach((item,idx)=>item.setAttribute('data-excel-orig-col',String(idx)));
  }
  return true;
}

function reorderElementsByOrder(parent:Element,items:Element[],targetOrder:number[]):boolean {
  if(items.length!==targetOrder.length)return false;
  const byOrig=new Map<number,Element>();
  items.forEach((item,idx)=>byOrig.set(origColOf(item,idx),item));
  if(byOrig.size!==targetOrder.length)return false;
  let same=true;
  for(let i=0;i<targetOrder.length;i++){
    if(items[i]!==byOrig.get(targetOrder[i])){same=false;break;}
  }
  if(same)return false;
  for(const col of targetOrder){
    const el=byOrig.get(col);
    if(el)parent.appendChild(el);
  }
  return true;
}

function findColElement(cols:HTMLTableColElement[],origCol:number):HTMLTableColElement|undefined {
  return cols.find((col,idx)=>origColOf(col,idx)===origCol);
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
        // Some workspaces keep a second row of existing filter <td>s in thead.
        // Only actual header cells define the business field labels.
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
    // Selection checkboxes are commands, not business fields (unless external PMC filter trigger is present).
    if(!label||(!hasExternal&&cell.querySelector('input[type="checkbox"],[role="checkbox"]')))continue;
    if(hasExternal){
      headers.push({cell,host:null,column,label,externalFilter:true});
      continue;
    }
    let host=Array.from(cell.children).find(child=>child.hasAttribute('data-excel-header-host')) as HTMLSpanElement|undefined;
    if(!host){host=document.createElement('span');host.setAttribute('data-excel-header-host','');host.setAttribute('data-excel-ui','');host.className='excel-header-filter';cell.appendChild(host);}
    headers.push({cell,host,column,label});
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
      const values:string[]=[],occupied=new Set<number>();
      for(const [column,span] of spans){values[column]=span.value;occupied.add(column);if(--span.remaining<=0)spans.delete(column);}
      let column=0;
      for(const cell of cells){
        while(occupied.has(column))column++;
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
      // Connected merged rows remain one unit, preserving the meaning of rowspans.
      if(!group||rowIndex>joinedUntil){group={rows:[],values:[]};groups.push(group);}
      group.rows.push(row);group.values.push(values);
      joinedUntil=Math.max(joinedUntil,...cells.map(cell=>rowIndex+cell.rowSpan-1));
    }
  }
  return {headers,groups,columns};
}
function sameSnapshot(a:Snapshot,b:Snapshot):boolean {
  return a.columns===b.columns&&a.headers.length===b.headers.length&&a.groups.length===b.groups.length&&
    a.headers.every((header,index)=>{const next=b.headers[index];return header.host===next.host&&header.column===next.column&&header.label===next.label;})&&
    a.groups.every((group,index)=>{const next=b.groups[index];return group.rows.length===next.rows.length&&group.rows.every((row,i)=>row===next.rows[i])&&JSON.stringify(group.values)===JSON.stringify(next.values);});
}

/** Iterate every visual cell with its starting column index across a section (thead/tbody). */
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
  options:string[];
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
  options,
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
  const [open,setOpen]=useState(false),[search,setSearch]=useState(''),[draft,setDraft]=useState<string[]>([]);
  const [mode,setMode]=useState<'values'|'condition'>('values'),[condition,setCondition]=useState<ExcelCondition>(initialCondition('text'));
  const choices=unique([...options,...(Array.isArray(selected)?selected:[])]);
  const shown=choices.filter(value=>(value||'（空白）').toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const problem=mode==='condition'?excelConditionError(condition):'';
  const updateBound=(key:'value'|'to',value:string)=>setCondition(previous=>({...previous,[key]:value} as ExcelCondition));
  const begin=(next:boolean)=>{setOpen(next);if(next){setSearch('');setDraft(Array.isArray(selected)?[...selected]:[...options]);setMode(selected&&!Array.isArray(selected)?'condition':'values');setCondition(selected&&!Array.isArray(selected)?{...selected}:initialCondition('text'));}};
  const toggleAlign=(next:ExcelAlign)=>onAlignChange(align===next?undefined:next);
  return <Popover open={open&&!disabled} onOpenChange={begin}>
    <PopoverTrigger asChild><button type="button" disabled={disabled} className={'excel-filter-trigger'+(selected!==undefined?' is-filtered':'')+(sortDir?' is-sorted':'')} aria-label={'筛选'+label} title={label+(selected===undefined?'：列设置、排序与筛选':'：'+describeExcelFilter(selected))} onClick={event=>event.stopPropagation()}>{selected!==undefined?<Filter size={12} aria-hidden="true"/>:sortDir==='asc'?<IconSortAsc size={12}/>:sortDir==='desc'?<IconSortDesc size={12}/>:<ChevronDown size={12} aria-hidden="true"/>}</button></PopoverTrigger>
    <PopoverPrimitive.Portal container={container}><PopoverPrimitive.Content data-excel-ui="" className="excel-filter-popover" align="start" sideOffset={6} collisionPadding={12} aria-label={'筛选'+label} onClick={event=>event.stopPropagation()}>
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
      {mode==='values'?<>
      <input type="search" aria-label={'搜索'+label+'筛选值'} placeholder="搜索筛选值" value={search} onChange={event=>setSearch(event.target.value)}/>
      <div className="excel-filter-select-actions"><button type="button" onClick={()=>setDraft([...choices])}>全选</button><button type="button" onClick={()=>setDraft(choices.filter(value=>!draft.includes(value)))}>反选</button>{search&&<button type="button" onClick={()=>setDraft([...shown])}>仅选搜索结果</button>}<button type="button" onClick={()=>setDraft([])}>全不选</button></div>
      <div className="excel-filter-options">{shown.map(value=><label key={value} title={value||'（空白）'}><input type="checkbox" checked={draft.includes(value)} onChange={event=>setDraft(previous=>event.target.checked?[...previous,value]:previous.filter(item=>item!==value))}/><span>{value||'（空白）'}</span></label>)}{!shown.length&&<p>没有匹配的值</p>}</div>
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
      <div className="excel-filter-confirm"><button type="button" onClick={()=>setOpen(false)}>取消</button><button type="button" disabled={!!problem} onClick={()=>{if(disabled||problem)return;onChange(mode==='condition'?condition:options.length>0&&options.every(value=>draft.includes(value))?null:draft);setOpen(false);}}>确定</button></div>
    </PopoverPrimitive.Content></PopoverPrimitive.Portal>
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

const MARK_COLORS:ExcelMarkColor[]=['yellow','red','blue','green'];

export type ExcelTableProps=ComponentProps<'table'>&{filterModel?:ExcelFilterModel;enhance?:boolean;filterDisabled?:boolean;toolbarContainer?:HTMLElement|null};
function assignRef(ref:Ref<HTMLTableElement>|undefined,value:HTMLTableElement|null){if(typeof ref==='function')ref(value);else if(ref)ref.current=value;}

/** A native table with read-only Excel-style filtering & personal view extensions; its business children stay intact. */
export function ExcelTable({children,className,filterModel,enhance=true,filterDisabled=false,toolbarContainer,ref,...props}:ExcelTableProps){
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
  const setFilter=filterModel?.setFilter||((column:number,values:ExcelColumnFilter|null)=>setFilters(previous=>{const next={...previous};if(values===null)delete next[column];else next[column]=values;return next;}));
  const clearFilters=filterModel?.clearFilters||(()=>setFilters({}));
  const controller=useRef({clearFilters});controller.current={clearFilters};
  const bind=useCallback((value:HTMLTableElement|null)=>{table.current=value;assignRef(ref,value);},[ref]);

  const storageKey=useMemo(()=>{
    if(!schemaKey||typeof window==='undefined')return '';
    return makeExcelPrefsKey(window.location.pathname,schemaKey);
  },[schemaKey]);

  // Load personal preferences whenever the table schema changes.
  useEffect(()=>{
    if(!storageKey)return;
    setPrefs(loadExcelPrefs(storageKey));
  },[storageKey]);

  const updatePrefs=useCallback((updater:(prev:ExcelTablePrefs)=>ExcelTablePrefs)=>{
    setPrefs(prev=>{
      const next=updater(prev);
      if(storageKey)saveExcelPrefs(storageKey,next);
      return next;
    });
  },[storageKey]);

  // Keep condDraft.column valid when headers change.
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
    scan.current=update;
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
    element.addEventListener('input',schedule);element.addEventListener('change',schedule);update();
    return()=>{
      disposed=true;observer.disconnect();cancelAnimationFrame(frame);scan.current=()=>{};
      element.removeEventListener('input',schedule);element.removeEventListener('change',schedule);
      element.querySelectorAll('.excel-filtered-row').forEach(row=>{if(row.closest('table')===element)row.classList.remove('excel-filtered-row');});
      element.querySelectorAll('[data-excel-header-host]').forEach(host=>{if(host.closest('table')===element)host.remove();});
    };
  },[enhance]);
  useLayoutEffect(()=>{scan.current();},[children]);

  // Apply filter visibility.
  useLayoutEffect(()=>{
    if(!enhance)return;
    for(const group of snapshot.groups){
      const hidden=!filterModel&&!group.values.some(values=>matchesExcelFilters(values,activeFilters));
      for(const row of group.rows)row.classList.toggle('excel-filtered-row',hidden);
    }
  },[snapshot,activeFilters,filterModel,enhance]);

  // Apply DOM sorting for full-DOM (non-windowed) tables, keeping merged RowGroups atomic.
  const canDomSort=enhance&&!filterModel&&!className?.includes('excel-table-windowed');
  const everSorted=useRef(false);
  useLayoutEffect(()=>{
    const element=table.current;
    if(!element||!canDomSort||!snapshot.groups.length)return;
    if(!sort&&!everSorted.current)return;
    everSorted.current=true;
    // Record first-seen original order for each group's lead row.
    for(const group of snapshot.groups){
      const lead=group.rows[0];
      if(lead&&!origRowOrder.current.has(lead)){
        origRowOrder.current.set(lead,origRowSeq.current++);
      }
    }
    const byBody=new Map<HTMLTableSectionElement,RowGroup[]>();
    for(const group of snapshot.groups){
      const body=group.rows[0]?.parentElement;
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
        const ordered=[...groups].sort((a,b)=>{
          if(!sort)return (origRowOrder.current.get(a.rows[0])??0)-(origRowOrder.current.get(b.rows[0])??0);
          const cmp=compareExcelValues(a.values[0]?.[sort.column]??'',b.values[0]?.[sort.column]??'',sort.dir);
          if(cmp!==0)return cmp;
          return (origRowOrder.current.get(a.rows[0])??0)-(origRowOrder.current.get(b.rows[0])??0);
        });
        // Only touch DOM if order actually differs.
        const flatTarget=ordered.flatMap(g=>g.rows);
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

  // Track whether personal DOM attributes were ever applied so we can short-circuit default state with O(1) cost.
  const appliedDomPrefs=useRef(false);

  // Apply personal-view DOM attributes (column order, alignment, hidden columns, frozen columns, conditional & manual row highlights).
  useLayoutEffect(()=>{
    const element=table.current;
    if(!element||!enhance)return;
    const hasAligns=Object.keys(prefs.aligns).length>0;
    const hasHidden=prefs.hidden.length>0;
    const hasFrozen=prefs.frozenCount>0;
    const hasWidths=Object.keys(prefs.widths).length>0;
    const hasColOrder=prefs.colOrder.length>0;
    const hasRowHighlights=prefs.condRules.length>0||Object.keys(prefs.rowMarks).length>0;
    const hasAnyCellOrRowPrefs=hasAligns||hasHidden||hasFrozen||hasRowHighlights;

    const canReorder=isSimpleReorderableTable(element);
    const headRow=canReorder?element.tHead!.rows[0]:null;
    const headCells=headRow?Array.from(headRow.cells):[];
    const totalCols=headCells.length;

    // 0. Tag canonical column indices & mark simple headers draggable; apply custom column order in DOM.
    if(canReorder&&headRow&&totalCols>=2){
      ensureOrigColTags(headCells,totalCols);
      for(const th of headCells){
        if(!th.hasAttribute('data-excel-no-reorder')){
          if(th.getAttribute('draggable')!=='true')th.setAttribute('draggable','true');
          if(!th.hasAttribute('data-excel-draggable'))th.setAttribute('data-excel-draggable','1');
        }
      }
      if(hasColOrder||appliedColOrder.current){
        const targetOrder=hasColOrder?normalizeColOrder(prefs.colOrder,totalCols):Array.from({length:totalCols},(_,i)=>i);
        let headChanged=false;
        sortingDom.current=true;
        try{
          headChanged=reorderElementsByOrder(headRow,headCells,targetOrder);
          const colgroup=element.querySelector(':scope > colgroup');
          if(colgroup){
            const cgCols=Array.from(colgroup.querySelectorAll(':scope > col')) as HTMLTableColElement[];
            if(cgCols.length===totalCols&&cgCols.every(c=>c.span<=1)){
              ensureOrigColTags(cgCols,totalCols);
              reorderElementsByOrder(colgroup,cgCols,targetOrder);
            }
          }
          const reorderRows=(rows:HTMLTableRowElement[])=>{
            for(const row of rows){
              if(row.hasAttribute('data-excel-ui'))continue;
              const cells=Array.from(row.cells);
              if(cells.length!==totalCols)continue;
              if(cells.some(c=>c.colSpan>1||c.rowSpan>1))continue;
              ensureOrigColTags(cells,totalCols);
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
      }
    }

    const cols=Array.from(element.querySelectorAll(':scope > colgroup > col')) as HTMLTableColElement[];
    // Mount lightweight drag-to-resize handles on leaf header cells only (typically 5~20 cells, O(cols)).
    for(const h of snapshot.headers){
      let handle=Array.from(h.cell.children).find(child=>child.hasAttribute('data-excel-resizer')) as HTMLSpanElement|undefined;
      if(!handle){
        handle=document.createElement('span');
        handle.setAttribute('data-excel-resizer','');
        handle.setAttribute('data-excel-ui','');
        handle.className='excel-col-resizer';
        handle.title='拖动调整列宽（双击恢复默认）';
        h.cell.appendChild(handle);
      }
      if(hasWidths||appliedDomPrefs.current){
        const w=prefs.widths[h.column];
        const colEl=findColElement(cols,h.column);
        if(colEl){
          if(!colEl.hasAttribute('data-excel-orig-width'))colEl.setAttribute('data-excel-orig-width',colEl.style.width||'');
          if(w){
            colEl.style.width=`${w}px`;
            colEl.setAttribute('data-excel-resized','1');
          }else if(colEl.hasAttribute('data-excel-resized')){
            colEl.style.width=colEl.getAttribute('data-excel-orig-width')||'';
            colEl.removeAttribute('data-excel-resized');
          }
        }else{
          if(w){
            h.cell.style.width=`${w}px`;
            h.cell.style.minWidth=`${w}px`;
            h.cell.style.maxWidth=`${w}px`;
            h.cell.setAttribute('data-excel-resized','1');
          }else if(h.cell.hasAttribute('data-excel-resized')){
            h.cell.style.width='';
            h.cell.style.minWidth='';
            h.cell.style.maxWidth='';
            h.cell.removeAttribute('data-excel-resized');
          }
        }
      }
    }

    // Fast path: when user has no alignment/hide/freeze/row-highlight prefs and none were applied before,
    // skip the O(rows * cols) DOM traversal completely!
    if(!hasAnyCellOrRowPrefs&&!appliedDomPrefs.current){
      return;
    }
    appliedDomPrefs.current=hasAnyCellOrRowPrefs||hasWidths;

    const hiddenSet=new Set(prefs.hidden);
    const frozenCount=prefs.frozenCount;

    // 1. Compute sticky left offsets from visible leaf headers in visual order (supports reordered & leading columns).
    const stickyLeft=new Map<number,number>();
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
      let offset=0;
      for(let pos=0;pos<frozenCount&&pos<visualOrder.length;pos++){
        const {col,cell}=visualOrder[pos];
        if(hiddenSet.has(col))continue;
        if(!cell||cell.colSpan>1)break;
        if(cell.hasAttribute('data-excel-no-freeze'))continue;
        stickyLeft.set(col,offset);
        offset+=cell.getBoundingClientRect().width||cell.offsetWidth||0;
        lastFrozenCol=col;
      }
    }

    if(hasAligns||hasHidden||hasFrozen||!hasAnyCellOrRowPrefs){
      const applyCellPrefs=(cell:HTMLTableCellElement,gridCol:number)=>{
        const column=cell.colSpan===1&&cell.rowSpan===1?origColOf(cell,gridCol):gridCol;
        const align=cell.colSpan===1?prefs.aligns[column]:undefined;
        if(align)cell.setAttribute('data-excel-align',align);else if(cell.hasAttribute('data-excel-align'))cell.removeAttribute('data-excel-align');

        const isHidden=cell.colSpan===1&&hiddenSet.has(column);
        if(isHidden)cell.setAttribute('data-excel-hidden','1');else if(cell.hasAttribute('data-excel-hidden'))cell.removeAttribute('data-excel-hidden');

        const left=cell.colSpan===1&&!isHidden?stickyLeft.get(column):undefined;
        if(left!==undefined){
          cell.setAttribute('data-excel-sticky','1');
          cell.style.left=`${Math.round(left)}px`;
          if(column===lastFrozenCol)cell.setAttribute('data-excel-sticky-edge','1');else if(cell.hasAttribute('data-excel-sticky-edge'))cell.removeAttribute('data-excel-sticky-edge');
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
      if(!element.hasAttribute('data-excel-orig-table-width'))element.setAttribute('data-excel-orig-table-width',element.style.width||'');
      if(hasWidths){
        const totalW=cols.reduce((sum,col,idx)=>{
          const origCol=origColOf(col,idx);
          if(hiddenSet.has(origCol))return sum;
          const parsed=parseFloat(col.style.width||'0');
          return sum+(Number.isFinite(parsed)&&parsed>0?parsed:110);
        },0);
        if(totalW>0)element.style.width=`${Math.round(totalW)}px`;
      }else if(element.getAttribute('data-excel-orig-table-width')){
        element.style.width=element.getAttribute('data-excel-orig-table-width')||'';
      }
      cols.forEach((col,idx)=>{
        const origCol=origColOf(col,idx);
        if(hiddenSet.has(origCol))col.setAttribute('data-excel-hidden','1');else if(col.hasAttribute('data-excel-hidden'))col.removeAttribute('data-excel-hidden');
      });
    }

    // 2. Apply conditional formatting rules & personal manual row marks (skip if none & clean).
    if(hasRowHighlights||!hasAnyCellOrRowPrefs){
      let rowCounter=0;
      for(const group of snapshot.groups){
        group.rows.forEach((row,idx)=>{
          const values=group.values[idx]||group.values[0]||[];
          const rowKey=makeRowMarkKey(values,rowCounter++);
          const manualMark=prefs.rowMarks[rowKey];
          if(manualMark)row.setAttribute('data-excel-mark',manualMark);else if(row.hasAttribute('data-excel-mark'))row.removeAttribute('data-excel-mark');

          let condColor:ExcelMarkColor|undefined;
          for(const rule of prefs.condRules){
            if(matchExcelCondRule(values[rule.column]??'',rule)){
              condColor=rule.color;
              break;
            }
          }
          if(condColor)row.setAttribute('data-excel-cond',condColor);else if(row.hasAttribute('data-excel-cond'))row.removeAttribute('data-excel-cond');
        });
      }
    }
  },[snapshot,prefs,enhance]);

  // Clear stale selected cells if DOM nodes are detached.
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

  // Wire Shift+Wheel horizontal scroll, Ctrl/Cmd+Click multi-cell selection, and Row Context Menu.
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

    const onClick=(event:MouseEvent)=>{
      if(!(event.ctrlKey||event.metaKey))return;
      const target=event.target as HTMLElement|null;
      if(!target||target.closest('button,a,input,select,textarea,[data-excel-ui]'))return;
      const td=target.closest('td');
      if(!td||td.closest('table')!==element||td.closest('tbody[data-excel-ui]')||!td.closest('tbody'))return;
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
      const target=event.target as HTMLElement|null;
      if(!target||target.closest('input,textarea,select,a[href],[contenteditable="true"],[data-excel-ui]'))return;
      const td=target.closest('td');
      const tr=td?.closest('tr');
      if(!td||!tr||td.closest('table')!==element||td.closest('tbody[data-excel-ui]')||!td.closest('tbody'))return;

      // Locate row values & column index.
      let rowValues:string[]=[];
      let rowKey='';
      let counter=0;
      outer:for(const group of snapshot.groups){
        for(let i=0;i<group.rows.length;i++){
          const vals=group.values[i]||group.values[0]||[];
          const key=makeRowMarkKey(vals,counter++);
          if(group.rows[i]===tr){
            rowValues=vals;
            rowKey=key;
            break outer;
          }
        }
      }
      if(!rowKey)return;
      const colIndex=origColOf(td,Array.from(tr.cells).indexOf(td));
      const headerMatch=snapshot.headers.find(h=>h.column===colIndex);
      event.preventDefault();
      const menuW=228,menuH=210;
      const x=Math.min(event.clientX,Math.max(8,window.innerWidth-menuW-12));
      const y=Math.min(event.clientY,Math.max(8,window.innerHeight-menuH-12));
      setContextMenu({
        x,
        y,
        rowKey,
        currentMark:prefs.rowMarks[rowKey],
        cellValue:normalizeExcelValue(cellText(td)),
        rowValues,
        column:colIndex,
        columnLabel:headerMatch?.label||`第 ${colIndex+1} 列`,
      });
    };

    const onExternalColAction=(event:Event)=>{
      const detail=(event as CustomEvent<{th?:HTMLTableCellElement;action:'align'|'hide'|'freeze';align?:ExcelAlign}>).detail;
      if(!detail?.th)return;
      const match=snapshot.headers.find(h=>h.cell===detail.th);
      if(!match)return;
      if(detail.action==='align'){
        updatePrefs(prev=>{
          const next={...prev.aligns};
          if(!detail.align)delete next[match.column];else next[match.column]=detail.align;
          return {...prev,aligns:next};
        });
      }else if(detail.action==='hide'){
        toggleHiddenCol(match.column);
      }else if(detail.action==='freeze'){
        updatePrefs(prev=>({...prev,frozenCount:prev.frozenCount===match.column+1?0:Math.min(24,match.column+1)}));
      }
    };

    const onMouseDown=(event:MouseEvent)=>{
      const target=event.target as HTMLElement|null;
      dragBlockedRef.current=!!target?.closest('[data-excel-resizer],button,a,input,select,textarea,[data-excel-ui]');
      const resizer=target?.closest('[data-excel-resizer]') as HTMLElement|null;
      if(!resizer)return;
      const th=resizer.closest('th') as HTMLTableCellElement|null;
      if(!th||th.closest('table')!==element)return;
      const match=snapshot.headers.find(h=>h.cell===th);
      if(!match)return;
      event.preventDefault();
      event.stopPropagation();
      resizer.classList.add('is-resizing');
      const startX=event.clientX;
      const startWidth=Math.max(48,Math.round(th.getBoundingClientRect().width));
      const cols=Array.from(element.querySelectorAll(':scope > colgroup > col')) as HTMLTableColElement[];
      const colEl=findColElement(cols,match.column);
      const startTableW=cols.length?Math.round(element.getBoundingClientRect().width):0;
      let latestWidth=startWidth;

      const onMove=(moveEvent:MouseEvent)=>{
        latestWidth=Math.max(56,Math.min(900,Math.round(startWidth+(moveEvent.clientX-startX))));
        if(colEl){
          colEl.style.width=`${latestWidth}px`;
          colEl.setAttribute('data-excel-resized','1');
          if(startTableW>0)element.style.width=`${Math.max(300,startTableW+(latestWidth-startWidth))}px`;
        }else{
          th.style.width=`${latestWidth}px`;
          th.style.minWidth=`${latestWidth}px`;
          th.setAttribute('data-excel-resized','1');
        }
      };
      const onUp=()=>{
        resizer.classList.remove('is-resizing');
        window.removeEventListener('mousemove',onMove);
        window.removeEventListener('mouseup',onUp);
        if(latestWidth!==startWidth){
          updatePrefs(prev=>({...prev,widths:{...prev.widths,[match.column]:latestWidth}}));
        }
      };
      window.addEventListener('mousemove',onMove);
      window.addEventListener('mouseup',onUp);
    };

    const onDblClick=(event:MouseEvent)=>{
      const target=event.target as HTMLElement|null;
      const resizer=target?.closest('[data-excel-resizer]');
      if(!resizer)return;
      const th=resizer.closest('th') as HTMLTableCellElement|null;
      if(!th||th.closest('table')!==element)return;
      const match=snapshot.headers.find(h=>h.cell===th);
      if(!match)return;
      event.preventDefault();
      event.stopPropagation();
      updatePrefs(prev=>{
        if(!(match.column in prev.widths))return prev;
        const next={...prev.widths};
        delete next[match.column];
        return {...prev,widths:next};
      });
    };

    let dragSrcCol:number|null=null;
    let dragOverTh:HTMLTableCellElement|null=null;
    let dragSide:'before'|'after'='before';

    const clearDragVisuals=()=>{
      element.querySelectorAll('th[data-excel-dragging],th[data-excel-drop]').forEach(node=>{
        node.removeAttribute('data-excel-dragging');
        node.removeAttribute('data-excel-drop');
      });
      dragSrcCol=null;
      dragOverTh=null;
    };

    const onDragStart=(event:DragEvent)=>{
      if(dragBlockedRef.current||!isSimpleReorderableTable(element)){
        event.preventDefault();
        return;
      }
      const target=event.target as HTMLElement|null;
      const th=target?.closest('th[data-excel-draggable="1"]') as HTMLTableCellElement|null;
      if(!th||th.closest('table')!==element){
        event.preventDefault();
        return;
      }
      const headRow=element.tHead?.rows[0];
      if(!headRow)return;
      const cells=Array.from(headRow.cells);
      ensureOrigColTags(cells,cells.length);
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
      const target=event.target as HTMLElement|null;
      const th=target?.closest('th[data-excel-draggable="1"]') as HTMLTableCellElement|null;
      if(!th||th.closest('table')!==element)return;
      const headRow=element.tHead?.rows[0];
      if(!headRow)return;
      const cells=Array.from(headRow.cells);
      const targetCol=origColOf(th,cells.indexOf(th));
      if(targetCol===dragSrcCol){
        if(dragOverTh){dragOverTh.removeAttribute('data-excel-drop');dragOverTh=null;}
        return;
      }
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
      if(dragOverTh){dragOverTh.removeAttribute('data-excel-drop');dragOverTh=null;}
    };

    const onDrop=(event:DragEvent)=>{
      if(dragSrcCol===null)return;
      const target=event.target as HTMLElement|null;
      const th=(target?.closest('th[data-excel-draggable="1"]') as HTMLTableCellElement|null)||dragOverTh;
      const srcCol=dragSrcCol;
      const side=dragSide;
      clearDragVisuals();
      if(!th||th.closest('table')!==element)return;
      const headRow=element.tHead?.rows[0];
      if(!headRow)return;
      const cells=Array.from(headRow.cells);
      const totalCols=cells.length;
      if(totalCols<2)return;
      const targetCol=origColOf(th,cells.indexOf(th));
      if(targetCol===srcCol)return;
      event.preventDefault();
      const currentVisual=cells.map((c,i)=>origColOf(c,i));
      const withoutSrc=currentVisual.filter(c=>c!==srcCol);
      const targetIdx=withoutSrc.indexOf(targetCol);
      if(targetIdx<0)return;
      const insertAt=side==='after'?targetIdx+1:targetIdx;
      withoutSrc.splice(insertAt,0,srcCol);
      const nextOrder=isIdentityOrder(withoutSrc)?[]:withoutSrc;
      updatePrefs(prev=>({...prev,colOrder:nextOrder}));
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
  },[enhance,snapshot,prefs.rowMarks,updatePrefs,toggleHiddenCol]);

  // Global Escape / click-away handler for context menu & cell selection.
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

  const active=enhance&&Object.keys(activeFilters).length>0;
  const total=filterModel?.total??snapshot.groups.reduce((sum,group)=>sum+group.values.length,0);
  const visible=filterModel?.rows.length??snapshot.groups.reduce((sum,group)=>sum+(group.values.some(values=>matchesExcelFilters(values,activeFilters))?group.values.length:0),0);
  const hasCustomPrefs=!isDefaultExcelPrefs(prefs);
  const showViewBar=enhance&&snapshot.headers.length>=2;
  const hiddenCount=prefs.hidden.filter(col=>snapshot.headers.some(h=>h.column===col)).length;

  const selectionSummary=useMemo(()=>{
    if(!selectedCells.length)return null;
    const texts=selectedCells.map(cell=>normalizeExcelValue(cellText(cell)));
    return {texts,...summarizeSelectedTexts(texts)};
  },[selectedCells]);

  const handleCopyVisibleTable=useCallback(async()=>{
    const hiddenSet=new Set(prefs.hidden);
    const visibleHeaders=snapshot.headers.filter(h=>!hiddenSet.has(h.column));
    const lines:string[]=[toTsvLine(visibleHeaders.map(h=>h.label))];
    for(const group of snapshot.groups){
      if(!filterModel&&!group.values.some(values=>matchesExcelFilters(values,activeFilters)))continue;
      for(const values of group.values){
        lines.push(toTsvLine(visibleHeaders.map(h=>values[h.column]??'')));
      }
    }
    if(await copyPlainText(lines.join('\n'))){
      setCopiedState('table');
      window.setTimeout(()=>setCopiedState(s=>s==='table'?'idle':s),1800);
    }
  },[prefs.hidden,snapshot,filterModel,activeFilters]);

  const handleAddCondRule=useCallback(()=>{
    if(prefs.condRules.length>=5)return;
    if(condDraft.op!=='empty'&&!condDraft.value.trim())return;
    const rule:ExcelCondRule={
      id:`r_${Date.now().toString(36)}`,
      column:condDraft.column,
      op:condDraft.op,
      value:condDraft.op==='empty'?'':condDraft.value.trim(),
      color:condDraft.color,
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

      {/* Column visibility manager */}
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

      {/* Personal conditional formatting rules */}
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
            {prefs.condRules.length<5&&<div className="excel-cond-form">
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
                  {MARK_COLORS.map(c=>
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

    {enhance&&snapshot.headers.filter((header):header is Header&{host:HTMLSpanElement}=>!!header.host&&!header.externalFilter).map(header=>createPortal(
      <ColumnFilter
        label={header.label}
        column={header.column}
        options={filterModel?filterModel.values(header.column):unique(snapshot.groups.flatMap(group=>group.values.map(values=>values[header.column]??'')))}
        selected={activeFilters[header.column]}
        onChange={values=>setFilter(header.column,values)}
        disabled={filterDisabled}
        container={header.cell.closest('dialog')||undefined}
        align={prefs.aligns[header.column]}
        onAlignChange={nextAlign=>updatePrefs(prev=>{
          const next={...prev.aligns};
          if(!nextAlign)delete next[header.column];else next[header.column]=nextAlign;
          return {...prev,aligns:next};
        })}
        sortDir={sort?.column===header.column?sort.dir:undefined}
        onSortChange={canDomSort||filterModel?.sort?dir=>setSort(dir?{column:header.column,dir}:null):undefined}
        isFrozenEdge={prefs.frozenCount===((header.cell.parentElement?Array.from(header.cell.parentElement.children).indexOf(header.cell):header.column)+1)}
        onToggleFreeze={()=>{const visualPos=(header.cell.parentElement?Array.from(header.cell.parentElement.children).indexOf(header.cell):header.column)+1;updatePrefs(prev=>({...prev,frozenCount:prev.frozenCount===visualPos?0:Math.min(24,visualPos)}));}}
        onHideColumn={()=>toggleHiddenCol(header.column)}
        canHide={snapshot.headers.length-prefs.hidden.length>1}
      />,
      header.host,
      String(header.column)+':'+header.label,
    ))}

    {/* Row right-click context menu */}
    {contextMenu&&typeof document!=='undefined'&&createPortal(
      <div data-excel-ui="" className="excel-context-menu" style={{left:contextMenu.x,top:contextMenu.y}} role="menu">
        <div className="excel-context-section-label">个人行底色标记（仅本机可见）</div>
        <div className="excel-context-swatches">
          <button type="button" className={'excel-swatch-btn excel-swatch-none'+(!contextMenu.currentMark?' is-selected':'')} title="无底色" onClick={()=>{setRowMark(contextMenu.rowKey,null);setContextMenu(null);}}>×</button>
          {MARK_COLORS.map(c=>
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

    {/* Multi-cell Ctrl+Click Excel summary pill */}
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
        <button type="button" onClick={async()=>{
          if(await copyPlainText(selectionSummary.texts.join('\t'))){
            setCopiedState('sel');
            window.setTimeout(()=>setCopiedState(s=>s==='sel'?'idle':s),1500);
          }
        }}>{copiedState==='sel'?'已复制':'复制'}</button>
        <button type="button" className="excel-summary-close" aria-label="清除选择" title="清除选择 (Esc)" onClick={clearSelectedCells}><IconClose size={13}/></button>
      </div>,
      dialogContainer||document.body,
    )}
  </>;
}
