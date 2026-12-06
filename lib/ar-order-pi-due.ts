/** Shared by the PI form and server. Date-only arithmetic uses natural days, with the trigger day as day zero. */
type DueRecord=Record<string,any>;
const fields:Record<string,string>={issue:'issueDate',sent:'sentDate',shipment:'shipmentDate',completed:'completedDate',before:'plannedShipmentDate',month_end:'shipmentDate',fixed:'fixedDueDate'};
const labels:Record<string,string>={issueDate:'开立日期',sentDate:'实际发送日期',shipmentDate:'本批实际出货日期',completedDate:'实际出齐日期',plannedShipmentDate:'计划出货日期',fixedDueDate:'固定付款日'};
export function orderPiDay(value:unknown){const v=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'2000-01-01'||v>'2100-12-31')return '';const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v?v:'';}
export function orderPiDueInfo(r:DueRecord){
 const t=r.termSnapshot,field=fields[t?.trigger],days=t?.days;
 if(!field||!Number.isInteger(days)||days<0)return {dueDate:'',field:'',message:'请选择有效付款条件',basis:''};
 const raw=r[field];
 if(!raw)return {dueDate:'',field,message:'待起算：请补'+labels[field],basis:''};
 if(!orderPiDay(raw))return {dueDate:'',field,message:labels[field]+'无效，请重新填写',basis:''};
 const d=new Date(raw+'T00:00:00Z');
 if(t.trigger==='month_end')d.setUTCMonth(d.getUTCMonth()+1,0);
 const start=d.toISOString().slice(0,10),offset=t.trigger==='before'?-days:days;
 d.setUTCDate(d.getUTCDate()+offset);
 const dueDate=Number.isFinite(+d)?orderPiDay(d.toISOString().slice(0,10)):'';
 if(!dueDate)return {dueDate:'',field,message:'到期日超出支持范围，请核对付款条件',basis:''};
 const basis=t.trigger==='fixed'?'按约定固定付款日':(t.trigger==='month_end'?'出货所在月月末':labels[field])+' '+start+(offset<0?' − ':' + ')+days+' 天';
 return {dueDate,field,message:'到期日：'+dueDate,basis};
}
export const orderPiDue=(r:DueRecord)=>orderPiDueInfo(r).dueDate;
