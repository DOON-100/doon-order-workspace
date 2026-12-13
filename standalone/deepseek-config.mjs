import {createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function deepseekApiKey(requireFiles=false){
 if(process.env.DOON_REVIEW_MODE==='1'||Number(process.env.DOON_PORT)===8797)return;
 const file=process.env.DOON_DEEPSEEK_SECRET_FILE,keyFile=process.env.DOON_DEEPSEEK_KEY_FILE;
 if(!file&&!keyFile)return requireFiles?undefined:process.env.DOON_DEEPSEEK_API_KEY?.trim();
 const decode=(value,length)=>{
  if(typeof value!=='string'||!value)throw new Error();
  const bytes=Buffer.from(value,'base64');
  if(bytes.toString('base64')!==value||(length&&bytes.length!==length))throw new Error();
  return bytes;
 };
 let key;
 try{
  if(!file||!keyFile)throw new Error();
  const record=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if(record.v!==1)throw new Error();
  key=readFileSync(keyFile);
  const decipher=createDecipheriv('aes-256-gcm',key,decode(record.iv,12),{authTagLength:16});
  decipher.setAuthTag(decode(record.tag,16));
  const plain=Buffer.concat([decipher.update(decode(record.ciphertext)),decipher.final()]);
  const value=new TextDecoder('utf-8',{fatal:true}).decode(plain).trim();
  if(!value||/[\r\n\0]/.test(value))throw new Error();
  return value;
 }catch{
  throw new Error('DeepSeek 配置无效。');
 }finally{key?.fill(0);}
}

export function verifyDeepseekConfig(){
 let available=false;
 try{available=!!deepseekApiKey(true);}catch{}
 console.log(available);
 process.exitCode=available?0:1;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)verifyDeepseekConfig();
