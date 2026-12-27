import load from 'occt-import-js';
import type {SrmModel} from '@/lib/srm-cad';

// Keep the original file and OCCT heap in the internal operator's short-lived worker.
self.onmessage=async(event:MessageEvent<{bytes:ArrayBuffer;wasm:ArrayBuffer}>)=>{
 try{
  const {bytes,wasm}=event.data;
  const occt=await load({wasmBinary:new Uint8Array(wasm)});
  const result=occt.ReadStepFile(new Uint8Array(bytes),null);
  if(!result.success||!result.meshes.length)throw Error('解析失败');
  const data:SrmModel={kind:'step',meshes:result.meshes.map(mesh=>({
   positions:Array.from(mesh.attributes.position.array,n=>Math.round(n*1e6)/1e6),
   indices:Array.from(mesh.index.array)
  }))};
  self.postMessage(data);
 }catch{self.postMessage(null);}
};
