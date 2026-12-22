import {all,now,type Entity,type State} from './domain';
import {commit,snapshot} from './store';
import {kingdeeConfig,kingdeeSalesRequest,object,sourceId,sourceText,type KingdeeConfig} from './kingdee-client';
import {mesDate,mesFinished,mesNumber,type MesRow} from './mes-dashboard';
import {accessoryOrder,canonical,isAccessoryWork,type AccessoryLine} from './pmc-accessories';

type Json=Record<string,unknown>;
type Entry={id:string; no:string; code:string; stamp:string; checkedAt:string; retryAt?:number; lines:AccessoryLine[]};
export const accessoryKind='pmc_accessory_snapshot';
type Cache=Entity&{binding:string; directoryAt:string; checkedAt:string; entries:Entry[]; failed:boolean};
const bindingOf=(config:KingdeeConfig)=>JSON.stringify([config.instanceId,config.accountId,config.clientId]);
export function accessoryCache(s:State,config:KingdeeConfig){
  return all(s,accessoryKind).find(r=>r.id===accessoryKind&&r.binding===bindingOf(config)) as Cache|undefined;
}
const requireText=(value:unknown)=>{
  const text=sourceText(value).trim();
  if(!text)throw Error('Incomplete sales identity');
  return text;
};
export function accessoryLines(bill:Json,entry:Pick<Entry,'id'|'no'|'code'>,checkedAt:string){
  if(sourceId(bill.id)!==entry.id||bill.bill_no!==entry.no||canonical(bill.customer_number)!==entry.code)
    throw Error('Sales identity changed');
  if(bill.bill_status!=='C')throw Error('Sales status changed');
  if(!Array.isArray(bill.material_entity)||!bill.material_entity.length)throw Error('Incomplete sales detail');
  const lines:AccessoryLine[]=[],seen=new Set<string>();
  for(const raw of bill.material_entity){
    const line=object(raw),material=requireText(line.material_number),name=requireText(line.material_name);
    if(!canonical(material).startsWith('PJ-')&&!name.includes('眼镜架配件'))continue;
    const id=entry.id+'/'+sourceId(line.id),quantity=mesNumber(line.qty),unit=requireText(line.unit_name);
    if(!entry.code||seen.has(id)||quantity===null||!quantity)throw Error('Invalid accessory line');
    seen.add(id);
    // 出库和未出库采用同一销售单位。退货不再从金蝶的净出库重复扣减。
    const shipped=mesNumber(line.out_qty),unshipped=mesNumber(line.un_out_qty);
    const closed=line.close_state==='2'||line.close_state==='0'&&shipped!==null&&shipped>=quantity;
    const balance=shipped===null?null:Math.max(0,Number((quantity-shipped).toFixed(8)));
    const remaining=closed?0:line.close_state!=='1'||balance===null||unshipped===null||Math.abs(balance-unshipped)>1e-6?null:balance;
    lines.push({id,orderNo:entry.no,customer:entry.code,material,name,unit,quantity,shipped,remaining,
      due:mesDate(line.delivery_date),closed,checkedAt});
  }
  return lines;
}

type Read=(operation:'salesList'|'salesDetail',query:Record<string,string>)=>Promise<Json>;
async function directory(read:Read,previous:Entry[]){
  const old=new Map(previous.map(row=>[row.id,row])),current=new Map<string,Entry>();
  let pages=1,count=0;
  for(let page=1;page<=pages;page++){
    const data=await read('salesList',{page:String(page),page_size:'100',bill_status:'C',bill_close_state:'',io_status:'',real_io_status:''});
    if(page===1){
      pages=Number(data.total_page);count=Number(data.count);
      if(!Number.isSafeInteger(pages)||pages<0||pages>500||!Number.isSafeInteger(count)||count<0||(!count&&previous.length))
        throw Error('Invalid order count');
    }
    if(!Array.isArray(data.rows)||Number(data.page)!==page||Number(data.total_page)!==pages||Number(data.count)!==count)
      throw Error('Sales pages changed');
    for(const raw of data.rows){
      const row=object(raw),id=sourceId(row.id),no=requireText(row.bill_no),code=canonical(row.customer_number);
      if(current.has(id)||row.bill_status!=='C')throw Error('Unexpected sales row');
      const stamp=JSON.stringify([row.bill_close_state,row.io_status,row.real_io_status,row.material_qty,row.audit_date]);
      const prior=old.get(id);
      current.set(id,prior&&prior.no===no&&prior.code===code&&prior.stamp===stamp
        ?prior:{id,no,code,stamp,checkedAt:'',lines:[]});
    }
  }
  if(current.size!==count)throw Error('Incomplete order list');
  return [...current.values()];
}

