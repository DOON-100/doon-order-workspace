declare module 'occt-import-js' {
 type ImportMesh={attributes:{position:{array:number[]}};index:{array:number[]}};
 type Importer={ReadStepFile:(file:Uint8Array,options:null)=>{success:boolean;meshes:ImportMesh[]}};
 export default function load(options:{wasmBinary:Uint8Array}):Promise<Importer>;
}
declare module 'occt-import-js/dist/occt-import-js.wasm?url' {
 const url:string;
 export default url;
}
