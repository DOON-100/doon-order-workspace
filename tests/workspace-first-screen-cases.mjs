import assert from 'node:assert/strict';

export async function testWorkspaceFirstScreen({api,db,identity,pass}){
 const key=name=>'synthetic_first_screen_'+name;
 const user={userId:key('user'),email:'first-screen-reader@test.invalid',username:'first-screen-reader',displayName:'Synthetic first screen reader'};
 const reader={id:key('reader'),kind:'member',userId:user.userId,email:user.email,username:user.username,name:user.displayName,role:'viewer',active:true,customers:[]};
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
  reader,a,b,group,otherGroup,current,sibling,restricted,restrictedTarget,
  {id:key('report'),kind:'report',lineId:current.id,quantity:3},
  {id:key('sibling_report'),kind:'report',lineId:sibling.id,quantity:7},
  ...currentAudits,...Array.from({length:300},(_,i)=>audit('other_audit_'+i,sibling)),
  audit('redacted_audit',current,restrictedTarget),
 ];
 const put=db.prepare('INSERT INTO records(id,kind,data) VALUES(?,?,?)');
 const bump=()=>db.prepare("UPDATE workspace_revision SET revision=revision+1 WHERE id='main'").run();
 const facade=globalThis.__testEnv.DB,prepare=facade.prepare;
 const sqlReads=[];
 let changeDuringHistory=false,historyChanges=0,firstHistoryBatches=0;
 const call=(action,teamId='')=>identity.run(user,()=>api.GET(new Request('https://orders.test/api/workspace/'+action,{
  headers:teamId?{'X-Workspace-Team':teamId}:{},
 }),{params:Promise.resolve({action:action.split('?')[0]})}));
 const read=async(action,teamId='')=>{
  const response=await call(action,teamId),body=await response.json();
  assert.equal(response.status,200,JSON.stringify(body));
  return body;
 };
 try{
  for(const row of inserted)put.run(row.id,row.kind,JSON.stringify(row));
  bump();
  facade.prepare=sql=>{
   sqlReads.push(sql);
   const statement=prepare(sql);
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
