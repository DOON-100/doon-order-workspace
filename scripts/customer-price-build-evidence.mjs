import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourceRoots=['app','lib','components','build','public','scripts','standalone'];
async function filesUnder(root,base=root){const result=[];for(const entry of await fs.readdir(root,{withFileTypes:true})){const absolute=path.join(root,entry.name);if(entry.isDirectory())result.push(...await filesUnder(absolute,base));else if(entry.isFile())result.push(path.relative(base,absolute).replaceAll('\\','/'));}return result.sort();}
async function hashes(root, names) {
 const result={};
 for(let i=0;i<names.length;i+=32){
  const group=names.slice(i,i+32);
  const values=await Promise.all(group.map(async name=>digest(await fs.readFile(path.join(root,name)))));
  group.forEach((name,index)=>{result[name]=values[index];});
 }
 return result;
}
async function sourceHashes(){
 const names=[];
 for(const folder of sourceRoots)for(const file of await filesUnder(folder))names.push(folder+'/'+file);
 for(const file of await filesUnder('cli/src'))if(/(?:^|-)(?:catalog|routes)\.ts$/.test(file))names.push('cli/src/'+file);
 return hashes('.',names.concat('package.json','tsconfig.json','postcss.config.mjs'));
}
export const captureCustomerPriceSourceHashes=sourceHashes;
async function artifactHashes(buildDir){return hashes(buildDir,(await filesUnder(buildDir)).filter(name=>name!=='customer-price-build-evidence.json'));}
export async function writeCustomerPriceBuildEvidence(buildDir,expectedSources){const current=await sourceHashes();if(JSON.stringify(expectedSources)!==JSON.stringify(current))throw new Error('Source changed during build; repeat the build before acceptance');const evidence={format:'customer-price-source-build-v1',builtAt:new Date().toISOString(),sourceHashes:current,artifactHashes:await artifactHashes(buildDir)};await fs.writeFile(path.join(buildDir,'customer-price-build-evidence.json'),JSON.stringify(evidence,null,2));return evidence;}
export async function verifyCustomerPriceBuildEvidence(buildDir){const filename=path.join(buildDir,'customer-price-build-evidence.json'),bytes=await fs.readFile(filename),saved=JSON.parse(bytes);if(saved.format!=='customer-price-source-build-v1'||JSON.stringify(saved.sourceHashes)!==JSON.stringify(await sourceHashes())||JSON.stringify(saved.artifactHashes)!==JSON.stringify(await artifactHashes(buildDir)))throw new Error('Source or build changed after the verified build; rebuild before browser acceptance or deployment');return {manifestSha256:digest(bytes),builtAt:saved.builtAt,sourceFiles:Object.keys(saved.sourceHashes).length,artifactFiles:Object.keys(saved.artifactHashes).length};}
