import {build} from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),base=path.join(root,'test-output');
const {field,writeSchemas}=await import(pathToFileURL(path.join(root,'scripts/cli-field-schema.mjs')).href);
const option=process.argv.indexOf('--output'),output=option<0?path.join(root,'cli/src/process-schemas.ts'):path.resolve(process.argv[option+1]);
await fs.mkdir(base,{recursive:true});const dir=await fs.mkdtemp(path.join(base,'cli-process-contract-'));
try{
 const entry=path.join(dir,'schema.mjs');
 await build({stdin:{contents:"export {processSaveSchema,processDetailsSchema} from './lib/process-workspace';",resolveDir:root},outfile:entry,bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':root},plugins:[{name:'no-business-bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'schema'}));b.onLoad({filter:/.*/,namespace:'schema'},()=>({contents:"export const env={};export async function getChatGPTUser(){throw Error('Schema generation cannot access employee identity');}"}));}}]});
 const source=await import(pathToFileURL(entry).href),types=['iqc','material-kit','warehouse','first-article','process-quality','outsourcing-quality','oqc','packaging','shipment-release','supplier-reconciliation','complaint'];
 const core=field(source.processSaveSchema).properties,details=Object.fromEntries(types.map(type=>[type,field(source.processDetailsSchema(type)).properties]));
 await writeSchemas(output, {processFields: core, processDetails: details});
 console.log('PASS static process contracts');
}finally{const target=path.resolve(dir);if(path.dirname(target)!==base||!path.basename(target).startsWith('cli-process-contract-'))throw Error('Unsafe generated schema cleanup');await fs.rm(target,{recursive:true,force:true});}
