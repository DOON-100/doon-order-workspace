// Read-only workbook profiler. Output contains private business choices: choose an ignored/private path.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
const args=process.argv.slice(2),inputs=[];let output='';for(let i=0;i<args.length;i++){if(args[i]==='--input'&&args[i+1])inputs.push(path.resolve(args[++i]));else if(args[i]==='--output'&&args[i+1])output=path.resolve(args[++i]);else throw Error('Use --input file.xlsx (repeatable) --output private/catalog.json');}
if(!inputs.length||!output)throw Error('At least one input and an explicit private output are required');
const root=process.cwd();execFileSync('git',['check-ignore','--quiet',output],{cwd:root,stdio:'pipe',windowsHide:true});
await fs.mkdir(path.dirname(output),{recursive:true});const folder=await fs.mkdtemp(path.join(root,'test-output/ar-field-profiler-')),module=path.join(folder,'profile.mjs');
await build({stdin:{contents:"export {profileArFieldWorkbooks} from './lib/ar-field-profiler';",resolveDir:root,loader:'ts'},outfile:module,bundle:true,platform:'node',format:'esm',packages:'external',plugins:[{name:'read-only-store',setup(b){b.onResolve({filter:/^\.\/store$/},()=>({path:'store',namespace:'catalog'}));b.onLoad({filter:/.*/,namespace:'catalog'},()=>({contents:'export class AppError extends Error{};'}));}}]});
const {profileArFieldWorkbooks}=await import(pathToFileURL(module));const sources=await Promise.all(inputs.map(async filename=>{const b=await fs.readFile(filename);return {filename:path.basename(filename),bytes:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};}));
const catalog=await profileArFieldWorkbooks(sources);await fs.writeFile(output,JSON.stringify(catalog,null,2),{flag:'wx'});
console.log(JSON.stringify({files:catalog.sources.length,headers:catalog.headers.length,candidates:catalog.candidates.length,monetaryCandidates:0,sourceFilesChanged:false}));
