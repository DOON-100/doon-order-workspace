import {deskModelKey as key} from './ie-desk-management';

export type ColorItem={id:string;customerAccountId:string;model:string;color:string;colorLabel?:string};
export type AutoColor={first:number;width:number};
export const colorGroup=(row:Pick<ColorItem,'customerAccountId'|'model'>)=>JSON.stringify([row.customerAccountId,key(row.model)]);
export const colorText=(row:Pick<ColorItem,'color'|'colorLabel'>)=>row.colorLabel??row.color;
export const numberText=(n:number,width:number)=>'C'+String(n).padStart(width,'0');

export function suggestColors(source:ColorItem,others:ColorItem[],count=1){
 const existing=new Set(others.map(row=>key(colorText(row))));
 const suffix=/^(.*?)(\d+)$/.exec(colorText(source).trim());
 const prefix=suffix?.[1]??'C',digits=suffix?.[2]??'0';
 const start=Number(digits);
 let n=Number.isSafeInteger(start)&&start<1e8?start:0;
 const result:string[]=[];
 while(result.length<count){
  const color=prefix+String(++n).padStart(digits.startsWith('0')?Math.min(16,digits.length):1,'0');
  if(!existing.has(key(color)))result.push(color);
 }
 return result;
}

// 按原始创建顺序分配显示号，拖动只改变展示顺序。无自动标记的来源一律保留实际色号。
export function colorLabels(rows:ColorItem[],profiles:ReadonlyMap<string,{autoColor?:AutoColor}>){
 const used=new Set(rows.filter(row=>!profiles.get(row.id)?.autoColor).map(row=>key(row.color)));
 const labels=new Map<string,string>(),next=new Map<string,number>();
 for(const row of rows){
  const auto=profiles.get(row.id)?.autoColor;
  if(!auto)continue;
  const group=auto.width+'/'+auto.first;
  let n=next.get(group)??auto.first;
  while(used.has(numberText(n,auto.width)))n++;
  const label=numberText(n,auto.width);
  used.add(label);next.set(group,n+1);
  labels.set(row.id,label);
 }
 return labels;
}
