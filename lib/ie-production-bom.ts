import {z} from 'zod';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';

export const semiGroups=['胶圈','胶脾','烧焊','木架','牛角'] as const;
export const productionSlots=['',...semiGroups,'pack','semi'] as const;
export const bomRoutingSchema=z.object({
 id:z.string().trim().min(1).max(120),slot:z.enum(productionSlots),
 pos:z.string().trim().max(500),launch:z.string().trim().max(500),unit:z.string().trim().max(40),
 supply:z.enum(['板料','外购','客供','自制','委外'])
}).strict();
export type BomRouting=z.infer<typeof bomRoutingSchema>;
export type SemiGroup=typeof semiGroups[number];
type Slot=typeof productionSlots[number];
export type BomParent={code:string;unit:string;number:string};
export type BomGroup=BomParent&{qty:number|null};
export type BomLine={
 id:string;name:string;code:string;unit:string;pos:string;launch:string;
 slot:Slot;qty:number|null;out:number|null;loss:number|null;skip:boolean;
};
export type ProductionData={
 model:string;color:string;finish:BomParent;groups:Record<SemiGroup,BomGroup>;
 rows:BomLine[];orderQty:number|null;file:string;
};
export type BomDifference=[string,string,string];
export type LockedVersion={version:number;updatedBy:string;updatedAt:string};
export type RoutingHints=Record<string,{slot:Slot;reason:string}>;
export type ProductionView={
 basisKey:string;version:number;draftVersion:number;quote:ProductionData;
 routing?:RoutingHints;
 data:ProductionData;batch:number|null;quoteQuantity:number|null;originChanged:boolean;history:LockedVersion[];locked:number|null;
};

export function isGroup(slot:Slot):slot is SemiGroup{return slot!==''&&slot!=='pack'&&slot!=='semi';}
export const destination=(slot:Slot)=>slot==='pack'?'直发包装':slot==='semi'?'半成品回货':slot?slot+'半成品':'待分配';
export const slotTitle=(slot:Slot)=>slot==='pack'?'二级 · 直发包装':slot==='semi'?'二级 · 半成品':slot?'一级 · '+slot:'待定层级';
export const bomKey=(value:string)=>value.normalize('NFKC').trim().toUpperCase();
export function emptyLine(id:string):BomLine{
 return {id,name:'',code:'',unit:'',qty:null,out:1,loss:0,pos:'',slot:'',launch:'',skip:false};
}
type MaterialRoute={slot:Slot;reason:string;unit?:string};

// V21 同类标准项必须指向同一领料去向。螺丝、铰链和水晶片等跨层级名称不能按简称推断。
function materialRoute(raw:string,spec:string,unit:string,factor?:number|null,frameSplice=false):MaterialRoute|undefined{
 const name=bomKey(raw).replace(/\s+/g,'');
 if(/^(胶圈|胶框)$/.test(name)){
  if(/公斤|kg|板料/i.test(spec))return {slot:'胶圈',reason:'胶圈板料规格'};
  if(factor!=null&&factor>0&&/^\d+(?:\.\d+)?\s*厚/.test(spec)&&(unit==='副'||!unit&&frameSplice))
   return {slot:'胶圈',reason:unit?'板厚和用料系数':'板厚、用料系数和胶框拼料',unit:'副'};
 }
 if(/半成品编号$|(?:白架|电镀架)[(]?(?:BCP|DD)?[)]?$/.test(name))return {slot:'semi',reason:'半成品名称'};
 if(/^(?:螺母螺帽胶垫片|螺母[12]?|螺帽色|胶?垫片)$/.test(name))
  return {slot:'pack',reason:'螺母、螺帽和垫片均直发包装'};
 if(unit&&unit!=='粒')return;
 if(/^(?:(?:中梁|上梁|圈顶|圈面|牛角|中梁[庄桩]头|[庄桩]头中梁|[庄桩]头|脾头|脾尾|脾身)(?:侧面|侧边|正面|外大|内|外)?)?角花$/.test(name)||
    /^角花-(?:圈面|[庄桩]头[内外]|脾头|脾身[内外]|脾尾[内外])$/.test(name))
  return {slot:'pack',unit:'粒',reason:'角花类均直发包装'};
 if(/^(?:脾[内外])?片仔$/.test(name))return {slot:'pack',unit:'粒',reason:'片仔按标准件直发包装'};
 if(/^丝通[12]?$/.test(name))return {slot:'烧焊',unit:'粒',reason:'丝通两类均发烧焊'};
 if(name==='螺丝-夹口')return {slot:'烧焊',unit:'粒',reason:'夹口螺丝发烧焊'};
 if(/^螺丝-(?:胶脾\(套\)|铰链|脾身角花|脾尾角花|上梁|烟斗杆|叶子|庄头角花)$/.test(name))
  return {slot:'pack',unit:'粒',reason:'按螺丝安装部位直发包装'};
}
export function defaultDestination(name:string,spec:string,unit:string,factor?:number|null):Slot{
 return materialRoute(name,spec,unit,factor)?.slot??'';
}

