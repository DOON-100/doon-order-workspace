import {certainUnit,type DeskStandard} from './ie-desk-catalog';
import {codeKey} from './ie-desk-dxf';
import {editableBom,type DeskBom} from './ie-desk-materials';
import {bomKey} from './ie-production-bom';
import type {IeQuoteSource,IeSourceInput} from './ie-quote-source';

// null 表示归一化后不唯一，不能退回另一列猜测。
function indexStandards(standards:readonly DeskStandard[],key:(part:DeskStandard)=>string){
 const index=new Map<string,DeskStandard|null>();
 for(const part of standards){
  const id=key(part);
  if(id)index.set(id,index.has(id)?null:part);
 }
 return index;
}

export function matchLegacyBom(source:IeQuoteSource,input:IeSourceInput,standards:readonly DeskStandard[]):DeskBom|undefined{
 if(input.id!==source.id||input.version!==source.version||!standards.length||!source.materials.length)return;
 const names=indexStandards(standards,item=>bomKey(item.name));
 const codes=indexStandards(standards,item=>codeKey(item.code??''));
 const originals=new Map(source.materials.map(row=>[row.id,row]));
 const locked=new Set(input.units.map(row=>row.id));
 for(const edit of input.materialEdits)locked.add(edit.id);
 for(const sheet of input.rfq?.sheets??[])for(const item of sheet.items)locked.add(item.id);
 for(const item of input.rfq?.applied??[])locked.add(item.id);
 for(const item of input.rfq?.purchase??[])locked.add(item.id);

 const bom=editableBom(source,input);
 const routes=bom.routes.slice();
 let changed=false;
 const rows=bom.rows.map((row,i)=>{
  const original=originals.get(row.id);
  if(!original||locked.has(row.id)||row.abbr||row.priceBasis||row.pick||row.bidA!=null||row.bidB!=null||row.tool!=null||
    row.name!==original.name||row.materialCode!==original.materialCode||row.specification!==original.specification||
    row.basePrice!==original.basePrice||row.usage!==original.usage||row.coefficient!==original.coefficient||
    row.unit!==original.unit||row.unitStatus!=='unknown'||routes[i].unit)return row;
  const code=codeKey(row.materialCode??'');
  const byName=names.get(bomKey(row.name)),byCode=codes.get(code);
  if(byName===null||byCode===null||byName&&byCode&&byName!==byCode)return row;
  const part=byCode??byName;
  if(!part||code&&part.code&&code!==codeKey(part.code))return row;
  const materialCode=part.code||row.materialCode;
  const unit=certainUnit(part.unit);
  if(part.name===row.name&&materialCode===row.materialCode&&!part.abbr&&!unit)return row;
  changed=true;
  if(unit)routes[i]={...routes[i],unit};
  return {...row,name:part.name,materialCode,abbr:part.abbr,unit,unitStatus:unit?'confirmed' as const:'unknown' as const};
 });
 if(changed)return {...bom,rows,routes};
}
