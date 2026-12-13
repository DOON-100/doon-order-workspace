import {build} from 'esbuild';
import {field,writeSchemas} from './cli-field-schema.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd();await fs.mkdir(path.join(root,'test-output'),{recursive:true});const folder=await fs.mkdtemp(path.join(root,'test-output/cli-contract-'));
try{
 const entry=path.join(folder,'schemas.mjs');
 await build({stdin:{contents:"export {ieQuoteInput} from './lib/ie-quotes';export {customerQuoteInput} from './lib/customer-quotes';export {customerPriceDatasetSchema} from './lib/customer-price-archive';",resolveDir:root},outfile:entry,bundle:true,platform:'node',format:'esm',packages:'external',alias:{'@':root},plugins:[{name:'no-server-bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$|chatgpt-auth$/},()=>({path:'bindings',namespace:'cli-schema'}));b.onLoad({filter:/.*/,namespace:'cli-schema'},()=>({contents:"export const env={};export async function getChatGPTUser(){throw Error('No identity in schema generator');}"}));}}]});
 const source=await import(pathToFileURL(entry).href);
 const schemas={ie:field(source.ieQuoteInput).properties,customer:field(source.customerQuoteInput).properties,prices:field(source.customerPriceDatasetSchema).properties};
 const output = path.join(root, process.argv.includes('--draft') ? 'test-output/quote-schemas.ts' : 'cli/src/quote-schemas.ts');
 await writeSchemas(output, {quoteSchemas: schemas});
 console.log('PASS static quote input contracts');
}finally{
 const target=path.resolve(folder),base=path.resolve(root,'test-output');if(path.dirname(target)!==base||!path.basename(target).startsWith('cli-contract-'))throw Error('Unsafe contract cleanup');
 await fs.rm(target,{recursive:true,force:true});
}
