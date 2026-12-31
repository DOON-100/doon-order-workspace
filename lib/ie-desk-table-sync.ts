import type {SyncTable} from './ie-desk-management';
import {editableBom,type DeskMaterial} from './ie-desk-materials';
import {codeKey} from './ie-desk-dxf';
import {bomKey} from './ie-production-bom';
import type {IeQuoteSource,IeSourceInput,IeSourceMaterialEdit} from './ie-quote-source';
import type {readSourceExtras} from './ie-quote-source-extras';
import {ieProcessTotal,linkedPlating,type IeProcessKey,type IeProcessRow,type IeSourceProcesses} from './ie-source-process';
import {AppError} from './store';

type Extras=Awaited<ReturnType<typeof readSourceExtras>>;
type Row={id:string;name:string};
type Match<T>={id:string;incoming?:T;local?:T};
const key=(...parts:string[])=>JSON.stringify(parts.map(bomKey));
const changed=()=>new AppError('勾选的明细已变化，请重新读取后再复制。',409);

// 按完整子表判定全选，筛选结果或当前页的行数不能代替全表行数。
function partialSelection(ids:string[],rows:Row[]){
 if(!ids.length||ids.length!==rows.length)return ids;
 const selected=new Set(ids);
 if(selected.size!==ids.length||rows.some(row=>!selected.has(row.id)))throw changed();
 return [];
}

// 工作台复制的行可共享 UUID。旧表的 m12、import-1 等只代表本页行号。
function rowIndex<T extends Row>(rows:T[],keys:(row:T)=>string[]){
 const index=new Map<string,T|null>();
 for(const row of rows){
  for(const k of keys(row))index.set(k,index.has(k)?null:row);
 }
 return index;
}
function mergeRows<T extends Row>(rowIds:string[],source:T[],target:T[],keys:(row:T)=>string[],
 original?:(row:T)=>T|undefined,compatible?:(source:T,target:T)=>boolean):Match<T>[]{
 const selected=new Set(rowIds),partial=!!rowIds.length;
 const incoming=partial?source.filter(row=>selected.has(row.id)):source;
 if(partial&&incoming.length!==rowIds.length||selected.size!==rowIds.length)throw changed();
 const byId=new Map(target.map(row=>[row.id,row]));
 const left=rowIndex(source,keys),right=rowIndex(target,keys);
 const used=new Set<string>();
 const matches=incoming.map(row=>{
  if(!row.name.trim())throw new AppError('请先补齐要复制的明细名称。');
  const old=original?.(row);
  let local=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(row.id)?byId.get(row.id):undefined;
  let ambiguous=false;
  if(!local)for(const value of old?[row,old]:[row]){
   for(const k of keys(value)){
    const match=right.get(k);
    if(match===undefined)continue;
    if(!match||left.get(k)===null){ambiguous=true;continue;}
    if(compatible&&!compatible(value,match))continue;
    local=match;break;
   }
   if(local)break;
  }
  if(local&&used.has(local.id)){local=undefined;ambiguous=true;}
  if(!local&&ambiguous&&partial)throw new AppError('目标配色有无法唯一匹配的同名明细，请核对名称、编码和规格。',409);
  if(local)used.add(local.id);
  return {incoming:row,local};
 });
 const result:Match<T>[]=partial?target.map(local=>({id:local.id,local})):[];
 const positions=new Map(result.map(({id},i)=>[id,i]));
 if(partial)for(const row of target)used.add(row.id);
 let sequence=0;
 for(const {incoming,local} of matches){
  let id=local?.id??incoming.id;
  if(!local)while(used.has(id))id='sync-'+(++sequence);
  used.add(id);
  const at=positions.get(id)??result.length;
  result[at]={id,incoming,local};
 }
 return result;
}

function materialKeys(row:DeskMaterial){
 const code=codeKey(row.materialCode??'');
 const byName=key('name',row.name,row.specification);
 return code?[key('code',code,row.specification),byName]:[byName];
}

