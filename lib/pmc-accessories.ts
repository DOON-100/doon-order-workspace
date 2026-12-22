import {mesDate,mesFinished,mesNumber,mesParentWorkorderNo,mesText,type MesRow} from './mes-dashboard';

export type AccessoryLine={
  id:string; orderNo:string; customer:string; material:string; name:string; unit:string;
  quantity:number; shipped:number|null; remaining:number|null; due:string; closed:boolean; checkedAt:string;
};
export type AccessoryNote={owner:string; expected:string; note:string; version:number};
export type AccessoryJob={
  no:string; planned:number|null; completed:number|null; due:string; process:string; finished:boolean;
};
export type AccessoryRow=AccessoryLine&{
  jobs:AccessoryJob[]; tracking:AccessoryNote; planned:number|null; completed:number|null; productionDue:number|null;
};
export type AccessoryData={
  rows:AccessoryRow[]; editable:boolean; checkedAt:string; message:string; today:string; mesAt:string;
};
export const canonical=(x:unknown)=>mesText(x).normalize('NFKC').trim().toUpperCase();
export const accessoryOrder=(w:MesRow)=>canonical(w.salesorderNo)||mesParentWorkorderNo(canonical(w.workorderNo),w.customerNo);
export function isAccessoryWork(w:MesRow){
  return /^PJ-/.test(canonical(w.materialSpec))||canonical(w.materialDesc).includes('配件');
}
function exactMaterial(line:AccessoryLine,w:MesRow){
  const code=canonical(line.material),spec=canonical(w.materialSpec),part=canonical(w.materialNo);
  const name=canonical(w.materialDesc);
  if(name&&name!==canonical(line.name))return false;
  if(code===part||code===spec)return true;
  return !!name&&!!part&&[spec,'PJ-'+canonical(w.customerNo)+'-'+part].some(p=>p&&code.startsWith(p+'-'));
}
const minus=(a:number,b:number)=>Math.max(0,Number((a-b).toFixed(8)));
export function joinAccessories(lines:AccessoryLine[],workorders:MesRow[],notes:Map<string,AccessoryNote>){
  const groups=new Map<string,AccessoryLine[]>(),jobs=new Map<string,AccessoryJob[]>();
  const key=(customer:string,order:string,unit:string)=>JSON.stringify([canonical(customer),canonical(order),canonical(unit)]);
  for(const line of lines){
    const k=key(line.customer,line.orderNo,line.unit);
    const group=groups.get(k)??[];
    group.push(line);
    groups.set(k,group);
  }
  const seen=new Set<string>(),duplicates=new Set<string>();
  for(const w of workorders){
    const no=mesText(w.workorderNo);
    if(seen.has(no))duplicates.add(no);
    seen.add(no);
  }
  for(const w of workorders){
    const no=mesText(w.workorderNo),parent=accessoryOrder(w);
    if(!no||duplicates.has(no)||!parent||!w.customerNo||!w.unit)continue;
    const group=groups.get(key(mesText(w.customerNo),parent,mesText(w.unit)));
    const matches=group?.filter(line=>exactMaterial(line,w));
    if(!matches||matches.length!==1)continue;
    const id=matches[0].id,list=jobs.get(id)??[];
    list.push({no,planned:mesNumber(w.planQty),completed:mesNumber(w.completedQty),due:mesDate(w.endTime),
      process:mesText(w.currentProcedure),finished:mesFinished(w)});
    jobs.set(id,list);
  }
  return lines.map((line):AccessoryRow=>{
    const matched=jobs.get(line.id)??[];
    const sum=(field:'planned'|'completed')=>matched.length&&matched.every(j=>j[field]!==null)
      ?matched.reduce((total,j)=>total+j[field]!,0):null;
    const planned=sum('planned'),completed=sum('completed');
    return {...line,jobs:matched,planned,completed,productionDue:planned===null||completed===null?null:
      matched.reduce((total,j)=>total+minus(j.planned!,j.completed!),0),
      tracking:notes.get(line.id)??{version:0,owner:'',expected:'',note:''}};
  });
}

export const accessoryFilters={open:'待交付',linked:'已关联工单',unlinked:'无 MES 工单',late:'交付逾期',soon:'7 天内到期',
  productionLate:'生产逾期',ready:'完工待出库',verify:'交付待核实',done:'已交付或关闭',all:'全部明细'};
export type AccessoryFilter=keyof typeof accessoryFilters;
export function accessoryMatches(r:AccessoryRow,filter:AccessoryFilter,today:string){
  const open=!r.closed&&r.remaining!==0;
  switch(filter){
    case 'open':return open;
    case 'linked':return !!r.jobs.length;
    case 'unlinked':return open&&!r.jobs.length;
    case 'late':return open&&!!r.due&&r.due<today;
    case 'soon':return open&&!!r.due&&r.due>=today&&Date.parse(r.due)-Date.parse(today)<=7*86400000;
    case 'productionLate':return open&&r.jobs.some(j=>!j.finished&&j.due&&j.due<today&&(j.completed===null||j.planned===null||j.completed<j.planned));
    case 'ready':return open&&r.remaining!==null&&r.productionDue===0&&!!r.planned;
    case 'verify':return open&&r.remaining===null;
    case 'done':return !open;
    case 'all':return true;
  }
}
export function accessoryTotals(rows:AccessoryRow[],today:string){
  const pick=(filter:AccessoryFilter)=>rows.filter(r=>accessoryMatches(r,filter,today));
  const orders=(filter:AccessoryFilter)=>new Set(pick(filter).map(r=>JSON.stringify([r.customer,r.orderNo]))).size;
  const units=new Map<string,number>();
  for(const r of pick('open'))if(r.remaining!==null)units.set(r.unit,Number(((units.get(r.unit)||0)+r.remaining).toFixed(8)));
  return {orders:orders('open'),jobs:pick('linked').reduce((n,r)=>n+r.jobs.length,0),late:orders('late'),
    soon:orders('soon'),ready:pick('ready').length,verify:pick('verify').length,units:[...units]};
}
