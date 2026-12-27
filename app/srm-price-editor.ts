import type {SrmInvitation,SrmLine,SrmPrice} from '@/lib/srm-contract';

export const srmPriceHeaders={unitPrice:'单价 (元)',moldFee:'模具费 (元)',moq:'起订量',leadDays:'交期 (天)',note:'备注'};
export type PriceField=keyof typeof srmPriceHeaders;
export const priceFields=Object.keys(srmPriceHeaders) as PriceField[];
export type EditedPrice=Record<PriceField,string>;
export type SheetPrices=Map<string,EditedPrice>;
export const blankPrice=():EditedPrice=>({unitPrice:'',moldFee:'',moq:'',leadDays:'',note:''});

export function editPrices(invitation:SrmInvitation):SheetPrices{
  const saved=new Map(invitation.prices.map(p=>[p.id,p]));
  return new Map(invitation.items.map(item=>{
    const target=blankPrice(),price=saved.get(item.id);
    if(price)for(const field of priceFields)target[field]=String(price[field]??'');
    return [item.id,target];
  }));
}

export function validatePrice(field:PriceField,raw:string,required:boolean){
  if(field==='note')return raw.length>1000?'备注不能超过 1000 字':'';
  const label=srmPriceHeaders[field].split(' ')[0],value=raw.trim();
  if(!value)return required?(field==='moldFee'?'无模具费请填 0':'请填写'+label):'';
  if(field==='leadDays')return /^\d+$/.test(value)&&Number.isSafeInteger(+value)&&+value>0?'':'交期须为正整数';
  if(!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(value)||!Number.isFinite(+value))return label+'请填非负数，最多 6 位小数';
  if(field!=='moldFee'&&+value<=0)return label+'须大于 0';
  if(+value>100_000_000)return label+'不能超过 1 亿';
  return '';
}

export function inspectPrices(items:SrmLine[],prices:SheetPrices,required:boolean){
  const errors:{item:SrmLine;field:PriceField;error:string}[]=[];
  const warnings:string[]=[];
  const rows:SrmPrice[]=items.map(item=>{
    const price=prices.get(item.id)!;
    for(const field of priceFields){
      const error=validatePrice(field,price[field],required);
      if(error)errors.push({item,field,error});
    }
    const number=(v:string)=>v.trim()===''?null:Number(v);
    const moq=number(price.moq);
    if(moq!==null&&moq>item.qty){
      const extra=(moq-item.qty).toLocaleString('zh-CN',{maximumFractionDigits:8});
      warnings.push('第 '+item.lineNo+' 行起订量超过需求 '+extra+' '+item.unit);
    }
    return {id:item.id,unitPrice:number(price.unitPrice),moldFee:number(price.moldFee),moq,
      leadDays:number(price.leadDays),note:price.note};
  });
  return {errors,rows,warnings};
}