function syncMaterials(rowIds:string[],from:IeQuoteSource,input:IeSourceInput,fromExtras:Extras,
 to:IeQuoteSource,previous:IeSourceInput,toExtras:Extras):IeSourceInput{
 const source=editableBom(from,input,fromExtras.bom),target=editableBom(to,previous,toExtras.bom);
 rowIds=partialSelection(rowIds,source.rows);
 const original=new Map(from.materials.map(row=>[row.id,row]));
 const lines=mergeRows(rowIds,source.rows,target.rows,materialKeys,row=>original.get(row.id),
  (a,b)=>!a.materialCode||!b.materialCode||codeKey(a.materialCode)===codeKey(b.materialCode));
 if(!lines.length&&target.rows.length)throw new AppError('当前 BOM 为空，不能清空其他配色的材料。');
 const sourceRoutes=new Map(source.routes.map(route=>[route.id,route]));
 const localRoutes=new Map(target.routes.map(route=>[route.id,route]));
 const sourceEdits=new Map(input.materialEdits.map(edit=>[edit.id,edit]));
 const localEdits=new Map(previous.materialEdits.map(edit=>[edit.id,edit]));
 const sourceUnits=new Map(input.units.map(unit=>[unit.id,unit]));
 const localUnits=new Map(previous.units.map(unit=>[unit.id,unit]));
 const auto=new Map(input.rfq?.applied.map(row=>[row.id,row.price]));
 const bound=new Set(previous.rfq?.sheets.flatMap(sheet=>sheet.items.map(item=>item.id)));
 for(const item of previous.rfq?.purchase??[])bound.add(item.id);
 for(const row of target.rows){
  if(row.tool!=null||row.bidA!=null||row.bidB!=null||localEdits.get(row.id)?.offer)bound.add(row.id);
 }
 const conflict=()=>new AppError('目标配色已关联供应商回价、取价或模具费，无法移除或替换对应材料，请核对后再复制。',409);
 const rows:DeskMaterial[]=[],routes:typeof source.routes=[],units:typeof input.units=[],materialEdits:IeSourceMaterialEdit[]=[];
 for(const {id,incoming,local} of lines){
  const edit=localEdits.get(id),unit=localUnits.get(id);
  if(!incoming){
   rows.push(local!);routes.push(localRoutes.get(id)!);
   if(edit)materialEdits.push(edit);
   if(unit)units.push(unit);
   continue;
  }
  const override=sourceEdits.get(incoming.id),confirmed=sourceUnits.get(incoming.id);
  const linked=local&&bound.has(id);
  if(linked){
   const code=(r:DeskMaterial)=>codeKey(r.materialCode??'');
   if(code(local)!==code(incoming)||bomKey(local.name)!==bomKey(incoming.name)||
      bomKey(local.specification)!==bomKey(incoming.specification)||(unit?.unit??local.unit)!==(confirmed?.unit??incoming.unit))
    throw conflict();
   bound.delete(id);
  }
  // 只带材料成本字段。独立回价和模具不转移到另一配色，取价单据也不变成手填价。
  const {tool,bidA,bidB,pick,...base}=incoming;
  const row:DeskMaterial={...base,id};
  if(local){
   for(const field of ['tool','bidA','bidB'] as const)if(local[field]!==undefined)row[field]=local[field];
   if(local.pick!==undefined)row.pick=local.pick;
  }
  const patch:IeSourceMaterialEdit={id};
  if(override?.usage!==undefined)patch.usage=override.usage;
  if(override?.coefficient!==undefined)patch.coefficient=override.coefficient;
  if(edit?.offer||linked&&previous.rfq?.applied.some(item=>item.id===id)){
   if(edit?.basePrice!==undefined)patch.basePrice=edit.basePrice;
   if(edit?.offer)patch.offer=edit.offer;
  }else if(override?.basePrice!==undefined&&!override.offer&&auto.get(incoming.id)!==override.basePrice)
   patch.basePrice=override.basePrice;
  if(Object.keys(patch).length>1)materialEdits.push(patch);
  if(confirmed)units.push({...confirmed,id});
  rows.push(row);
  routes.push({...sourceRoutes.get(incoming.id)!,id});
 }
 if(bound.size&&!rowIds.length)throw conflict();
 const bom={...target,rows,routes};
 const fees={...previous.fees};
 if(!rowIds.length){
  bom.plan=source.plan;
  fees.lossPercent=input.fees.lossPercent;
 }
 return {...previous,bom,units,materialEdits,fees};
}

