'use client';
import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import type {SrmModel} from '@/lib/srm-cad';
import {Button} from '@/components/ui/button';

export default function CadModel({data}:{data:SrmModel}){
 const stage=useRef<HTMLDivElement>(null),reset=useRef<()=>void>(()=>{});
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const host=stage.current;if(!host)return;
  let renderer:THREE.WebGLRenderer;
  try{renderer=new THREE.WebGLRenderer({antialias:true});}
  catch{setFailed(true);return;}
  host.appendChild(renderer.domElement);
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,1,.01,1000);
  scene.background=new THREE.Color(0xeff4f9);
  const model=new THREE.Group();
  const material=new THREE.MeshStandardMaterial({color:0x88a5bf,metalness:.18,roughness:.46,side:THREE.DoubleSide});
  const geometries=data.meshes.map(({positions,indices})=>{
   const geometry=new THREE.BufferGeometry();
   geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
   geometry.setIndex(indices);geometry.computeVertexNormals();
   model.add(new THREE.Mesh(geometry,material));
   return geometry;
  });
  const bounds=new THREE.Box3().setFromObject(model);
  const scale=2/Math.max(bounds.getSize(new THREE.Vector3()).length(),1e-8);
  model.scale.setScalar(scale);
  model.position.copy(bounds.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
  const lamp=new THREE.DirectionalLight(0xffffff,2.3);lamp.position.set(4,6,3);
  scene.add(model,lamp,new THREE.HemisphereLight(0xf8fbff,0x8298b5,1.75));
  const controls=new OrbitControls(camera,renderer.domElement);
  const render=()=>renderer.render(scene,camera);
  controls.minDistance=.1;controls.maxDistance=40;
  controls.addEventListener('change',render);
  reset.current=()=>{
   camera.position.set(2.5,2.1,3.1).multiplyScalar(Math.max(1,1/camera.aspect));
   controls.target.set(0,0,0);controls.update();render();
  };
  let ready=false;
  const resize=new ResizeObserver(()=>{
   if(!host.clientWidth||!host.clientHeight)return;
   camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();
   renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
   renderer.setSize(host.clientWidth,host.clientHeight,false);
   if(!ready){ready=true;reset.current();}else render();
  });
  resize.observe(host);
  return ()=>{
   resize.disconnect();controls.removeEventListener('change',render);controls.dispose();
   geometries.forEach(g=>g.dispose());material.dispose();renderer.dispose();renderer.domElement.remove();
  };
 },[data]);
 return <div className="srm-cad"><div className="ieq-original-zoom">
  <Button size="sm" variant="outline" onClick={()=>reset.current()}>重置视角</Button>
  <span>拖动旋转，滚轮缩放，右键平移</span></div>
  {failed&&<p role="alert">当前设备无法启用三维渲染，请改用支持 WebGL 的浏览器。</p>}
  <div className="srm-cad-stage" aria-label="STEP 模型" ref={stage}/>
 </div>;
}
