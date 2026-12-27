// Only finite, bounded geometry may cross from the internal drawing to the external viewer.
export type SrmPath={layer:number;points:number[]};
export type SrmDrawing={kind:'dxf';mm:number|null;partial:boolean;paths:SrmPath[]};
export type SrmMesh={positions:number[];indices:number[]};
export type SrmModel={kind:'step';meshes:SrmMesh[]};
export type SrmCad=SrmDrawing|SrmModel;

function coordinates(values:unknown,stride:number,min:number):values is number[]{
 return Array.isArray(values)&&values.length>=min&&values.length%stride===0&&
  values.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e9);
}
function only(value:unknown,fields:string[]){
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===fields.length&&fields.every(k=>Object.hasOwn(value,k));
}
export function readSrmCad(bytes:Uint8Array):SrmCad|null{
 if(!bytes.length||bytes.length>10*1024*1024)return null;
 try{
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as SrmCad;
  if(data.kind==='dxf'&&only(data,['kind','mm','partial','paths'])&&
    (data.mm===null||[0.001,1,10,25.4,304.8,1000].includes(data.mm))&&typeof data.partial==='boolean'&&
    Array.isArray(data.paths)&&data.paths.length>0&&data.paths.length<=30000&&
    data.paths.every(p=>only(p,['layer','points'])&&Number.isInteger(p.layer)&&p.layer>=1&&p.layer<=256&&coordinates(p.points,2,4)))return data;
  if(data.kind==='step'&&only(data,['kind','meshes'])&&Array.isArray(data.meshes)&&
    data.meshes.length>0&&data.meshes.length<=2000&&data.meshes.every(m=>only(m,['positions','indices'])&&
     coordinates(m.positions,3,9)&&coordinates(m.indices,3,3)&&
     m.indices.every(i=>Number.isInteger(i)&&i>=0&&i<m.positions.length/3)))return data;
 }catch{return null;}
 return null;
}
export function validateSrmCad(bytes:Uint8Array){return readSrmCad(bytes)!==null;}
