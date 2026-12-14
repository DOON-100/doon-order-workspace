import assert from 'node:assert/strict'
import {createProcessChangeHarness} from './helpers/process-change-harness.mjs'
import './deepseek-config.mjs'

const h=await createProcessChangeHarness(), token=()=>crypto.randomUUID()
const seller=id=>({...h.viewer,id,userId:id,username:id,name:id,role:'sales'})
const alice=seller('SYN-A'), bob=seller('SYN-B')
const denied=[{...seller('SYN-OFF'),active:false},{...seller('SYN-SUPPLIER'),role:'supplier'},
  {...seller('SYN-EXTERNAL'),personnelType:'external'}]
const teamId='SYN-TEAM-A', customerId='SYN-C'
const team=(id,sales,customer)=>({kind:'customer_project_team',id,name:id,active:true,
  salesMemberIds:[sales.id],serviceMemberIds:[],leaderIds:[],customerIds:[customer]})
const numberPath=(year,customer=customerId,team=teamId)=>'-number?'+new URLSearchParams({teamId:team,customerId:customer,year})
const withPo=(input,po,billDate=input.draft.order.billDate)=>({...input,token:token(),
  draft:{...input.draft,order:{...input.draft.order,billDate,po}}})
const request=(path,body,user=alice,group='')=>h.request('sales-entry'+path,body,user,'https://synthetic.test',{'X-Workspace-Team':group})
async function ok(...args) {
  const response=await request(...args), data=await response.json()
  assert.equal(response.status,200,data.error)
  return data
}
async function fails(status,...args) {
  const response=await request(...args)
  assert.equal(response.status,status,(await response.json()).error)
}
try {
  for (const row of [alice,bob,...denied,team(teamId,alice,customerId),team('SYN-TEAM-B',bob,'SYN-C2'),
    {kind:'customer_account',id:'SYN-C2',customer:'Second',customerCode:'SYN-CODE-B',active:true},
    {kind:'sales_order_source',id:'SYN-OLD-SAMPLE',orderNo:'PO#2026-SYN-CODE-WEB-YB-007'},
    {kind:'kingdee_sales_draft',id:'SYN-OLD-STANDARD',orderNo:'PO#2026-SYN-CODE-010'},
    {kind:'order',id:'SYN-OTHER-CUSTOMER',orderNo:'2026-SYN-CODE-B-999'},
    {kind:'order',id:'SYN-NUMERIC-CUSTOMER',customer:'SYN-CODE-888',orderNo:'2026-SYN-CODE-888-01'},
    {kind:'order',id:'SYN-SPLIT',orderNo:'2026-SYN-CODE-003-01'},
    {kind:'order',id:'SYN-SAMPLE',orderNo:'2026-SYN-CODE-YB-004-2'},
    {kind:'order',id:'SYN-COLOR',orderNo:'2026-SYN-CODE-005复色3'},
    {kind:'order',id:'SYN-PREV',orderNo:'2026-SYN-CODE-WEB-012'}]) h.put(row)
  const original=h.rows()
  await fails(401,'',undefined,null)
  await fails(403,'',undefined,h.viewer)
  await fails(403,'',undefined,bob,teamId)
  await fails(403,'?teamId='+teamId,undefined,bob)
  await fails(409,'?teamId='+teamId,undefined,h.admin,'SYN-TEAM-B')
  assert.equal((await ok('?teamId='+teamId,undefined,h.admin)).teamId,teamId)
  assert.equal((await (await h.request('data?scope=navigation',undefined,alice)).json()).canUseSalesEntry,true)
  assert.equal((await (await h.request('data?scope=navigation',undefined,h.viewer)).json()).canUseSalesEntry,false)
  const data=await ok('')
  assert.equal(data.salesFormatVersion,3)
  assert.equal(data.teamId,teamId)
  assert.equal(data.customers.length,1)
  assert.deepEqual(data.customers[0].salespeople,[alice.name])
  assert.equal((await ok('',undefined,h.admin)).teams.length,2)
  await fails(401,numberPath('2026'),undefined,null)
  await fails(403,numberPath('2026'),undefined,h.viewer)
  await fails(403,numberPath('2026'),undefined,bob)
  await fails(403,numberPath('2026','SYN-C2'))
  await fails(409,numberPath('2026'),undefined,h.admin,'SYN-TEAM-B')
  await fails(400,numberPath('2026-01'))
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-013'})
  assert.deepEqual(await ok(numberPath('2026','SYN-C2','SYN-TEAM-B'),undefined,bob),{po:'2026-SYN-CODE-B-1000'})
  assert.deepEqual(await ok(numberPath('2027')),{po:'2027-SYN-CODE-'})
  assert.deepEqual(h.rows(),original)
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const order={po:'',customerPo:'SYN-PO',customer:'SYN-CODE',salesperson:alice.name,billDate:'2026-01-15',deliveryDate:'TBC',
    collection:'',orderType:'大货单',styleCode:'CP',customerGrade:'AAA',qualityGrade:'3Q'}
  const line={drawing:'SYN-D',model:'SYN-M',color:'SYN-BLACK',material:'AC',lensType:'sun',quantity:'3',
    sourcePrice:'1.335',unit:'副',requestedDelivery:'',urgent:false,image,remark:'',pFields:{P10:'Black'}}
  const draft={order,lines:[line],pColumns:['P10'],zhOverrides:{'0:P10':'黑色'},layoutReady:true}
  const approve={token:token(),teamId,customerId,reviewer:'合成签名',draft,glossaryVersion:0}
  await fails(403,'-approve',approve,bob)
  await fails(403,'-approve',{...approve,customerId:'SYN-C2'})
  await fails(403,'-approve',{...approve,draft:{...draft,order:{...order,salesperson:bob.name}}})
  await fails(409,'-approve',approve,h.admin,'SYN-TEAM-B')
  await fails(400,'-approve',{...approve,draft:{...draft,lines:[{...line,image:'data:image/png;base64,YQ=='}]}})
  await fails(400,'-approve',{...approve,draft:{...draft,lines:[{...line,sourcePrice:''}]}})
  await fails(400,'-approve',{...approve,draft:{...draft,autoLensColumns:['P10']}})
  await fails(400,'-approve',{...approve,draft:{...draft,order:{...order,reviewedAt:'2026-01-15T00:00:00Z',formatVersion:2},
    lines:[{...line,urgent:true,requestedDelivery:'2026-01-01'}]}})
  await fails(400,'-approve',{...approve,draft:{...draft,lines:[{...line,pFields:{P10:'Black SYN-123'}}]}})
  for(const po of ['SYN-FORGED','2025-SYN-CODE-001','2026-SYN-CODE-B-001','2026-SYN-CODE-WEB-013',
    '2026-SYN-CODE-','2026-SYN-CODE-000','2026-SYN-CODE--1','2026-SYN-CODE-1.5','2026-SYN-CODE-12X'])
    await fails(400,'-approve',withPo(approve,po))
  for(const po of ['','2027-SYN-CODE-'])await fails(400,'-approve',withPo(approve,po,'2027-01-15'))
  for(const suffix of ['003','004','005','7','007','010','012'])await fails(409,'-approve',withPo(approve,'2026-SYN-CODE-'+suffix))
  const first=await ok('-approve',approve), {id,po}=first.row
  assert.equal(po,'2026-SYN-CODE-013')
  assert.equal(first.draft.order.po,po)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-014'})
  await fails(409,'-approve',withPo(approve,'2026-SYN-CODE-0013'))
  assert.equal(first.row.reviewedBy,alice.name)
  assert.equal(first.row.reviewer,approve.reviewer)
  assert.equal(first.row.total,4.01)
  assert.equal(first.draft.order.reviewedAt,first.row.reviewedAt)
  assert.equal(first.draft.order.formatVersion,3)
  assert.deepEqual(await ok('-approve',approve),first)
  assert.equal(h.files.size,2)
  await fails(409,'-approve',{...approve,reviewer:'修改签名'})
  const detail='-detail?id='+id
  await fails(403,detail,undefined,bob)
  await fails(403,detail,undefined,h.admin,'SYN-TEAM-B')
  assert.deepEqual((await ok('',undefined,bob)).orders,[])
  assert.deepEqual((await ok('',undefined,h.admin)).orders,[first.row])
  const dict={token:token(),glossaryVersion:0,glossary:{...data.glossary,black:'新黑'}}
  for (const user of [null,...denied]) {
    await fails(user ? 403 : 401,'-glossary',undefined,user)
    await fails(user ? 403 : 401,'-glossary',dict,user)
  }
  assert.deepEqual(await ok('-glossary',undefined,h.viewer),{glossary:data.glossary,glossaryVersion:0})
  const saved=await ok('-glossary',dict)
  assert.equal(saved.glossaryVersion,1)
  assert.deepEqual(await ok('-glossary',dict,alice,'SYN-TEAM-B'),saved)
  assert.deepEqual(await ok('-glossary?teamId='+teamId,undefined,bob,'SYN-TEAM-B'),saved)
  await fails(409,'-glossary',{...dict,token:token()},bob)
  await fails(409,'-glossary',dict,bob)
  await fails(409,'-approve',{...approve,token:token()})
  assert.deepEqual(await ok(detail+'&version=1'),first)
  const note={text:'SYNTHETIC NOTE\n第二行备注',images:[image]}
  for(const invalid of [{...note,text:'x'.repeat(2001)},{...note,images:Array(5).fill(image)},{...note,images:['data:image/png;base64,YQ==']},{...note,images:['data:image/png;base64,iVBORw0KGgo=']},{...note,images:['https://example.invalid/image.png']}]){
    await fails(400,'-approve',{...approve,token:token(),glossaryVersion:1,draft:{...draft,note:invalid}})
  }
  const revision={...approve,token:token(),id,version:1,revision:1,glossaryVersion:1,draft:{...draft,note,lines:[{...line,quantity:'4'}]}}
  await fails(403,'-approve',revision,bob)
  await fails(400,'-approve',withPo(revision,'2026-SYN-CODE-014'))
  const second=await ok('-approve',revision)
  assert.equal(second.row.po,po)
  assert.equal(second.glossary.black,'新黑')
  assert.deepEqual((await ok(detail+'&version=2')).draft.note,note)
  await fails(409,'-approve',{...revision,draft:{...revision.draft,note:{...note,text:'changed'}}})
  assert.deepEqual(second.versions,[2,1])
  await fails(409,'-approve',{...revision,token:token()})
  const edit={token:token(),glossaryVersion:1,glossary:{...saved.glossary,black:'墨黑'}}
  const shared=await ok('-glossary',edit,h.viewer)
  assert.equal(shared.glossaryVersion,2)
  assert.equal(shared.glossary.black,'墨黑')
  assert.deepEqual(await ok('-glossary',undefined,bob),shared)
  assert.deepEqual(await ok('-glossary',edit,h.viewer,teamId),shared)
  await fails(409,'-glossary',{...edit,glossary:saved.glossary},h.viewer)
  await fails(409,'-glossary',{...edit,token:token()},alice)
  const legacy={...edit,token:token(),teamId,glossaryVersion:2,glossary:{...edit.glossary,black:'深黑'}}
  const latest=await ok('-glossary',legacy,bob,'SYN-TEAM-B')
  assert.equal(latest.glossaryVersion,3)
  assert.equal(latest.glossary.black,'深黑')
  assert.deepEqual(await ok('-glossary',undefined,h.viewer),latest)
  for (const user of [alice,bob,h.admin]) {
    const {glossary,glossaryVersion}=await ok('',undefined,user)
    assert.deepEqual({glossary,glossaryVersion},latest)
  }
  const originalOrder=await ok(detail+'&version=1')
  assert.deepEqual(originalOrder.draft,first.draft)
  assert.deepEqual(originalOrder.glossary,first.glossary)
  assert.deepEqual((await ok(detail)).glossary,second.glossary)
  await fails(403,detail,undefined,h.viewer)
  const copy={...approve,token:token(),sourceId:id,sourceVersion:1,glossaryVersion:latest.glossaryVersion,
    draft:{...draft,order:{...order,orderType:'大货单-翻单'}}}
  await fails(403,'-approve',copy,h.viewer)
  await fails(403,'-approve',{...copy,teamId:'SYN-TEAM-B',customerId:'SYN-C2'},bob)
  const manual=withPo(copy,'2026-SYN-CODE-0027')
  const copied=await ok('-approve',manual)
  assert.equal(copied.row.po,manual.draft.order.po)
  assert.equal(copied.draft.order.po,copied.row.po)
  assert.deepEqual(await ok('-approve',manual),copied)
  await fails(409,'-approve',{...manual,token:token()})
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-028'})
  const status={id,teamId,token:token(),revision:2,version:2,status:'void'}
  await fails(403,'-status',status,bob)
  assert.equal((await ok('-status',status)).status,'void')
  assert.equal((await ok('-status',status)).revision,3)
  await fails(409,'-approve',{...copy,token:token()})
  await fails(409,'-approve',withPo({...approve,glossaryVersion:latest.glossaryVersion},po))
  const restored=await ok('-status',{...status,token:token(),revision:3,status:'approved'})
  assert.equal(restored.version,2)
  assert.equal(restored.revision,4)
  await fails(409,'-status',{...status,token:token()})
  await fails(503,'-translate',{teamId,texts:['unlisted phrase']})
  const fetch=globalThis.fetch
  h.env.DOON_DEEPSEEK_API_KEY=token()
  let sent
  try {
    const current=await ok('')
    assert.equal(current.aiAvailable,true)
    assert.ok(!JSON.stringify(current).includes(h.env.DOON_DEEPSEEK_API_KEY))
    globalThis.fetch=async (_url,options)=>{
      const payload=JSON.parse(options.body)
      assert.equal(payload.model,'deepseek-flash')
      assert.equal(payload.thinking.type,'disabled')
      assert.equal(payload.response_format.type,'json_object')
      sent=JSON.parse(payload.messages[1].content)
      const translations={'unlisted phrase SYN-77':'合成词条 SYN-77','changed code SYN-78':'合成词条 SYN-79',extra:'无关词'}
      return Response.json({choices:[{message:{content:JSON.stringify({translations})}}]})
    }
    const translated=await ok('-translate',{teamId,texts:['black','unlisted phrase SYN-77','changed code SYN-78','unlisted phrase SYN-77']})
    assert.deepEqual(sent,['unlisted phrase SYN-77','changed code SYN-78'])
    assert.deepEqual(translated.translations,{'unlisted phrase SYN-77':'合成词条 SYN-77'})
  } finally {
    globalThis.fetch=fetch
    delete h.env.DOON_DEEPSEEK_API_KEY
  }
  const rows=h.rows()
  assert.deepEqual(rows.filter(row=>original.some(o=>o.id===row.id)),original)
  assert.equal(rows.filter(row=>row.kind==='sales_entry_glossary').length,1)
  for (const user of [bob,h.viewer]) assert.equal(rows.filter(row=>row.kind==='audit' && row.actorId===user.id).length,1)
  assert.equal(rows.filter(row=>row.kind==='audit' && row.actorId===alice.id).length,6)
  assert.equal(rows.filter(row=>row.kind==='sales_entry_version').length,3)
  assert.ok(!JSON.stringify(rows).includes(image))
  const originalPut=h.env.BUCKET.put, size=h.files.size
  let arrivals=0,resume
  const ready=new Promise(resolve=>{resume=resolve})
  h.env.BUCKET.put=async (key,bytes)=>{
    await originalPut(key,bytes)
    if (++arrivals===2) resume()
    await ready
  }
  const concurrent={...approve,glossaryVersion:latest.glossaryVersion,
    draft:{...draft,order:{...order,orderType:'样板单',po:'2026-SYN-CODE-028'}}}
  const results=await Promise.all([1,2].map(()=>request('-approve',{...concurrent,token:token()})))
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  assert.equal((await results.find(r=>r.ok).json()).row.po,concurrent.draft.order.po)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-029'})
  assert.equal(h.files.size,size+1)
  h.env.BUCKET.put=originalPut
  const service=seller('SYN-SERVICE'), other=seller('SYN-OTHER')
  const group={...team(teamId,alice,customerId),serviceMemberIds:[service.id,other.id]}
  const grant={kind:'sales_entry_grant',id:'SYN-GRANT',memberId:service.id,teamId,active:true}
  const canEnter=async user=>(await (await h.request('data?scope=navigation',undefined,user)).json()).canUseSalesEntry
  for (const item of [service,other,group]) h.put(item)
  assert.equal(await canEnter(service),false)
  await fails(403,numberPath('2027'),undefined,service)
  h.put(grant)
  assert.equal(await canEnter(service),true)
  assert.equal(await canEnter(other),false)
  assert.deepEqual((await ok('',undefined,service)).teams.map(row=>row.id),[teamId])
  await fails(403,'',undefined,service,'SYN-TEAM-B')
  await fails(403,'-approve',{...concurrent,token:token(),teamId:'SYN-TEAM-B',customerId:'SYN-C2'},service)
  const serviceOrder=withPo(concurrent,'2027-SYN-CODE-7','2027-01-15')
  assert.deepEqual(await ok(numberPath('2027'),undefined,service),{po:'2027-SYN-CODE-'})
  const approved=await ok('-approve',serviceOrder,service)
  assert.equal(approved.row.po,serviceOrder.draft.order.po)
  assert.equal(approved.row.reviewedBy,service.name)
  assert.deepEqual(await ok(numberPath('2027')),{po:'2027-SYN-CODE-008'})
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-029'})
  h.put({...group,serviceMemberIds:[other.id]})
  await fails(403,'',undefined,service)
  h.put(group)
  h.put({...grant,active:false})
  assert.equal(await canEnter(service),false)
  await fails(403,numberPath('2027'),undefined,service)
  await fails(403,'-detail?id='+approved.row.id,undefined,service)
  const oldRow={...first.row,id:'SYN-LEGACY-ENTRY',po:'2026-SYN-CODE-WEB-035'}
  h.put({kind:'sales_entry_order',id:oldRow.id,teamId,version:oldRow.version,row:oldRow})
  const oldRevision={...approve,glossaryVersion:latest.glossaryVersion,id:oldRow.id,version:oldRow.version,revision:oldRow.revision}
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-036'})
  assert.equal((await ok('-approve',withPo(oldRevision,oldRow.po))).row.po,oldRow.po)
  const gap=withPo(concurrent,'2026-SYN-CODE-008')
  assert.equal((await ok('-approve',gap)).row.po,gap.draft.order.po)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-036'})
  const snap=rows.find(row=>row.kind==='sales_entry_version' && row.version===2)
  h.files.set(snap.fileKey,'{}')
  await fails(409,detail)
  console.log('销售开单 API 权限、生产单号预填与查重、审核归档、并发版本、复制翻单、公司共享词库与附件校验通过。')
} finally {
  await h.close()
}
