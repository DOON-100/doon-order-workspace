import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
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
const samplePath=(year,orderType='样板单')=>numberPath(year)+'&'+new URLSearchParams({orderType})
const withPo=(input,po,billDate=input.draft.order.billDate)=>({...input,token:token(),
  draft:{...input.draft,order:{...input.draft.order,billDate,po}}})
const voidOrder=({id,teamId,version,revision})=>({id,teamId,version,revision,status:'void',token:token()})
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
async function expectPoConflict(input) {
  const response=await request('-approve',input)
  assert.equal(response.status,409)
  assert.equal((await response.json()).error,'该生产单号已使用，请返回核对并更换单号。')
}
async function approveRestore(input,previous) {
  const restored=await ok('-approve',input)
  assert.equal(restored.row.id,previous.row.id)
  assert.equal(restored.row.status,'approved')
  assert.equal(restored.row.po,input.draft.order.po)
  assert.equal(restored.draft.order.po,restored.row.po)
  assert.equal(restored.row.version,previous.row.version+1)
  assert.equal(restored.row.revision,input.revision+1)
  assert.deepEqual(restored.versions,[restored.row.version,...previous.versions])
  const detail='-detail?id='+restored.row.id
  assert.deepEqual(await ok(detail),restored)
  const original=await ok(detail+'&version='+previous.row.version)
  assert.deepEqual(original.draft,previous.draft)
  assert.deepEqual(original.glossary,previous.glossary)
  return restored
}
try {
  for (const row of [alice,bob,...denied,team(teamId,alice,customerId),team('SYN-TEAM-B',bob,'SYN-C2'),
    {kind:'customer_account',id:'SYN-C2',customer:'Second',customerCode:'SYN-CODE-B',active:true},
    {kind:'sales_order_source',id:'SYN-OLD-SAMPLE',orderNo:'PO#2026-SYN-CODE-WEB-YB-007'},
    {kind:'kingdee_sales_draft',id:'SYN-OLD-STANDARD',orderNo:'PO#2026-SYN-CODE-010'},
    {kind:'order',id:'SYN-OLD-CUSTOM',orderNo:'PO# 2026-SYN-CODE-样板 / Ref-A'},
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
  assert.equal(data.salesFormatVersion,4)
  assert.equal(data.draftImageReuse,true)
  assert.equal(data.teamId,teamId)
  assert.equal(data.customers.length,1)
  assert.deepEqual(data.customers[0].salespeople,[alice.name])
  await fails(401,'-rules',undefined,null,teamId)
  await fails(400,'-rules',undefined,alice)
  await fails(403,'-rules',undefined,bob,teamId)
  await fails(409,'-rules?teamId=SYN-TEAM-B',undefined,h.admin,teamId)
  const rules=await ok('-rules',undefined,alice,teamId)
  assert.equal(rules.teamId,teamId)
  assert.equal(rules.schemaVersion,1)
  assert.equal(rules.salesFormatVersion,data.salesFormatVersion)
  assert.deepEqual(rules.lookup.required,['customerId'])
  assert.deepEqual(rules.lookup.optional,['customerPo','po'])
  assert.equal(rules.header.find(c=>c.field==='customer').writable,false)
  assert.equal(rules.header.find(c=>c.field==='customerPo').requiredForApproval,false)
  assert.deepEqual(rules.operations.fill.excluded,['header.customerPo'])
  assert.equal(rules.header.find(c=>c.field==='salesperson').choicesFrom,'customers.salespeople')
  assert.deepEqual(rules.line.filter(c=>c.requiredForApproval).map(c=>c.field).sort(),
    ['color','drawing','material','quantity','sourcePrice','unit'])
  const optionalFields=['modelName','model','customerColor','sku']
  assert.deepEqual(rules.optionalColumns.fields.map(c=>c.field),optionalFields)
  assert.deepEqual(rules.optionalColumns.default,[])
  assert.deepEqual(rules.optionalColumns.legacyDefault,['model'])
  assert.deepEqual(rules.line.find(c=>c.field==='lensType').optionalMaterials,['GJ','GJ-AC','GJ-TI','GJ-AC+TI'])
  assert.deepEqual(rules.line.find(c=>c.field==='lensType').choices.map(c=>c.value),['optical','sun'])
  assert.equal(rules.line.find(c=>c.field==='image').writable,true)
  assert.equal(rules.line.find(c=>c.field==='sourcePrice').scale,6)
  assert.equal(rules.line.find(c=>c.field==='remark').maxLength,4000)
  assert.equal(rules.note.find(c=>c.field==='text').maxLength,2000)
  assert.equal(rules.note.find(c=>c.field==='images').maxItems,4)
  assert.equal(rules.images.writable,true)
  assert.equal(rules.images.maxBytes,2*1024*1024)
  assert.equal(rules.images.download,'cell-get')
  assert.equal(rules.partCells.maxLength,1000)
  assert.deepEqual(rules.partCells.channels,['source','zh','en'])
  assert.deepEqual(rules.partCells.lensCodes,{optical:'P38',sun:'P39'})
  assert.deepEqual(new Set(rules.parts.map(c=>c.code)),new Set(Array.from({length:67},(_,i)=>'P'+(i+1))))
  assert(rules.parts.every(c=>c.zh&&c.en&&c.group))
  assert(!JSON.stringify(rules).includes(alice.name))
  assert.deepEqual(h.rows(),original)
  assert.equal((await ok('',undefined,h.admin)).teams.length,2)
  await fails(401,numberPath('2026'),undefined,null)
  await fails(403,numberPath('2026'),undefined,h.viewer)
  await fails(403,numberPath('2026'),undefined,bob)
  await fails(403,numberPath('2026','SYN-C2'))
  await fails(409,numberPath('2026'),undefined,h.admin,'SYN-TEAM-B')
  await fails(400,numberPath('2026-01'))
  await fails(400,samplePath('2026','样板单-无效'))
  await fails(403,samplePath('2026'),undefined,bob)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-013'})
  assert.deepEqual(await ok(samplePath('2026')),{po:'2026-SYN-CODE-YB-013'})
  assert.deepEqual(await ok(samplePath('2027','样板单-翻单')),{po:'2027-SYN-CODE-YB-'})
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
  for(const optionalColumns of [[],['model','model'],['model','P1'],['model','drawing']]){
    await fails(400,'-approve',{...approve,draft:{...draft,optionalColumns}})
  }
  for(const patch of [{sku:'0001'},{lensType:''},{material:'GJ',lensType:'unknown'},{modelName:'a'.repeat(257)}]){
    await fails(400,'-approve',{...approve,draft:{...draft,lines:[{...line,...patch}]}})
  }
  await fails(400,'-approve',{...approve,draft:{...draft,order:{...order,reviewedAt:'2026-01-15T00:00:00Z',formatVersion:2},
    lines:[{...line,urgent:true,requestedDelivery:'2026-01-01'}]}})
  await fails(400,'-approve',{...approve,draft:{...draft,lines:[{...line,pFields:{P10:'Black SYN-123'}}]}})
  const sample={...approve,draft:{...draft,order:{...order,orderType:'样板单'}}}
  for(const input of [approve,sample]) {
    for (const po of ['   ','2026-SYN-CODE-','2026-SYN-CODE-   ','2026-SYN-CODE-YB-','SYN-CODE-YB-006-01','C93-YB-006-01',
      '2025-SYN-CODE-YB-006-01','2026-SYN-OTHER-006','2026-SYN-CODEX-006'])
      await fails(400,'-approve',withPo(input,po))
    await fails(400,'-approve',withPo(input,'','2027-01-15'))
  }
  for(const suffix of ['003-01','YB-004-2','005复色3','WEB-YB-007','010','WEB-012','B-999'])
    await expectPoConflict(withPo(sample,'2026-SYN-CODE-'+suffix))
  await expectPoConflict(withPo(approve,'  2026-SYN-CODE-样板 / ref-a  '))
  const first=await ok('-approve',approve), {id,po}=first.row
  assert.equal(po,'2026-SYN-CODE-013')
  assert.equal(first.draft.order.po,po)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-014'})
  await expectPoConflict(withPo(sample,'  2026-SYN-CODE-013  '))
  assert.equal(first.row.reviewedBy,alice.name)
  assert.equal(first.row.reviewer,approve.reviewer)
  assert.equal(first.row.total,4.01)
  assert.equal(first.draft.order.reviewedAt,first.row.reviewedAt)
  assert.equal(first.draft.order.formatVersion,4)
  assert.deepEqual(first.draft.optionalColumns,['model'])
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
  const revision={...approve,token:token(),id,version:1,revision:1,glossaryVersion:1,
    draft:{...draft,note,optionalColumns:optionalFields,lines:[{...line,quantity:'4',material:'GJ-AC+TI',lensType:'',
      modelName:'SYN-MIX',customerColor:'00Bb',sku:'000042'}]}}
  await fails(403,'-approve',revision,bob)
  await fails(400,'-approve',withPo(revision,'2026-SYN-CODE-014'))
  await fails(409,'-approve',withPo(revision,po,'2027-01-15'))
  const second=await ok('-approve',revision)
  assert.equal(second.row.po,po)
  assert.deepEqual(second.draft.optionalColumns,optionalFields)
  assert.equal(second.draft.lines[0].lensType,'')
  assert.deepEqual((await ok('')).orders.map(r=>[r.modelNames,r.models,r.customerColors,r.skus]),[['SYN-MIX','SYN-M','00Bb','000042']])
  assert.deepEqual((await ok(detail)).draft.lines,revision.draft.lines)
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
  const restoreInput=({id,teamId,customerId,version,revision,reviewer},draft)=>({
    id,teamId,customerId,version,revision,reviewer,draft,restore:true,token:token(),glossaryVersion:latest.glossaryVersion
  })
  const status=voidOrder(second.row)
  await fails(403,'-status',status,bob)
  const voided=await ok('-status',status)
  assert.deepEqual(voided,{...second.row,status:'void',revision:3})
  assert.deepEqual(await ok('-status',status),voided)
  await fails(409,'-approve',{...copy,token:token()})
  assert.deepEqual((await ok(detail)).row,voided)
  await fails(400,'-status',{...status,token:token(),revision:3,status:'approved'})
  const restore=restoreInput(voided,second.draft)
  await fails(403,'-approve',restore,bob)
  await fails(400,'-approve',{...restore,id:undefined,version:undefined,revision:undefined,token:token()})
  await fails(409,'-approve',{...restore,customerId:'SYN-C2',token:token()})
  await fails(409,'-approve',{...restore,restore:undefined,token:token()})
  const restored=await approveRestore(restore,second)
  assert.deepEqual(await ok('-approve',restore),restored)
  assert.deepEqual(restored.draft.note,note)
  await fails(409,'-approve',{...restore,token:token()})
  await fails(409,'-approve',restoreInput(restored.row,restored.draft))
  await fails(409,'-approve',withPo({...approve,glossaryVersion:latest.glossaryVersion},po))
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
  assert.equal(rows.filter(row=>row.kind==='sales_entry_version').length,4)
  assert.ok(!JSON.stringify(rows).includes(image))
  const originalPut=h.env.BUCKET.put, size=h.files.size
  let arrivals=0,resume
  const ready=new Promise(resolve=>{resume=resolve})
  h.env.BUCKET.put=async (key,bytes)=>{
    await originalPut(key,bytes)
    if (++arrivals===2) resume()
    await ready
  }
  const concurrent=withPo({...sample,glossaryVersion:latest.glossaryVersion},'2026-SYN-CODE-YB-028')
  const results=await Promise.all([1,2].map(()=>request('-approve',{...concurrent,token:token()})))
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  assert.equal((await results.find(r=>r.ok).json()).row.po,concurrent.draft.order.po)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-029'})
  assert.deepEqual(await ok(samplePath('2026')),{po:'2026-SYN-CODE-YB-029'})
  await expectPoConflict(withPo(copy,concurrent.draft.order.po))
  await expectPoConflict(withPo(concurrent,manual.draft.order.po))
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
  const serviceOrder=withPo(concurrent,'2027-SYN-CODE-YB-7','2027-01-15')
  assert.deepEqual(await ok(samplePath('2027'),undefined,service),{po:'2027-SYN-CODE-YB-'})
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
  const revisedWeb=await ok('-approve',withPo(oldRevision,oldRow.po))
  assert.equal(revisedWeb.row.po,oldRow.po)
  const gap=withPo(concurrent,'2026-SYN-CODE-YB-008')
  assert.equal((await ok('-approve',gap)).row.po,gap.draft.order.po)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-036'})
  const oldSample={...first.row,id:'SYN-LEGACY-SAMPLE',orderType:'样板单',po:'2026-SYN-CODE-036'}
  h.put({kind:'sales_entry_order',id:oldSample.id,teamId,version:oldSample.version,row:oldSample})
  const reviseSample={...oldRevision,id:oldSample.id,draft:sample.draft}
  const revised=await ok('-approve',withPo(reviseSample,oldSample.po))
  assert.equal(revised.row.po,oldSample.po)
  const reorder={...copy,token:token(),sourceId:revised.row.id,sourceVersion:revised.row.version,
    draft:{...draft,order:{...order,orderType:'样板单-翻单'}}}
  const repeated=await ok('-approve',reorder)
  assert.equal(repeated.row.po,'2026-SYN-CODE-YB-037')
  assert.equal(repeated.draft.order.po,repeated.row.po)
  h.put({kind:'order',id:'SYN-CUSTOMER-YB',customer:'SYN-CODE-YB',orderNo:'2026-SYN-CODE-YB-038'})
  h.put({kind:'order',id:'SYN-CUSTOMER-YB-2',customer:'SYN-CODE-YB',orderNo:'2026-SYN-CODE-YB-999'})
  await expectPoConflict(withPo(concurrent,'2026-SYN-CODE-YB-038'))
  assert.deepEqual(await ok(samplePath('2026')),{po:'2026-SYN-CODE-YB-039'})
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-038'})

  // 作废单释放完整单号并退出续号。原号被复用后仍能读取原单，重新审核时才检查冲突。
  const recycled=await ok('-status',voidOrder(repeated.row))
  assert.deepEqual(await ok(samplePath('2026')),{po:repeated.row.po})
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-037'})
  const reused=await ok('-approve',withPo(concurrent,repeated.row.po))
  assert.equal(reused.row.po,repeated.row.po)
  assert.notEqual(reused.row.id,repeated.row.id)
  const recycledPath='-detail?id='+recycled.id
  const previous=await ok(recycledPath)
  assert.equal(previous.row.status,'void')
  const restoreSample=restoreInput(recycled,previous.draft)
  await expectPoConflict(restoreSample)
  assert.deepEqual(await ok(recycledPath),previous)
  const renumbered=withPo(restoreSample,'2026-SYN-CODE-YB-039')
  renumbered.draft.order.customerPo='SYN-UPDATED'
  const recovered=await approveRestore(renumbered,repeated)
  assert.equal(recovered.row.customerPo,'SYN-UPDATED')
  assert.deepEqual(await ok('-detail?id='+reused.row.id),reused)
  assert.deepEqual(await ok(numberPath('2026')),{po:'2026-SYN-CODE-040'})

  // 只对完整单号查重。不同前导零、类别标记及分单后缀均可独立开单。
  const standard={...approve,glossaryVersion:latest.glossaryVersion}
  for (const suffix of ['037','0037','YB-37','YB-037-01','YB-037-02','YB-38','000','1.5','12X']) {
    const po='2026-SYN-CODE-'+suffix
    assert.equal((await ok('-approve',withPo(standard,po))).row.po,po)
  }
  const custom=await ok('-approve',withPo(concurrent,'2026-SYN-CODE-YB-006-01'))
  assert.equal(custom.row.po,'2026-SYN-CODE-YB-006-01')
  const freeText=await ok('-approve',withPo(concurrent,'  2026-SYN-CODE-临时单 / Ref-B（补件）  '))
  assert.equal(freeText.row.po,'2026-SYN-CODE-临时单 / Ref-B（补件）')
  assert.equal(freeText.draft.order.po,freeText.row.po)
  await expectPoConflict(withPo(standard,'2026-SYN-CODE-临时单 / ref-b（补件）'))
  const otherCustomer={...standard,teamId:'SYN-TEAM-B',customerId:'SYN-C2',
    draft:{...draft,order:{...order,customer:'SYN-CODE-B',salesperson:bob.name}}}
  await ok('-approve',withPo(otherCustomer,'2026-SYN-CODE-B-Ref-01'),bob)
  await expectPoConflict(withPo(standard,'2026-SYN-CODE-B-ref-01'))
  assert.deepEqual(await ok(samplePath('2026')),{po:'2026-SYN-CODE-YB-040'})

  // 自定义及旧版单号均可原样修订、作废和恢复。
  const revisedCustom=await ok('-approve',{...standard,token:token(),id:custom.row.id,version:custom.row.version,
    revision:custom.row.revision,draft:custom.draft})
  assert.equal(revisedCustom.row.po,custom.row.po)
  for (const archived of [revisedWeb,revised,revisedCustom,freeText]) {
    const removed=await ok('-status',voidOrder(archived.row))
    await approveRestore(restoreInput(removed,archived.draft),archived)
  }

  // 没有可开单客户时，不能通过手填编号、停用档案或借用其他组的客户开单。
  const manualTeam='SYN-TEAM-EMPTY'
  h.put({...team(manualTeam,alice,'SYN-INACTIVE'),customerIds:['SYN-INACTIVE','SYN-EMPTY']})
  h.put({kind:'customer_account',id:'SYN-INACTIVE',customer:'Inactive',customerCode:'SYN-OFFLINE',active:false})
  h.put({kind:'customer_account',id:'SYN-EMPTY',customer:'No code',customerCode:'  ',active:true})
  const emptyGroup=await ok('',undefined,alice,manualTeam)
  assert.deepEqual(emptyGroup.customers,[])
  assert.ok(emptyGroup.teams.every(group=>!('manualSalespeople' in group)))
  const externalOrder=(code,creator=alice)=>({
    teamId:manualTeam,token:token(),customerId:`manual:${manualTeam}:${code}`,glossaryVersion:latest.glossaryVersion,
    draft:{...draft,order:{...order,customer:code,salesperson:creator.name,orderType:'样板单',po:`2026-${code}-YB-006-01`},
      lines:[{image,...line}]},
    reviewer:approve.reviewer
  })
  const external=externalOrder('SYN-NEW-12')
  const initialRows=h.rows(), initialFiles=new Map(h.files)
  for (const blocked of [external,externalOrder('SYN-CODE'),externalOrder('SYN-CODE-B'),externalOrder('SYN-OFFLINE'),
    {...external,customerId:'SYN-INACTIVE'},{...external,customerId:'SYN-EMPTY'},{...external,customerId}]) {
    await fails(403,numberPath('2026',blocked.customerId,manualTeam))
    await fails(403,'-approve',blocked)
  }
  await fails(403,'-approve',external,h.admin)
  await fails(403,'-approve',{...external,teamId,customerId})
  await fails(403,'-approve',{...standard,token:token(),customerId:`manual:${teamId}:${order.customer}`})
  assert.deepEqual(h.rows(),initialRows)
  assert.deepEqual(h.files,initialFiles)

  // 模拟升级前的手填单及原始请求回执，任何新审核都不能再使用此身份。
  function seedLegacyOrder(id,input,creator) {
    const {teamId,customerId,draft,token}=input
    const {customer,po,orderType,salesperson}=draft.order
    const row={...first.row,id,teamId,customerId,customer,po,orderType,salesperson,reviewedBy:creator.name}
    const snapshot={row,draft:{...first.draft,order:{...first.draft.order,customer,po,orderType,salesperson}},glossary:first.glossary}
    const bytes=JSON.stringify(snapshot),fileKey=id+'.json',sha256=createHash('sha256').update(bytes).digest('hex')
    const action='sales-entry-approve',requestHash=createHash('sha256').update(JSON.stringify({action,input})).digest('hex')
    h.files.set(fileKey,bytes)
    h.put({kind:'sales_entry_order',id,teamId,version:1,row,createdById:creator.id,sha256})
    h.put({kind:'sales_entry_version',id:id+'-v1',orderId:id,teamId,version:1,fileKey,sha256})
    h.put({kind:'sales_entry_request',id:'sales_entry_request_'+token,teamId,action,actorId:creator.id,targetId:id,version:1,requestHash})
    return {...snapshot,versions:[1]}
  }
  const created=seedLegacyOrder('SYN-LEGACY-MANUAL',external,alice)
  const legacyRows=h.rows(), legacyFiles=new Map(h.files)
  assert.deepEqual(await ok('-approve',external),created)
  assert.deepEqual((await ok('',undefined,alice,manualTeam)).orders,[created.row])
  assert.deepEqual(await ok('-detail?id='+created.row.id),created)
  await fails(403,'-detail?id='+created.row.id,undefined,bob)
  await fails(403,'-detail?id='+created.row.id,undefined,alice,teamId)
  await fails(403,numberPath('2026',external.customerId,manualTeam))
  await fails(403,'-approve',{...external,token:token()})
  await fails(403,'-approve',{...external,token:token(),sourceId:created.row.id,sourceVersion:1})
  await fails(403,'-approve',{...external,token:token(),id:created.row.id,version:1,revision:1,draft:created.draft})
  assert.deepEqual(h.rows(),legacyRows)
  assert.deepEqual(h.files,legacyFiles)
  const removed=await ok('-status',voidOrder(created.row))
  await fails(403,'-approve',restoreInput(removed,created.draft))
  const archived=await ok('-detail?id='+created.row.id)
  assert.deepEqual(archived,{...created,row:removed})

  const limited=seller('SYN-LIMITED')
  h.put(limited)
  h.put({kind:'customer_account',id:'SYN-OWNED',active:true,customerCode:'SYN-OWNED',salesMemberIds:[limited.id]})
  h.put(team(manualTeam,alice,'SYN-OWNED'))
  const personal=await ok('',undefined,limited,manualTeam)
  assert.deepEqual(personal.orders,[])
  await fails(403,'-detail?id='+created.row.id,undefined,limited)
  const own=externalOrder('SYN-ONLY-MINE',limited)
  await fails(403,'-approve',own,limited)
  const personalOrder=seedLegacyOrder('SYN-LEGACY-PERSONAL',own,limited)
  assert.deepEqual((await ok('',undefined,limited,manualTeam)).orders,[personalOrder.row])
  assert.deepEqual(await ok('-detail?id='+personalOrder.row.id),personalOrder)
  await fails(409,'-approve',{...own,token:token(),id:personalOrder.row.id,version:1,revision:1,customerId:'SYN-OWNED'},limited)
  h.put(team(manualTeam,alice,'SYN-INACTIVE'))
  await fails(403,'-detail?id='+personalOrder.row.id,undefined,limited)
  await fails(403,'-approve',own,limited)

  const snap=rows.find(row=>row.kind==='sales_entry_version' && row.orderId===id && row.version===restored.row.version)
  h.files.set(snap.fileKey,'{}')
  await fails(409,detail)
  console.log('销售开单 API 权限、生产单号预填与查重、作废释放与恢复冲突、审核归档、并发版本、复制翻单、公司共享词库与附件校验通过。')
} finally {
  await h.close()
}
