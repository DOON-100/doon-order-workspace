'use client';
import {lazy,Suspense,useRef,useMemo,useState,type PointerEvent} from 'react';
import {Button} from '@/components/ui/button';
import type {SrmCad,SrmDrawing} from '@/lib/srm-cad';
import './styles/srm-cad.css';

const Model=lazy(()=>import('./srm-cad-model'));
type Point={x:number;y:number};
function drawingBounds(data:SrmDrawing){
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 for(const {points} of data.paths)for(let i=0;i<points.length;i+=2){
  left=Math.min(left,points[i]);right=Math.max(right,points[i]);
  top=Math.min(top,-points[i+1]);bottom=Math.max(bottom,-points[i+1]);
 }
 const pad=Math.max(right-left,bottom-top,1)*0.06;
 return {x:(left+right)/2,y:(top+bottom)/2,width:right-left+2*pad,height:bottom-top+2*pad};
}
function Drawing({data}:{data:SrmDrawing}){
 const initial=useMemo(()=>drawingBounds(data),[data]);
 const [view,setView]=useState(initial),[measure,setMeasure]=useState(false),[points,setPoints]=useState<Point[]>([]);
 const [hidden,setHidden]=useState<number[]>([]);
 const layers=useMemo(()=>[...new Set(data.paths.map(p=>p.layer))],[data]);
 const paths=useMemo(()=>data.paths.map(p=>({layer:p.layer,points:p.points.map((v,i)=>i%2?-v:v).join(' ')})),[data]);
 const pan=useRef<Point|null>(null);
 function zoom(multiplier:number){
  setView(v=>{const k=Math.max(.001,Math.min(5,v.width/initial.width*multiplier));return {...v,width:initial.width*k,height:initial.height*k};});
 }
 function point(e:PointerEvent<SVGSVGElement>){
  const svg=e.currentTarget,matrix=svg.getScreenCTM();
  return matrix?new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()):null;
 }
 const distance=points.length===2&&data.mm?Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y)*data.mm:null;
 return <div className="srm-cad">
  <div className="ieq-original-zoom">
   <Button size="sm" variant="outline" onClick={()=>zoom(.75)}>放大</Button>
   <Button size="sm" variant="outline" onClick={()=>zoom(1.35)}>缩小</Button>
   <Button size="sm" variant="outline" onClick={()=>{setView(initial);setPoints([]);}}>适合窗口</Button>
   <Button size="sm" disabled={!data.mm||data.partial} variant={measure?'default':'outline'} onClick={()=>{setMeasure(v=>!v);setPoints([]);}}>测距</Button>
   <span role="status">{data.partial?'图元不完整，已禁用测距':!data.mm?'未识别单位，已禁用测距':measure?(distance===null?'依次点击图上两点':distance.toFixed(2)+' mm'):'拖动平移'}</span>
  </div>
  <div className="srm-cad-layers">{layers.map(id=><label key={id}><input type="checkbox" checked={!hidden.includes(id)} onChange={()=>{setPoints([]);setHidden(h=>h.includes(id)?h.filter(i=>i!==id):[...h,id]);}}/> 图层 {id}</label>)}</div>
  <svg role="img" aria-label="DXF 图纸" style={{cursor:measure?'crosshair':'grab'}} viewBox={[view.x-view.width/2,view.y-view.height/2,view.width,view.height].join(' ')}
   onPointerDown={e=>{const p=point(e);if(!p)return;if(measure)setPoints(v=>v.length===1?[...v,p]:[p]);else{pan.current=p;e.currentTarget.setPointerCapture(e.pointerId);}}}
   onPointerMove={e=>{const start=pan.current;if(!start)return;const p=point(e);if(p)setView({...view,x:view.x+start.x-p.x,y:view.y+start.y-p.y});}}
   onLostPointerCapture={()=>{pan.current=null;}}>
   {paths.map((path,i)=>hidden.includes(path.layer)?null:<polyline key={i} fill="none" stroke={['#225e94','#087766','#935312','#5745aa'][(path.layer-1)%4]} strokeWidth="1.35" vectorEffect="non-scaling-stroke" points={path.points}/>)}
   {points.length===2&&<line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y} stroke="#cc3816" strokeWidth="2" vectorEffect="non-scaling-stroke"/>}
   {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={Math.max(view.width,view.height)*.005} fill="#cc3816"/>)}
  </svg>
 </div>;
}
export default function CadViewer({data}:{data:SrmCad}){
 return data.kind==='dxf'?<Drawing key="drawing" data={data}/>:<Suspense fallback={<p role="status">正在加载三维视图…</p>}><Model data={data}/></Suspense>;
}
