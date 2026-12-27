import type {IDxf,IEntity,IPoint} from 'dxf-parser';
import {validateSrmCad,type SrmCad,type SrmDrawing,type SrmModel} from '@/lib/srm-cad';

const rounded=(value:number)=>Math.round(value*1e6)/1e6;
const millimeters:Record<number,number>={1:25.4,2:304.8,4:1,5:10,6:1000,13:0.001};
type DxfEntity=IEntity&{
 vertices?:(IPoint&{bulge?:number})[];shape?:boolean;center?:IPoint;radius?:number;startAngle?:number;endAngle?:number;
 extrusionDirection?:IPoint;extrusionDirectionZ?:number;
};

export function projectDxf(dxf:IDxf):SrmDrawing{
 const layers=new Map<string,number>();
 const paths:SrmDrawing['paths']=[];
 let partial=false;
 for(const e of dxf.entities as DxfEntity[]){
  const layer=dxf.tables?.layer?.layers?.[e.layer];
  if(e.visible===false||e.inPaperSpace||layer?.frozen||layer?.visible===false){partial=true;continue;}
  if((e.extrusionDirection?.z??e.extrusionDirectionZ??1)!==1){partial=true;continue;}
  const coords:number[]=[];
  if(['LINE','LWPOLYLINE','POLYLINE'].includes(e.type)&&e.vertices?.length){
   if(e.vertices.some(v=>v.bulge)){partial=true;continue;}
   for(const v of e.vertices)coords.push(v.x,v.y);
   if(e.shape)coords.push(e.vertices[0].x,e.vertices[0].y);
  }else if(['ARC','CIRCLE'].includes(e.type)&&e.center&&e.radius){
   const start=e.startAngle??0;
   let sweep=e.type==='CIRCLE'?2*Math.PI:(e.endAngle??0)-start;
   if(sweep<=0)sweep+=2*Math.PI;
   for(let i=0;i<=128;i++){
    const angle=start+i*sweep/128;
    coords.push(e.center.x+e.radius*Math.cos(angle),e.center.y+e.radius*Math.sin(angle));
   }
  }else{partial=true;continue;}
  if(coords.length<4){partial=true;continue;}
  if(!layers.has(e.layer))layers.set(e.layer,layers.size+1);
  paths.push({layer:layers.get(e.layer)!,points:coords.map(rounded)});
 }
 if(!paths.length)throw Error('图纸中没有可预览的线条，请转为对外 PDF。');
 return {kind:'dxf',mm:millimeters[Number(dxf.header?.$INSUNITS)]??null,partial,paths};
}

async function drawing(file:File){
 const {DxfParser}=await import('dxf-parser');
 const source=await file.text();
 if(source.startsWith('AutoCAD Binary DXF'))throw Error('请转为文本 DXF 或 PDF。');
 const dxf=new DxfParser().parseSync(source);
 if(!dxf?.entities)throw Error('DXF 无法解析。');
 const data=projectDxf(dxf);
 // The parser can silently skip unknown entities. Do not offer measurement for incomplete sheets.
 const section=source.split(/\r?\n\s*2\s*\r?\nENTITIES\s*\r?\n/i)[1]?.split(/\r?\n\s*0\s*\r?\nENDSEC/i)[0];
 if(!section||[...section.matchAll(/(?:^|\n)\s*0\s*\r?\n[A-Z][A-Z0-9_]*\s*(?=\r?\n|$)/g)].length!==dxf.entities.length)data.partial=true;
 return data;
}
async function model(file:File):Promise<SrmModel>{
 const [{default:url},bytes]=await Promise.all([import('occt-import-js/dist/occt-import-js.wasm?url'),file.arrayBuffer()]);
 const response=await fetch(url,{credentials:'omit'});
 if(!response.ok)throw Error('模型转换组件加载失败，请重试。');
 const wasm=await response.arrayBuffer();
 const worker=new Worker(new URL('./srm-cad-worker.ts',import.meta.url),{type:'module'});
 return new Promise<SrmModel>((resolve,reject)=>{
  const timer=setTimeout(()=>finish(null),60000);
  function finish(data:SrmModel|null){
   clearTimeout(timer);worker.terminate();
   if(data)resolve(data);else reject(Error('STEP 解析失败或超时，请简化模型或提供 PDF。'));
  }
  worker.onmessage=(event:MessageEvent<SrmModel|null>)=>finish(event.data);
  worker.onerror=()=>finish(null);
  worker.postMessage({bytes,wasm},[bytes,wasm]);
 });
}

export async function prepareSrmFile(file:File):Promise<File>{
 if(!/\.(stp|step|dxf)$/i.test(file.name))return file;
 if(file.size>32*1024*1024)throw Error('CAD 文件超过 32 MB，请先简化或转为 PDF。');
 const data:SrmCad=await (/\.dxf$/i.test(file.name)?drawing(file):model(file));
 const bytes=new TextEncoder().encode(JSON.stringify(data));
 if(!validateSrmCad(bytes))throw Error('CAD 预览无效或超过 10 MB，请简化模型或改用对外 PDF。');
 return new File([bytes],file.name+'.srmcad',{type:'application/json'});
}
