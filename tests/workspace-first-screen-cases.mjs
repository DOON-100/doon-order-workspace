import assert from 'node:assert/strict';

export async function testWorkspaceFirstScreen({api,db,identity,pass}){
 const key=name=>'synthetic_first_screen_'+name;
 const user={userId:key('user'),email:'first-screen-reader@test.invalid',username:'first-screen-reader',displayName:'Synthetic first screen reader'};
 const reader={id:key('reader'),kind:'member',userId:user.userId,email:user.email,username:user.username,name:user.displayName,role:'viewer',active:true,customers:[]};
 const account=role=>({...reader,id:key(role),userId:key(role),username:key(role),email:role+'@test.invalid',role});
 const clerk=account('clerk'),pmc=account('pmc'),supplier=account('supplier'),manager=account('admin');
 const batch=(member,suffix,statuses)=>({id:key(suffix),kind:'import',actorId:member.id,rows:statuses.map((status,index)=>({status,index}))});
 const own=batch(clerk,'own',['new','update','new','skip','error','conflict']),another=batch(pmc,'another',[]);
 const ledger={id:key('ledger'),kind:'ledger_import',actorId:pmc.id};
 const customer=(name)=>({id:key('customer_'+name),kind:'customer_account',customer:'Synthetic first screen '+name,customerCode:name,active:true,salesName:'',serviceName:''});
 const a=customer('FS-A'),b=customer('FS-B');
 const team=(name,customer)=>({id:key(name),kind:'customer_project_team',name,customerIds:[customer.id],active:true,leaderIds:[],salesMemberIds:[],serviceMemberIds:[]});
 const group=team('group_a',a),otherGroup=team('group_b',b);
 const order=(name,customer,ownerUsername)=>({id:key(name),kind:'order',orderNo:'FIRST-SCREEN-NO',customer:customer.customer,ownerUsername});
 const current=order('open_order',a,reader.username),sibling=order('sibling',a,reader.username),restricted=order('restricted',b,'elsewhere');
 const restrictedTarget={id:key('restricted_target'),kind:'engineering_drawing'};
 const audit=(name,line=current,target=line)=>({id:key(name),kind:'audit',lineId:line.id,targetId:target.id,after:{kind:line.kind,customer:line.customer}});
 const currentAudits=Array.from({length:270},(_,i)=>audit('audit_'+i));
 const inserted=[
  reader,a,b,group,otherGroup,current,sibling,restricted,restrictedTarget,clerk,pmc,supplier,manager,own,another,ledger,
  {id:key('plan'),kind:'framework_offboarding_plan',memberId:clerk.id,status:'draft'},
  {id:key('mailbox'),kind:'ie_quote_notification_mailbox',memberId:clerk.id,email:'notify@test.invalid',version:1},
  {id:key('report'),kind:'report',lineId:current.id,quantity:3},
  {id:key('sibling_report'),kind:'report',lineId:sibling.id,quantity:7},
  ...currentAudits,...Array.from({length:300},(_,i)=>audit('other_audit_'+i,sibling)),
  audit('redacted_audit',current,restrictedTarget),
 ];
 const put=db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)');
 const bump=()=>db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'").run();
 const facade=globalThis.__testEnv.DB,prepare=facade.prepare;
 const sqlReads=[],kindReads=[];
 let changeDuringHistory=false,historyChanges=0,firstHistoryBatches=0;
 const call=(action,teamId='',actor=user)=>identity.run(actor,()=>api.GET(new Request('https://orders.test/api/workspace/'+action,{
  headers:teamId?{'X-Workspace-Team':teamId}:{},
 }),{params:Promise.resolve({action:action.split('?')[0]})}));
 const read=async(action,teamId='',actor=user)=>{
  const response=await call(action,teamId,actor),body=await response.json();
  assert.equal(response.status,200,JSON.stringify(body));
  if(action.startsWith('data?'))assert.equal(response.headers.get('X-Workspace-Revision'),String(body.revision));
  return body;
 };
 try{
  for(const row of inserted)put.run(row.id,row.kind,JSON.stringify(row));
  bump();
  facade.prepare=sql=>{
   sqlReads.push(sql);
   const statement=prepare(sql);
   if(sql.includes('FROM records WHERE kind IN')){
    const bind=statement.bind.bind(statement);
    statement.bind=(...params)=>{kindReads.push(params);return bind(...params);};
   }
   if(sql.includes("WHERE kind='audit'")&&sql.includes("json_extract(data,'$.lineId')")){
    const bind=statement.bind.bind(statement);
    statement.bind=(...params)=>{
     if(params.length===1)firstHistoryBatches++;
     const bound=bind(...params),all=bound.all.bind(bound);
     bound.all=async()=>{
      const result=await all();
      if(changeDuringHistory){bump();historyChanges++;changeDuringHistory=false;}
      return result;
     };
     return bound;
    };
   }
   return statement;
  };

  const directory=await read('business-team-data');
  assert.deepEqual(directory.teams.map(team=>team.id).filter(id=>id.startsWith(key('group_'))),[group.id]);
  const navigation=await read('data?scope=navigation',group.id);
  assert.equal(navigation.me.id,reader.id);
  assert.deepEqual(navigation.customerAccounts.map(c=>c.id),[a.id]);
  assert.deepEqual(navigation.orders,[]);
  assert.equal((await call('data?scope=navigation',otherGroup.id)).status,403);

  for(const [path,allowed] of [
   ['drawing-todos',['member']],
   ['ie-quotes?scope=tasks',['member','customer_account','customer_quote_access','ie_quote_policy']],
   ['quote-request-data?mine=1&summary=1',['member','ie_quote_policy','ar_access_grant']],
  ]){
   kindReads.length=0;
   const start=sqlReads.length;
   await read(path,'',manager);
   assert.equal(kindReads.length,1,path);
   assert(kindReads[0].every(kind=>allowed.includes(kind)),path);
   assert(!sqlReads.slice(start).some(sql=>/SELECT data FROM records (?:WHERE kind!='audit' )?ORDER BY rowid/.test(sql)),path);
  }
  pass('个人画图、IE 报价与报价需求待办仅读取授权所需目录，跳过完整工作区快照');

  const importPath='data?includeAudit=0&scope=imports';
  const full=await read('data?includeAudit=0','',pmc);
  kindReads.length=0;
  const historyView=await read(importPath,'',pmc);
  assert.equal(kindReads.length,1);
  assert(['import','ledger_import'].every(kind=>kindReads[0].includes(kind)));
  assert(!kindReads[0].some(kind=>['audit','order','report','attachment'].includes(kind)));
  assert.deepEqual(historyView.imports,full.imports);
  assert.deepEqual(historyView.ledgerImports,full.ledgerImports);
  assert.deepEqual(historyView.imports.slice(0,2).map(row=>row.id),[another.id,own.id]);
  assert.equal(historyView.ledgerImports.at(-1).id,ledger.id);
  for(const field of ['orders','reports','audits','attachments'])assert.deepEqual(historyView[field],[]);
  const limited=await read(importPath,'',clerk);
  assert.deepEqual(limited.imports,[{id:own.id,kind:own.kind,actorId:clerk.id,counts:{new:2,update:1,conflict:1,skip:1,error:1}}]);
  assert.deepEqual(limited.ledgerImports,[]);
  assert.deepEqual((await read('data?scope=navigation','',clerk)).imports,[]);
  const grouped=await read(importPath,group.id,pmc);
  assert.deepEqual(grouped.imports,[]);
  assert.deepEqual(grouped.ledgerImports,[]);
  assert.deepEqual(grouped.orders,[]);
  assert(!kindReads.at(-1).some(kind=>['import','ledger_import','audit'].includes(kind)));
  assert.equal((await call(importPath,otherGroup.id)).status,403);
  assert.equal((await call(importPath,'',null)).status,401);
  assert.equal((await call(importPath,'',supplier)).status,403);
  pass('导入页仅读取授权批次和目录，工作组内不返回批次，原有订单列表与导航数据保持独立');

  const directoryPlans=await read('framework-offboarding','',manager);
  assert(directoryPlans.plans.some(plan=>plan.id===key('plan')));
  assert.deepEqual(directoryPlans.items,[]);
  assert.deepEqual(kindReads.at(-1),['member','framework_offboarding_plan','framework_offboarding_history']);
  const inboxes=await read('member-notification-mailboxes','',manager);
  assert(inboxes.mailboxes.some(box=>box.memberId===clerk.id&&box.email==='notify@test.invalid'));
  assert(!kindReads.at(-1).includes('audit'));
  assert.equal((await call('member-notification-mailboxes')).status,403);
  assert.equal((await call('framework-offboarding')).status,403);
  assert(Array.isArray((await read('ie-quote-handoffs','',manager)).handoffs));
  pass('系统设置目录和工程报价交接保留授权范围及旧通知邮箱，启动时不读取审计历史');

  const list=await read('data?includeAudit=0',group.id);
  assert.deepEqual(list.orders.map(o=>o.id),[current.id,sibling.id]);
  assert.deepEqual(list.audits,[]);
  const detail=await read('order-detail?id='+current.id,group.id);
  assert.deepEqual(detail.orders.map(o=>o.id),[current.id,sibling.id]);
  assert.deepEqual(detail.reports.map(r=>r.id),[key('report')]);
  assert.equal(detail.me.id,reader.id);
  assert.equal((await call('order-detail?id='+restricted.id,group.id)).status,403);
  assert.equal((await call('order-detail?id='+current.id,otherGroup.id)).status,403);
  assert.equal((await call('order-history?id='+restricted.id,group.id)).status,403);
  assert(!sqlReads.some(sql=>sql.includes("WHERE kind='audit'")||sql==='SELECT data FROM records ORDER BY rowid'));

  changeDuringHistory=true;
  const history=await read('order-history?id='+current.id,group.id);
  assert.equal(historyChanges,1);
  assert.equal(firstHistoryBatches,2,'A revision change must restart the history read from its first page');
  assert.deepEqual(history.audits.map(row=>row.id),currentAudits.slice(-250).reverse().map(row=>row.id));

  db.prepare('UPDATE records SET data=? WHERE id=?').run(JSON.stringify({...reader,active:false}),reader.id);
  bump();
  assert.equal((await call(importPath)).status,403);
  assert.equal((await call('order-detail?id='+current.id,group.id)).status,403);
  assert.equal((await call('order-history?id='+current.id,group.id)).status,403);
  pass('仅有订单授权的工作组可打开轻量入口；列表不读审计；详情与历史按明细授权，历史遇并发会重试');
 }finally{
  facade.prepare=prepare;
  const remove=db.prepare('DELETE FROM records WHERE id=?');
  for(const row of inserted)remove.run(row.id);
  bump();
 }
}