function processKeys(kind:IeProcessKey,row:IeProcessRow){
 if(kind==='outsourcing')return [key(row.name,row.part??'')];
 if(kind==='plating')return [key(row.name,row.finish??'',row.colorCode??''),key(row.name)];
 return [key(row.name)];
}
function processGroup(kind:IeProcessKey,input:IeSourceInput,extras:Extras){
 const current=input.processes?.[kind],original=extras.processes?.[kind];
 if(current||!original)return current;
 return {...original,manual:!!original.manual||input.fees[kind]!==ieProcessTotal(kind,original.rows)};
}
function syncProcess(kind:IeProcessKey,rowIds:string[],input:IeSourceInput,fromExtras:Extras,
 to:IeQuoteSource,previous:IeSourceInput,toExtras:Extras):IeSourceInput{
 const source=processGroup(kind,input,fromExtras),dest=processGroup(kind,previous,toExtras);
 rowIds=partialSelection(rowIds,source?.rows??[]);
 const processes:IeSourceProcesses={...previous.processes};
 const fees={...previous.fees};
 const next:IeSourceInput={...previous,fees};
 const excluded=kind==='plating'&&(input.processes?.plating??fromExtras.processes?.plating)?.excluded;
 if(rowIds.length){
  const matches=mergeRows(rowIds,source?.rows??[],dest?.rows??[],row=>processKeys(kind,row));
  const rows=matches.map(({incoming,local,id})=>incoming?{...incoming,id}:local!);
  if(dest&&JSON.stringify(dest.rows)===JSON.stringify(rows))return previous;
  const original=kind==='plating'?to.plating.first:to[kind];
  const manual=dest?!!dest.manual:fees[kind]!==original;
  processes[kind]={...dest,rows,manual};
  if(!manual)fees[kind]=ieProcessTotal(kind,rows);
 }else if(excluded){
  // 关闭电镀时不复制来源页面隐藏的老工序，目标色重新启用时仍可找回自己的明细。
  processes.plating={...dest,rows:dest?.rows??[],manual:dest?.manual??true,excluded:true};
 }else{
  fees[kind]=input.fees[kind];
  if(!source?.rows.length&&fees[kind]===null)throw new AppError('当前子表没有明细或核定金额，请先补齐再复制。');
  // 历史表可能只留下一个核定数。保留目标工序备查，绝不把空表当成删除明细的指令。
  if(!source?.rows.length&&dest?.rows.length){
   processes[kind]={...dest,manual:true};
   if(kind==='plating')processes.plating={...processes.plating!,override:fees.plating,excluded:false};
  }else if(source)processes[kind]=source;
  else delete processes[kind];
  if(kind==='fixed'){
   next.includeRack=input.includeRack;
   fees.rack=input.fees.rack;
  }
 }
 if(previous.processes||Object.keys(processes).length)next.processes=processes;
 if(kind==='plating'){
  const p=rowIds.length||excluded?previous.plating:input.plating;
  const plan={...previous.plating.plan};
  if(!rowIds.length&&!excluded){
   if(p.mode==='pending'&&to.plating.mode==='net')throw new AppError('请先确认电镀计价方式后再复制。');
   plan.model=p.mode==='pending'?undefined:p.plan?.model??(p.mode!==to.plating.mode?p.mode:undefined);
   plan.rates=p.plan?.rates;
   plan.source=p.plan?.source;
   plan.vendor=p.plan?.vendor;
   plan.spec=p.plan?.spec;
  }
  const basis=Object.values(plan).some(value=>value!==undefined)?plan:undefined;
  next.plating=linkedPlating({...p,first:to.plating.first,plan:basis},fees.plating);
  if(basis){
   if(fees.plating===previous.fees.plating&&JSON.stringify(next.plating)===JSON.stringify(previous.plating)&&
    JSON.stringify(processes.plating)===JSON.stringify(dest))return previous;
   basis.verified=false;
   basis.reconciled=false;
  }
 }
 return next;
}

export function syncTableInput(table:SyncTable,rowIds:string[],from:IeQuoteSource,input:IeSourceInput,fromExtras:Extras,
 to:IeQuoteSource,previous:IeSourceInput,toExtras:Extras):IeSourceInput{
 return table==='materials'?syncMaterials(rowIds,from,input,fromExtras,to,previous,toExtras):
  syncProcess(table,rowIds,input,fromExtras,to,previous,toExtras);
}