// 报价只提供已保存的用量和已核对的单位。生产可补入唯一的标准单位，冲突项保持空白。
export function productionFromQuote(source:IeQuoteSource,input?:IeSourceInput,routing:BomRouting[]=[],hints?:RoutingHints):ProductionData{
 const units=new Map(input?.units.map(row=>[row.id,row.unit]));
 const edits=new Map(input?.materialEdits.map(row=>[row.id,row]));
 const routes=new Map(routing.map(row=>[row.id,row]));
 const frameSplice=source.materials.some(m=>/^(胶框拼料|胶圈拼料|板料-圈拼料)$/.test(m.name)&&routes.get(m.id)?.slot==='胶圈');
 const finish={code:'',unit:'副',number:''};
 const groups=Object.fromEntries(semiGroups.map(group=>[group,{...finish,qty:1}])) as Record<SemiGroup,BomGroup>;
 const rows=source.materials.map<BomLine>(m=>{
  const route=routes.get(m.id);
  const unit=units.get(m.id)??(m.unitStatus==='confirmed'?m.unit:m.unitStatus==='conflict'?'':route?.unit??'');
  const edit=edits.get(m.id);
  const inferred=route?.slot?undefined:materialRoute(m.name,m.specification,unit,
   edit?.coefficient===undefined?m.coefficient:edit.coefficient,frameSplice);
  if(hints&&inferred)hints[m.id]={slot:inferred.slot,reason:inferred.reason};
  // 旧版通用螺丝的单位一致，领料去向必须按安装部位另行判断。
  const standard=inferred?.unit??(bomKey(m.name)==='螺丝'&&m.candidateUnit==='粒'?'粒':undefined);
  const canFill=standard&&m.unitStatus!=='conflict'&&(!m.candidateUnit||m.candidateUnit===standard);
  return {...emptyLine(m.id),name:m.name,code:m.materialCode??'',unit:unit||(canFill?standard:''),pos:route?.pos||m.specification,launch:route?.launch??'',
   qty:edit?.usage===undefined?m.usage:edit.usage,
   slot:route?.slot||inferred?.slot||''};
 });
 return {model:source.model,color:source.color,finish,groups,rows,orderQty:null,file:''};
}

export function productionPlan(data:ProductionData){
 const active=data.rows.filter(row=>!row.skip);
 const used=semiGroups.filter(group=>active.some(row=>row.slot===group));
 const raw=active.filter(row=>isGroup(row.slot));
 const direct=active.filter(row=>row.slot==='pack');
 const returned=active.filter(row=>row.slot==='semi');
 const components=used.map(group=>({
  ...emptyLine(group),name:group+'半成品',slot:'semi' as const,...data.groups[group]
 }));
 // 由一级原料生成的半成品只在成品领用一次，包装不再展开原料。
 return {active,used,raw,direct,returned,components,packing:[...components,...returned,...direct]};
}
const valid=(value:number|null):value is number=>value!==null&&value>0&&value<=1e8;
export function netQuantity(row:BomLine,scale:number|null=1){
 return valid(row.qty)&&valid(row.out)&&scale!==null&&scale>0?row.qty*scale/row.out:null;
}
export function productionDifferences(data:ProductionData,quote:ProductionData){
 const originals=new Map(quote.rows.map(row=>[row.id,row]));
 const differences:BomDifference[]=[];
 for(const line of data.rows){
  const prev=originals.get(line.id);
  originals.delete(line.id);
  if(line.skip){
   if(prev)differences.push([prev.name,'移除',(prev.qty??'空')+' '+prev.unit]);
   continue;
  }
  if(!prev){differences.push([line.name,'新增',destination(line.slot)]);continue;}
  const changes:string[]=[];
  const fields={name:'名称',code:'编码',unit:'单位',pos:'部位'} as const;
  for(const key of Object.keys(fields) as (keyof typeof fields)[]){
   if(line[key].trim()!==prev[key])changes.push(fields[key]+' '+(prev[key]||'空')+' → '+(line[key]||'空'));
  }
  if(line.slot!==prev.slot)changes.push('领料 '+destination(prev.slot)+' → '+destination(line.slot));
  const qty=netQuantity(line,isGroup(line.slot)?data.groups[line.slot].qty:1);
  if(qty!==prev.qty&&(qty===null||prev.qty===null||Math.abs(qty-prev.qty)>1e-6))
   changes.push('每副 '+(prev.qty??'空')+' → '+(qty===null?'空':Number(qty.toFixed(6))));
  if(changes.length)differences.push([line.name,'变更',changes.join('，')]);
 }
 for(const item of originals.values())differences.push([item.name,'仅在报价','未列入当前投产清单']);
 return differences;
}

