import {randomUUID} from 'node:crypto';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const operations=['auth','view','change','preview','download'];
const trustedPaths=new Set(['/api/auth/cli-history','/api/auth/history','/api/auth/accounts','/api/cli-update/history','/api/workspace/read-version']);
const loginPaths=new Set(['/api/auth/cli-login','/api/auth/login']);

function operation(method,path,route){
 if(loginPaths.has(path)||path==='/api/auth/logout'||path==='/api/auth/session')return 'auth';
 if(/(?:-|\/)(preview|inspect|validate)$/.test(path))return 'preview';
 if(route?.readOnlyPreview)return 'view';
 if(route?.write||method==='POST')return 'change';
 return route?.binary?'download':'view';
}

export function createCliAudit(db,registry){
 db.exec('CREATE TABLE IF NOT EXISTS cli_operations(seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,invocationId TEXT NOT NULL,createdAt TEXT NOT NULL,username TEXT NOT NULL,accountId TEXT NOT NULL,actorId TEXT NOT NULL,actor TEXT NOT NULL,source TEXT NOT NULL,command TEXT NOT NULL,phase TEXT NOT NULL,version TEXT NOT NULL,method TEXT NOT NULL,path TEXT NOT NULL,operation TEXT NOT NULL,result TEXT NOT NULL,status INTEGER NOT NULL,durationMs INTEGER NOT NULL);'+
  'CREATE INDEX IF NOT EXISTS cli_operations_user ON cli_operations(username,seq);'+
  'CREATE INDEX IF NOT EXISTS cli_operations_trace ON cli_operations(invocationId);');
 const insert=db.prepare("INSERT INTO cli_operations(id,invocationId,createdAt,username,accountId,actorId,actor,source,command,phase,version,method,path,operation,result,status,durationMs) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',0,0)");
 const finish=db.prepare('UPDATE cli_operations SET result=?,status=?,durationMs=?,username=?,accountId=?,actorId=?,actor=?,source=? WHERE id=?');
 const identity=(current,legacy)=>current
  ? [current.account.username,current.account.id,current.member.id,current.member.name||'',legacy?'legacy':'cli']
  : ['','','','','unauthenticated'];

 function begin(req,res,pathname,current,start=performance.now()){
  const {headers,method}=req;
  const dedicated=['doon_cli_session','doon_employee_cli_session'].includes(current?.sessionCookieName);
  const version=/^doon-cli\/(\d{1,6}\.\d{1,6}\.\d{1,6})$/.exec(headers['user-agent'])?.[1]||'';
  const login=loginPaths.has(pathname);
  if(!dedicated&&!version&&pathname!=='/api/auth/cli-login'&&!/(?:^|;\s*)doon_(?:employee_)?cli_session=/.test(headers.cookie||''))return;
  const route=registry?.endpoints.get(method+' '+pathname);
  const path=route||trustedPaths.has(pathname)||login?pathname:'/api/other';
  const command=headers['x-doon-cli-command'],phase=headers['x-doon-cli-phase'],invocation=headers['x-doon-cli-invocation'];
  const id=randomUUID();
  const original=identity(login?null:current,!dedicated);
  res.setHeader('X-Doon-Request-Id',id);
  insert.run(id,uuid.test(invocation)?invocation.toLowerCase():'',new Date().toISOString(),...original,
   registry?.names.has(command)?command:'',['preview','apply'].includes(phase)?phase:'',version,method,path,operation(method,path,route));
  return (status,authenticated)=>{
   try{
    finish.run(status>=200&&status<300?'success':'failure',status,Math.round(performance.now()-start),
     ...(authenticated?identity(authenticated,pathname!=='/api/auth/cli-login'):original),id);
   }catch{console.error('CLI 操作结束状态未写入，保留待核对请求',id);}
  };
 }

 function history(query){
  const where=[],args=[];
  const invalid=()=>{throw Object.assign(Error('CLI 操作记录筛选条件无效。'),{status:400});};
  const limit=Number(query.get('limit')||50),before=query.get('before');
  if(!Number.isInteger(limit)||limit<1||limit>100)invalid();
  if(before!==null){
   if(!/^[1-9]\d*$/.test(before)||!Number.isSafeInteger(Number(before)))invalid();
   where.push('seq<?');args.push(Number(before));
  }
  for(const key of ['username','operation','result','command','trace']){
   const value=query.get(key)?.trim().toLowerCase();
   if(!value)continue;
   if(key==='trace'){
    if(!uuid.test(value))invalid();
    where.push('(id=? OR invocationId=?)');args.push(value,value);
   }else if(key==='command'){
    if(value.length>80||!/^[a-z0-9-]+(?: [a-z0-9-]+)*$/.test(value))invalid();
    where.push('command LIKE ?');args.push(value+'%');
   }else{
    if(key==='username'?!/^[a-z][a-z0-9._-]{2,31}$/.test(value):!(key==='operation'?operations:['success','failure','pending']).includes(value))invalid();
    where.push(key+'=?');args.push(value);
   }
  }
  const filter=where.length?' WHERE '+where.join(' AND '):'';
  const rows=db.prepare('SELECT seq,id,invocationId,createdAt,username,accountId,actorId,actor,source,command,phase,version,method,path,operation,result,status,durationMs FROM cli_operations'+filter+' ORDER BY seq DESC LIMIT ?').all(...args,limit+1);
  return {events:rows.slice(0,limit).map(({seq,...event})=>event),nextBefore:rows.length>limit?String(rows[limit-1].seq):null};
 }
 return {begin,history};
}
