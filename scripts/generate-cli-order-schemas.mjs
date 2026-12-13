import {build} from 'esbuild';
import {field,writeSchemas} from './cli-field-schema.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),base=path.resolve(root,'test-output');await fs.mkdir(base,{recursive:true});const folder=await fs.mkdtemp(path.join(base,'cli-order-contract-'));
try{
 const entry=path.join(folder,'schemas.mjs');
 await build({stdin:{contents:"export {businessSaveSchema,businessActionSchema,businessGenerateSchema,businessFieldSchemas} from './lib/handoff-business';export {salesOrderSourceSchema} from './lib/sales-order-sources';export {kingdeeSalesInputSchema} from './lib/kingdee-sales-core';",resolveDir:root},outfile:entry,bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':root},plugins:[{name:'no-server-bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'order-schema'}));b.onLoad({filter:/.*/,namespace:'order-schema'},()=>({contents:"export const env={};export async function getChatGPTUser(){throw Error('No identity in schema generation');}"}));}}]});
 const source=await import(pathToFileURL(entry).href),schemas=Object.fromEntries(Object.entries({save:source.businessSaveSchema,action:source.businessActionSchema,generate:source.businessGenerateSchema,source:source.salesOrderSourceSchema,kingdee:source.kingdeeSalesInputSchema}).map(([key,schema])=>[key,field(schema).properties])),forms=Object.fromEntries(Object.entries(source.businessFieldSchemas).map(([key,schema])=>[key,field(schema).properties]));
 const output = path.join(root, 'cli/src/order-schemas.ts');
 await writeSchemas(output, {orderSchemas: schemas, businessForms: forms});
 console.log('PASS static order input contracts');
}finally{const target=path.resolve(folder);if(path.dirname(target)!==base||!path.basename(target).startsWith('cli-order-contract-'))throw Error('Unsafe order contract cleanup');await fs.rm(target,{recursive:true,force:true});}
