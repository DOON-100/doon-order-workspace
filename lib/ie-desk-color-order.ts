import {all,type Entity,type State} from './domain';
import type {IeSourceSummary} from './ie-quote-source';
import type {Profile} from './ie-desk-profile-record';
import {colorGroup,colorLabels} from './ie-desk-colors';
import {AppError} from './store';

export type ColorOrder=Entity&{
 kind:'ie_desk_color_order';customerAccountId:string;model:string;version:number;ids:string[];
 updatedAt:string;updatedById:string;
};

export function colorOrders(s:State){
 const orders=new Map<string,ColorOrder>();
 for(const row of all(s,'ie_desk_color_order') as ColorOrder[]){
  const group=colorGroup(row);
  if(orders.has(group)||!Number.isSafeInteger(row.version)||row.version<1||
    !Array.isArray(row.ids)||new Set(row.ids).size!==row.ids.length)
   throw new AppError('配色顺序记录异常，请核对。',409);
  orders.set(group,row);
 }
 return orders;
}

export function arrangeColorTabs(s:State,items:IeSourceSummary[],profiles:ReadonlyMap<string,Profile>){
 const groups=new Map<string,number[]>(),orders=colorOrders(s);
 items.forEach((row,index)=>{
  const key=colorGroup(row),indices=groups.get(key);
  if(indices)indices.push(index);else groups.set(key,[index]);
 });
 for(const [key,indices] of groups){
  const rows=indices.map(i=>items[i]),labels=colorLabels(rows,profiles);
  for(const row of rows){
   const label=labels.get(row.id);
   if(label&&label!==row.color)row.colorLabel=label;
  }
  const order=orders.get(key);
  if(!order)continue;
  const positions=new Map(order.ids.map((id,i)=>[id,i]));
  const pos=(row:IeSourceSummary)=>positions.get(row.id)??order.ids.length;
  rows.sort((a,b)=>pos(a)-pos(b));
  // 只替换这一款在列表中原有的位置，不改变其他客户和款号的顺序。
  rows.forEach((row,i)=>{row.orderVersion=order.version;items[indices[i]]=row;});
 }
}