// 每次同步先查配件工单对应的销售单，再轮询其余销售单，未下工单的配件也能进入跟进表。
export async function collectAccessories(read:Read,work:MesRow[],previous:Cache|undefined,clock:number,deadline:number){
  const at=new Date(clock).toISOString(),priority=new Set(work.filter(w=>!mesFinished(w)&&isAccessoryWork(w)).map(accessoryOrder).filter(Boolean));
  const age=(date:string)=>date?clock-Date.parse(date):Infinity;
  const refresh=!previous||age(previous.directoryAt)>=30*60000;
  const entries=refresh?await directory(read,previous?.entries??[]):previous.entries.slice();
  const score=(row:Entry)=>{
    if(row.retryAt&&row.retryAt>clock)return 4;
    if(priority.has(canonical(row.no))&&age(row.checkedAt)>10*60000)return 0;
    if(row.lines.some(l=>!l.closed&&l.remaining!==0)&&age(row.checkedAt)>30*60000)return 1;
    return !row.checkedAt?2:age(row.checkedAt)>24*3600000?3:4;
  };
  const queue=entries.map((row,index)=>({row,index,tier:score(row)})).filter(item=>item.tier<4)
    .sort((a,b)=>a.tier-b.tier||a.row.checkedAt.localeCompare(b.row.checkedAt));
  let errors=0;
  for(const {row,index} of queue.slice(0,24)){
    if(Date.now()>=deadline)break;
    try{
      const detail=await read('salesDetail',{id:row.id});
      entries[index]={...row,checkedAt:at,retryAt:undefined,lines:accessoryLines(detail,row,at)};
    }catch{
      entries[index]={...row,retryAt:clock+15*60000};
      if(++errors>=3)break;
    }
  }
  return {entries,checkedAt:at,directoryAt:refresh?at:previous.directoryAt,failed:entries.some(e=>e.retryAt)};
}

let running=false;
export async function syncAccessories(){
  const config=kingdeeConfig();
  if(!config||running)return;
  running=true;
  try{
    const start=await snapshot([accessoryKind,'mes_dashboard_snapshot']),previous=accessoryCache(start,config);
    const work=all(start,'mes_dashboard_snapshot').find(row=>row.id==='mes_dashboard_snapshot_current')?.workorders??[];
    const clock=Date.now(),signal=AbortSignal.timeout(55000);
    let result;
    try{
      result=await collectAccessories((op,q)=>kingdeeSalesRequest(config,op,q,signal),work,previous,clock,clock+47000);
    }catch{
      if(previous?.failed)return;
      result={entries:previous?.entries??[],directoryAt:previous?.directoryAt??'',checkedAt:previous?.checkedAt??'',failed:true};
    }
    const live=kingdeeConfig();
    if(!live||bindingOf(live)!==bindingOf(config))return;
    const current=await snapshot([accessoryKind]);
    if(accessoryCache(current,config)?.updatedAt!==previous?.updatedAt)return;
    await commit(current.revision,[{...result,kind:accessoryKind,id:accessoryKind,binding:bindingOf(config),updatedAt:now()}]);
  }finally{running=false;}
}
export function scheduleAccessories(){
  void syncAccessories().catch(()=>console.warn('配件同步未发布，等待下一轮自动重试。'));
}