const blank=(text:string)=>/^(?:待补|待填|待定|待核|待确认|无|—|-|N\/A|NULL)?$/.test(bomKey(text));
const badUnit=(unit:string)=>blank(unit)||/[、，,（(]/.test(unit);
export function reviewProduction(data:ProductionData,quote:ProductionData){
 const errors=new Set<string>(),codes=new Map<string,string>(),numbers=new Set<string>();
 const {active,used}=productionPlan(data);
 const parent=(item:BomParent,name:string)=>{
  const code=bomKey(item.code),number=bomKey(item.number);
  if(blank(code))errors.add(name+'缺少编号');
  else if(codes.has(code))errors.add(name+'与'+codes.get(code)+'使用相同编号');
  else codes.set(code,name);
  if(badUnit(item.unit))errors.add(name+'需明确单一单位');
  if(blank(number))errors.add(name+'缺少 BOM 单编号');
  else if(numbers.has(number))errors.add(name+'的 BOM 单编号重复');
  else numbers.add(number);
 };
 parent(data.finish,'成品');
 for(const group of used){
  parent(data.groups[group],group+'半成品');
  if(!valid(data.groups[group].qty))errors.add(group+'半成品每副用量必须大于 0 且不超过一亿');
 }
 if(data.orderQty!==null&&(!Number.isSafeInteger(data.orderQty)||data.orderQty<1))errors.add('投产副数须为正整数');
 if(!active.length)errors.add('生产清单为空');
 if(data.model!==quote.model||data.color!==quote.color)errors.add('当前款色已改变，请重新核对生产清单');
 const seen=new Map<string,{slots:Set<Slot>;unit:string}>();
 const standards=new Map(quote.rows.filter(row=>row.unit&&row.code).map(row=>[bomKey(row.code),row.unit]));
 for(const line of active){
  const name=line.name.trim()||'未命名物料',code=bomKey(line.code),unit=line.unit.trim();
  if(blank(line.name))errors.add('缺少物料名称');
  if(!line.slot)errors.add(name+'未确定层级');
  if(badUnit(unit))errors.add(name+'需明确单一领料单位');
  const standard=standards.get(code);
  if(standard&&unit&&!standard.split(/[、，,]/).includes(unit))errors.add(name+'应使用标准单位 '+standard);
  if(!valid(line.qty)||!valid(line.out))errors.add(name+'的用量与产量必须大于 0 且不超过一亿');
  if(line.loss===null||line.loss<0||line.loss>=100)errors.add(name+'的损耗率须在 0 至 100% 之间，不含 100%');
  if(blank(code)){errors.add(name+'缺少物料编码');continue;}
  if(codes.has(code))errors.add(name+'与'+codes.get(code)+'编码冲突，请勿重复领用半成品');
  const existing=seen.get(code);
  if(existing){
   if(existing.slots.has(line.slot)||!isGroup(line.slot)||existing.slots.has('pack')||existing.slots.has('semi'))
    errors.add(name+'的编码 '+line.code+' 重复领用，请合并同项或纠正归属');
   if(existing.unit!==unit)errors.add(name+'相同编码单位不一致');
   existing.slots.add(line.slot);
  }else seen.set(code,{slots:new Set([line.slot]),unit});
 }
 return [...errors];
}
