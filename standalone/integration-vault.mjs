import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function integrationVault(dataDir){
 const directory=join(dataDir,'backup-keys');
 const keyPath=join(directory,'integration-settings.key');
 const file=join(dataDir,'integration-settings.enc');
 const aad=Buffer.from('doon-integrations-v1');
 function key(create){
  if(create&&!existsSync(keyPath)){
   mkdirSync(directory,{recursive:true,mode:0o700});
   writeFileSync(keyPath,randomBytes(32),{flag:'wx',mode:0o600});
  }
  const bytes=readFileSync(keyPath);
  if(bytes.length!==32)throw Error('集成主密钥无效。');
  return bytes;
 }
 function read(){
  if(!existsSync(file))return null;
  const bytes=readFileSync(file),secret=key(false);
  try{
   const decipher=createDecipheriv('aes-256-gcm',secret,bytes.subarray(0,12));
   decipher.setAAD(aad);
   decipher.setAuthTag(bytes.subarray(12,28));
   return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'));
  }finally{secret.fill(0);}
 }
 function write(state,expected){
  const lock=file+'.lock',temp=file+'.'+randomUUID();
  const exclusive=openSync(lock,'wx',0o600);
  try{
   if((read()?.version??null)!==expected)throw Object.assign(Error('集成配置已变化，请重新加载。'),{status:409});
   const iv=randomBytes(12),secret=key(expected===null);
   try{
    const cipher=createCipheriv('aes-256-gcm',secret,iv);
    cipher.setAAD(aad);
    const encrypted=Buffer.concat([cipher.update(JSON.stringify(state),'utf8'),cipher.final()]);
    const fd=openSync(temp,'wx',0o600);
    try{
     writeFileSync(fd,Buffer.concat([iv,cipher.getAuthTag(),encrypted]));
     fsyncSync(fd);
    }finally{closeSync(fd);}
    renameSync(temp,file);
   }finally{secret.fill(0);}
  }finally{
   closeSync(exclusive);
   rmSync(lock,{force:true});
   rmSync(temp,{force:true});
  }
 }
 return {read,write};
}
