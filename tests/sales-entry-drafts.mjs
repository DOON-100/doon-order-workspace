import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {crc32} from 'node:zlib'
import {build} from 'esbuild'
import {createProcessChangeHarness} from './helpers/process-change-harness.mjs'

const h=await createProcessChangeHarness()
const seller=id=>({...h.viewer,id,userId:id,username:id,name:id,email:id+'@example.invalid',role:'sales'})
const alice=seller('SYN-ALICE'),bob=seller('SYN-BOB'),outsider=seller('SYN-OUTSIDER')
const teamId='SYN-TEAM-A',otherTeam='SYN-TEAM-B',customerId='SYN-C'
const group={id:teamId,kind:'customer_project_team',name:teamId,active:true,leaderIds:[],
  customerIds:[customerId],salesMemberIds:[alice.id,bob.id]}
const order={
  po:'2026-SYN-CODE-001',customerPo:'SYN-PO',customer:'SYN-CODE',salesperson:alice.name,
  billDate:'2026-01-15',deliveryDate:'TBC',collection:'',orderType:'大货单',
  transactionType:'赊销',styleCode:'CP',customerGrade:'AAA',qualityGrade:'3Q'
}
const line={
  drawing:'SYN-D',model:'SYN-M',color:'SYN-BLACK',material:'AC',lensType:'sun',quantity:'3',
  sourcePrice:'1.335',unit:'副',requestedDelivery:'',urgent:false,image:'',remark:'',pFields:{P10:'Black'}
}
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const draft={order,lines:[{...line,image,sourcePrice:''}],pColumns:['P10','P39'],autoLensColumns:['P39'],
  zhOverrides:{'0:P10':'黑色'},layoutReady:true,note:{text:'',images:[image]}}
const create={id:randomUUID(),version:0,teamId,customerId,token:randomUUID(),draft}
const identity={teamId,id:create.id}
const path='-draft?'+new URLSearchParams(identity)
const listPath='-drafts?teamId='+teamId
const save='-draft-save',remove='-draft-delete',preview='-draft-edit-preview',apply='-draft-edit-apply'

function request(action,body,user=alice,team=teamId) {
  return h.request('sales-entry'+action,body,user,'https://synthetic.test',{'X-Workspace-Team':team})
}
async function expect(status,...args) {
  const response=await request(...args)
  const data=await response.json()
  assert.equal(response.status,status,args[0]+' '+(data.error??''))
  return data
}
const ok=(...args)=>expect(200,...args)
async function state() {
  const {revision}=await h.env.DB.prepare("SELECT revision FROM workspace_revision WHERE id='main'").first()
  return {revision,rows:h.rows(),files:new Map(h.files)}
}
async function checkImage(row) {
  const response=await request('-draft-image?'+new URLSearchParams({...identity,version:'1',...row}))
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Content-Type'),'image/png')
  const bytes=Buffer.from(await response.arrayBuffer())
  assert.deepEqual(bytes,Buffer.from(image.split(',')[1],'base64'))
  assert.equal(response.headers.get('X-Content-SHA256'),createHash('sha256').update(bytes).digest('hex'))
  assert.equal(response.headers.get('Cache-Control'),'no-store')
}
function set(sheet,field,value,options={}) {
  return {op:'set',sheet,field,value,...options}
}
async function prepare(version,operations) {
  const input={...identity,version,operations}
  const plan=await ok(preview,input)
  assert.equal(plan.version,version)
  assert.ok(plan.previewHash)
  return {plan,input:{...input,previewHash:plan.previewHash,token:randomUUID()}}
}

async function testDraftInbox() {
  const bundle=await build({
    stdin:{contents:"export {salesDraftInbox} from './app/sales-order-entry-sync'",resolveDir:process.cwd()},
    bundle:true,platform:'browser',format:'esm',write:false,loader:{'.css':'empty'}
  })
  const {salesDraftInbox}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  const at=day=>'2026-01-0'+day+'T00:00:00.000Z'
  const row={teamId,customerId,id:randomUUID(),customerPo:order.customerPo,po:order.po,version:2,origin:'cli',savedAt:at(4)}
  const other={...row,id:randomUUID(),savedAt:at(2)}
  const link={id:row.id,version:1,synced:true}
  const backup={teamId,customerId,id:randomUUID(),draft,remote:link,savedAt:at(1)}
  const local={...backup,id:randomUUID(),remote:undefined,savedAt:at(3)}
  const conflict={...backup,id:randomUUID(),conflictCopy:true,savedAt:at(5)}
  const pending={...backup,id:randomUUID(),remote:{...link,synced:false},savedAt:at(6)}

  // 同一客户的同号单据仍然分开，只有明确关联的备份与新内容共用一张卡片。
  const cards=salesDraftInbox([other,row],[backup,local,conflict])
  assert.deepEqual(cards.map(card=>card.savedAt),[4,3,2].map(at))
  assert.deepEqual(cards.map(card=>[card.local?.id,card.remote?.id]),[
    [backup.id,row.id],[local.id,undefined],[undefined,other.id]
  ])
  assert.equal(cards[0].remote.version,2)
  for(const items of [[backup,pending],[pending,backup]]){
    const merged=salesDraftInbox([row],items)
    assert.equal(merged.length,1)
    assert.equal(merged[0].local.id,pending.id)
    assert.equal(merged[0].savedAt,pending.savedAt)
  }
  for(const changed of [{teamId:otherTeam},{customerId:'SYN-OTHER'}]){
    assert.equal(salesDraftInbox([row],[{...pending,...changed}]).length,2)
  }
  // 仅在成功确认远端已删除后隐藏已保存的备份。离线和未上传的内容仍可恢复。
  assert.equal(salesDraftInbox([],[backup]).length,1)
  assert.equal(salesDraftInbox([],[backup],()=>false).length,1)
  assert.deepEqual(salesDraftInbox([],[backup,pending,conflict,local],()=>true).map(card=>card.local.id),
    [pending.id,local.id])
}

async function testDraftReconcile() {
  const bundle=await build({entryPoints:['app/sales-order-entry-reconcile.ts'],bundle:true,platform:'browser',format:'esm',write:false})
  const {reconcileSalesDraft:merge}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  const id=randomUUID(),first=randomUUID(),second=randomUUID(),inserted=randomUUID(),appended=randomUUID()
  const base={id,teamId,customerId,customer:order.customer,version:4,origin:'web',rowIds:[first,second],
    draft:{...draft,lines:[draft.lines[0],{...line,drawing:'SYN-SECOND',pFields:{P10:'White'}}]},
    source:{id:randomUUID(),teamId,customerId,version:2,revision:3,status:'approved'}}
  const local=structuredClone(base),remote=structuredClone(base)
  remote.origin='cli'
  remote.version++
  local.draft.order.collection='SYN-MANUAL'
  remote.draft.order.collection='SYN-CLI'
  remote.draft.order.qualityGrade='SYN-GRADE'
  local.draft.lines[0].drawing=''
  local.draft.lines[0].quantity='9'
  remote.draft.lines[0].quantity='8'
  remote.draft.lines[0].sourcePrice='2.20'
  remote.draft.lines[1].image=image
  remote.draft.note.images.push(image)
  local.draft.note.text='SYN-USER-NOTE'
  local.draft.zhOverrides['0:P10']='炭黑'
  remote.draft.zhOverrides['0:P10']='深黑'
  const result=merge(base,local,remote)
  assert.deepEqual(result.rowIds,base.rowIds)
  assert.equal(result.draft.order.collection,'SYN-MANUAL')
  assert.equal(result.draft.order.qualityGrade,'SYN-GRADE')
  assert.equal(result.draft.lines[0].drawing,'')
  assert.equal(result.draft.lines[0].quantity,'9')
  assert.equal(result.draft.lines[0].sourcePrice,'2.20')
  assert.equal(result.draft.lines[1].image,image)
  assert.equal(result.draft.zhOverrides['0:P10'],'炭黑')
  assert.deepEqual(result.draft.note,{text:'SYN-USER-NOTE',images:[image,image]})
  const urgent=structuredClone(remote)
  Object.assign(urgent.draft.order,{urgent:true,deliveryDate:'2026-02-21'})
  assert.equal(merge(base,local,urgent).draft.note.text,'SYN-USER-NOTE\n加急订单，要求出货日期：2026-02-21')
  const removed=structuredClone(local)
  removed.draft.note.images=[]
  assert.equal(merge(base,removed,remote),undefined,'人工删图和 CLI 追加可能改变图片序号')
  const changed=structuredClone(local)
  changed.draft.lines[0].pFields.P10='Green'
  delete changed.draft.zhOverrides['0:P10']
  assert.equal(merge(base,changed,remote).draft.zhOverrides['0:P10'],undefined,'人工改原文后不带入 CLI 给旧原文的翻译')

  // 旧草稿已有客款号。CLI 首次填写 SKU 时，保留网页正在编辑的另一格。
  const withSku=structuredClone(remote)
  withSku.draft.optionalColumns=['model','sku']
  withSku.draft.lines[0].sku='00017'
  const joined=merge(base,local,withSku)
  assert.deepEqual(joined.draft.optionalColumns,['model','sku'])
  assert.equal(joined.draft.lines[0].sku,'00017')
  assert.equal(joined.draft.lines[0].quantity,'9')
  assert.equal(merge(base,{...local,choosing:['P10','P39']},withSku),undefined,'网页尚未确认表头')
  const alternative={...local,draft:{...local.draft,optionalColumns:['model','customerColor']}}
  assert.equal(merge(base,alternative,withSku),undefined,'两端同时选择了不同的表头')
  const open={...base,draft:{...base.draft,optionalColumns:['model','sku']}}
  const writing=structuredClone(open)
  writing.draft.lines[0].sku='00018'
  const hide={...remote,draft:{...remote.draft,optionalColumns:['model']}}
  assert.equal(merge(open,writing,hide),undefined,'远端不能隐藏网页正在填写的列')
  assert.equal(merge(open,hide,{...writing,version:remote.version,origin:'cli'}),undefined,'网页不能隐藏远端新填的值')

  local.rowIds.splice(1,0,inserted)
  local.draft.lines.splice(1,0,{...line,drawing:'SYN-INSERTED'})
  local.draft.zhOverrides['1:P10']='黑'
  remote.rowIds.push(appended)
  remote.draft.pColumns.push('P22')
  remote.draft.lines.push({...line,image,drawing:'SYN-APPENDED',pFields:{P22:'灰色'}})
  remote.draft.lines[1].pFields.P22='SYN-PART'
  remote.draft.zhOverrides['1:P10']='白色'
  remote.draft.enOverrides={'2:P22':'Grey'}
  const original=structuredClone([base,local,remote])
  const combined=merge(base,local,remote)
  assert.deepEqual(combined.rowIds,[first,inserted,second,appended])
  assert.deepEqual(combined.draft.lines.map(row=>row.drawing),['','SYN-INSERTED','SYN-SECOND','SYN-APPENDED'])
  assert.deepEqual(combined.draft.lines.map(row=>row.image),[image,'',image,image])
  assert.equal(combined.draft.lines[2].pFields.P22,'SYN-PART')
  assert.deepEqual(combined.draft.pColumns,['P10','P39','P22'])
  assert.deepEqual(combined.draft.zhOverrides,{'0:P10':'炭黑','1:P10':'黑','2:P10':'白色'})
  assert.deepEqual(combined.draft.enOverrides,{'3:P22':'Grey'})
  assert.deepEqual([base,local,remote],original)
  for(const changes of [{id:randomUUID()},{teamId:otherTeam},{customerId:'SYN-OTHER'},{version:6},{version:4},
    {origin:'web'},{source:{...remote.source,revision:4}},{source:undefined},{previous:remote.source},
    {rowIds:[second,first,appended]},{rowIds:[first,second,inserted]},{rowIds:[first,first,appended]}]){
    assert.equal(merge(base,local,{...remote,...changes}),undefined)
  }
  assert.equal(merge(base,{...local,rowIds:[first,inserted]},remote),undefined)
  assert.equal(merge(base,{...local,rowIds:[first,inserted,randomUUID()]},remote),undefined)
  assert.equal(merge(base,{...local,choosing:['P10']},remote),undefined)
  assert.equal(merge(base,{...local,draft:{...local.draft,pColumns:['P39']}},remote),undefined)
  const replaced=structuredClone(remote)
  replaced.draft.lines[0].pFields.P10='Red'
  replaced.draft.zhOverrides['0:P10']='红色'
  assert.equal(merge(base,local,replaced),undefined,'不能把人工译文移到另一份原文上')
}

async function testFillByCustomerPo() {
  const find='-draft-find',fillPreview='-draft-fill-preview',fillApply='-draft-fill-apply'
  const read=id=>ok('-draft?'+new URLSearchParams({teamId,id,view:'cells'}))
  const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})
  const first={teamId,customerId,customerPo:'SYN-A01-13'}
  const equivalent={...first,customerPo:'  ｓＹｎ — Ａ０１－1 3  '}
  const other={...first,customerPo:'SYN-A01-130'}
  const createOps=[set('header','orderType','大货单'),
    set('lines','drawing','SYN-NEW-A',{rowId:'new:1'}),set('lines','quantity','7',{rowId:'new:1'})]
  const initial=await state()
  const day=today()
  const customers=await ok('-customers')
  assert.equal(customers.teamId,teamId)
  assert.deepEqual(customers.customers.map(c=>c.id),[customerId])
  assert.equal(customers.customers[0].customerCode,order.customer)
  await expect(403,'-customers',undefined,outsider)
  await expect(401,find,first,null)
  await expect(403,find,first,h.viewer)
  await expect(403,find,{...first,customerId:'SYN-C2'})
  await expect(409,find,first,alice,otherTeam)
  await expect(400,find,{...first,customerPo:'A'.repeat(257)})

  // 两次未命中的查询不得占用草稿或单号，任一提交完成后另一份新建预览失效。
  const vacant=await ok(find,first)
  assert.equal(vacant.teamId,teamId)
  assert.equal(vacant.customerId,customerId)
  assert.deepEqual(vacant.matches,[])
  assert.equal(vacant.target.version,0)
  assert.ok(vacant.target.id)
  const pending={...first,...vacant.target,operations:createOps}
  const competing={...equivalent,...(await ok(find,equivalent)).target,operations:createOps}
  assert.notEqual(competing.id,pending.id)
  await expect(403,fillPreview,pending,outsider)
  await expect(409,fillPreview,pending,alice,otherTeam)
  await expect(400,fillPreview,{...pending,operations:[set('lines','quantity','1',{rowId:randomUUID()})]})
  const proposal=await ok(fillPreview,pending)
  const secondProposal=await ok(fillPreview,competing)
  assert.equal(proposal.mode,'create')
  assert.equal(proposal.version,0)
  assert.equal(proposal.id,pending.id)
  assert.equal(proposal.totalQuantity,7)
  assert.equal((await ok(fillPreview,pending)).previewHash,proposal.previewHash)
  const commit={...pending,previewHash:proposal.previewHash,token:randomUUID()}
  await expect(409,fillApply,{...commit,customerPo:other.customerPo})
  await expect(403,fillApply,commit,outsider)
  assert.deepEqual(await state(),initial)

  const created=await ok(fillApply,commit)
  assert.equal(created.mode,'create')
  assert.equal(created.version,1)
  const afterCreate=await state()
  assert.deepEqual(await ok(fillApply,commit),created)
  await expect(409,fillApply,{...competing,previewHash:secondProposal.previewHash,token:randomUUID()})
  await expect(409,fillApply,{...commit,token:randomUUID()})
  const saved=await read(pending.id)
  assert.equal(saved.digest,created.digest)
  assert.equal(saved.origin,'cli')
  assert.equal(saved.draft.layoutReady,true)
  assert.deepEqual(saved.draft.optionalColumns,[])
  assert.equal(saved.draft.order.customerPo,first.customerPo)
  assert.equal(saved.draft.order.po,(await ok('-number?'+new URLSearchParams({
    teamId,customerId,year:saved.draft.order.billDate.slice(0,4),orderType:'大货单'
  }))).po)
  assert.equal(saved.draft.order.customer,order.customer)
  assert.equal(saved.draft.order.salesperson,alice.name)
  assert.ok([day,today()].includes(saved.draft.order.billDate))
  assert.equal(saved.draft.order.orderType,'大货单')
  assert.equal(saved.draft.order.transactionType,'赊销')
  assert.equal(saved.draft.order.styleCode,'CP')
  assert.equal(saved.draft.lines.length,1)
  assert.equal(saved.draft.lines[0].drawing,'SYN-NEW-A')
  assert.equal(saved.draft.lines[0].quantity,'7')
  const [rowId]=saved.rowIds
  assert.ok(rowId)
  const existing=await ok(find,equivalent)
  assert.deepEqual(existing.matches.map(m=>m.id),[pending.id])
  assert.deepEqual(existing.target,{id:pending.id,version:1})
  assert.deepEqual((await ok(find,first,bob)).matches,[])
  const otherTarget=await ok(find,other)
  assert.deepEqual(otherTarget.matches,[])
  assert.equal(otherTarget.target.version,0)
  assert.deepEqual(await state(),afterCreate)

  // 只补空白单元格，保留已有数量、图纸号和日期。
  const fill={...equivalent,...existing.target,operations:[
    set('lines','quantity','55',{rowId}),set('lines','drawing','SYN-REPLACEMENT',{rowId}),
    set('header','billDate','2001-01-01'),set('lines','sourcePrice','1.25',{rowId})]}
  const price=fill.operations.at(-1)
  await expect(403,fillPreview,fill,bob)
  for (const forbidden of [
    set('header','customerPo',other.customerPo),
    set('lines','quantity','55',{rowId,expected:'7'}),
    {op:'clear',sheet:'lines',field:'quantity',rowId,expected:'7'}
  ]) await expect(400,fillPreview,{...fill,operations:[price,forbidden]})
  await expect(409,fillPreview,{...fill,customerPo:other.customerPo})
  await expect(409,fillPreview,{...fill,version:2})
  const plan=await ok(fillPreview,fill)
  assert.equal(plan.mode,'fill')
  assert.equal(plan.changed,1)
  assert.equal(plan.skipped,3)
  assert.equal(plan.total,8.75)
  const fillInput={...fill,previewHash:plan.previewHash,token:randomUUID()}
  await expect(409,fillApply,{...fillInput,operations:[{...price,value:'2.50'}]})
  await expect(403,fillApply,fillInput,bob)
  assert.deepEqual(await state(),afterCreate)
  const filled=await ok(fillApply,fillInput)
  assert.equal(filled.version,2)
  assert.equal(filled.mode,'fill')
  assert.deepEqual(await ok(fillApply,fillInput),filled)
  await expect(409,fillApply,{...fillInput,token:randomUUID()})
  const latest=await read(pending.id)
  assert.deepEqual(latest.rowIds,saved.rowIds)
  assert.equal(latest.digest,filled.digest)
  assert.deepEqual(latest.draft.order,saved.draft.order)
  assert.deepEqual(latest.draft.lines,[{...saved.draft.lines[0],sourcePrice:'1.25'}])
  assert.equal(latest.cellMeta['lines.'+rowId+'.quantity'].version,1)
  assert.equal(latest.cellMeta['lines.'+rowId+'.sourcePrice'].version,2)
  const latestMatch=await ok(find,first)
  assert.deepEqual(latestMatch.target,{id:pending.id,version:2})

  // 相似单号分开写入。网页新增同号草稿后不能再默认只选择一份。
  const independent={...other,...otherTarget.target,
    operations:[set('lines','drawing','SYN-NEW-B',{rowId:'new:1'})]}
  const otherPlan=await ok(fillPreview,independent)
  await ok(fillApply,{...independent,previewHash:otherPlan.previewHash,token:randomUUID()})
  const separate=await read(independent.id)
  assert.equal(separate.draft.order.customerPo,other.customerPo)
  assert.equal(separate.draft.lines[0].drawing,'SYN-NEW-B')
  assert.deepEqual(await read(pending.id),latest)
  const nextFill={...first,...latestMatch.target,operations:[set('lines','remark','SYN-REM',{rowId})]}
  const pendingPlan=await ok(fillPreview,nextFill)
  const duplicate=await ok(save,{...create,id:randomUUID(),token:randomUUID(),
    draft:{...draft,order:{...order,customerPo:first.customerPo}}})
  const beforeAmbiguity=await state()
  const ambiguous=await ok(find,equivalent)
  assert.equal(ambiguous.target,null)
  assert.deepEqual(ambiguous.matches.map(m=>m.id).sort(),[pending.id,duplicate.id].sort())
  await expect(409,fillPreview,nextFill)
  await expect(409,fillApply,{...nextFill,previewHash:pendingPlan.previewHash,token:randomUUID()})
  assert.deepEqual((await ok(find,other)).target,{id:separate.id,version:separate.version})
  assert.deepEqual(await state(),beforeAmbiguity)
  await ok(remove,{teamId,id:duplicate.id,version:duplicate.version,token:randomUUID()})
  assert.deepEqual((await ok(find,first)).target,latestMatch.target)

  // 同组另一个客户使用相同客户单号。只填与网页默认值相同的表头也能新建草稿。
  const another={...first,customerId:'SYN-C3'}
  h.put({id:another.customerId,kind:'customer_account',customer:'SYN Third',customerCode:'SYN-THIRD',active:true})
  h.put({...group,customerIds:[customerId,another.customerId]})
  const noMatch=await ok(find,another)
  assert.deepEqual(noMatch.matches,[])
  const head={...another,...noMatch.target,operations:[set('header','styleCode','CP')]}
  const headPlan=await ok(fillPreview,head)
  assert.equal(headPlan.mode,'create')
  assert.equal(headPlan.changed,1)
  assert.equal(headPlan.skipped,0)
  const headResult=await ok(fillApply,{...head,previewHash:headPlan.previewHash,token:randomUUID()})
  assert.equal(headResult.version,1)
  const newDraft=await read(headResult.id)
  assert.equal(newDraft.draft.order.customer,'SYN-THIRD')
  assert.equal(newDraft.draft.order.styleCode,'CP')
  assert.equal(newDraft.draft.order.orderType,'')
  assert.equal(newDraft.draft.lines.length,1)
  assert.equal(newDraft.draft.lines[0].drawing,'')
  assert.equal(newDraft.lineCount,0)
  assert.deepEqual((await ok(find,first)).target,latestMatch.target)
  assert.deepEqual((await ok(find,another)).target,{id:head.id,version:1})
  const addType={...head,version:1,operations:[set('header','orderType','样板单')]}
  const addTypePlan=await ok(fillPreview,addType)
  assert.equal(addTypePlan.changed,1)
  await ok(fillApply,{...addType,previewHash:addTypePlan.previewHash,token:randomUUID()})
  const typed=(await read(head.id)).draft.order
  assert.equal(typed.orderType,'样板单')
  assert.equal(typed.po,typed.billDate.slice(0,4)+'-SYN-THIRD-YB-')
  h.put(group)
  await expect(403,find,another)
  await expect(403,fillPreview,head)
}

async function testOptionalColumns() {
  const fields=['modelName','model','customerColor','sku']
  const materials=['GJ','GJ-AC','GJ-TI','GJ-AC+TI']
  const rules=await ok('-rules')
  assert.deepEqual(rules.optionalColumns.fields.map(c=>c.field),fields)
  assert.deepEqual(rules.optionalColumns.default,[])
  assert.deepEqual(rules.optionalColumns.legacyDefault,['model'])
  assert.deepEqual(rules.line.find(c=>c.field==='lensType').optionalMaterials,materials)
  for (const field of fields) {
    const spec=rules.line.find(c=>c.field===field)
    assert.equal(spec.writable,true)
    assert.equal(spec.requiredForApproval,false)
    assert.equal(spec.type,'string')
  }

  const plan='-draft-fill-preview',submit='-draft-fill-apply'
  const id=randomUUID(),lookup={teamId,id,customerId,customerPo:'SYN-COLUMNS'}
  const target={teamId,id}
  const read=()=>ok('-draft?'+new URLSearchParams({...target,view:'cells'}))
  const commit=(input,result)=>({...input,previewHash:result.previewHash,token:randomUUID()})
  const start={...lookup,version:0,operations:[],optionalColumns:['sku']}
  const initial=await state()
  for (const field of fields) {
    const single=await ok(plan,{...lookup,version:0,operations:[set('lines',field,'0001',{rowId:'new:1'})]})
    assert.deepEqual(single.optionalColumns,[field])
    assert.equal(single.changed,1)
  }
  for (const optionalColumns of [undefined,[],['model','model'],['color'],['P38']])
    await expect(400,plan,{...start,optionalColumns})
  await expect(403,plan,start,outsider)
  const first=await ok(plan,start)
  assert.equal(first.changed,0)
  assert.equal(first.columnsChanged,true)
  assert.deepEqual(first.previousOptionalColumns,[])
  assert.deepEqual(first.optionalColumns,['sku'])
  const seed=commit(start,first)
  await expect(409,submit,{...seed,optionalColumns:['model']})
  assert.deepEqual(await state(),initial)
  const opened=await ok(submit,seed)
  assert.equal(opened.version,1)
  assert.deepEqual(await ok(submit,seed),opened)
  const empty=await read()
  assert.deepEqual(empty.draft.optionalColumns,['sku'])
  assert.equal(empty.cellMeta['optionalColumns.sku'].version,1)

  const [rowId]=empty.rowIds
  const source={modelName:'SYN-原款 Azure',model:'00123',customerColor:'00B-7',sku:'000000009876543212345'}
  const rows=[...materials,'AC'].flatMap((material,index)=>
    Object.entries({drawing:'SYN-'+index,color:'SYN-D00'+index,material,quantity:'2',sourcePrice:'1.20'})
      .map(([field,value])=>set('lines',field,value,{rowId:index?'new:'+index:rowId})))
  const input={...lookup,version:1,optionalColumns:['customerColor'],operations:[
    set('header','orderType','大货单'),...rows,
    ...Object.entries(source).map(([field,value])=>set('lines',field,value,{rowId}))
  ]}
  await expect(400,plan,{...input,operations:[set('lines','sku','1',{rowId,channel:'zh'})]})
  await expect(400,plan,{...input,operations:[set('lines','modelName','A'.repeat(257),{rowId})]})
  const proposed=await ok(plan,input)
  assert.equal(proposed.changed,input.operations.length)
  assert.deepEqual(proposed.previousOptionalColumns,['sku'])
  assert.deepEqual(proposed.optionalColumns,fields)
  assert.deepEqual(proposed.issues.filter(issue=>issue.field==='lensType').map(issue=>issue.row),[4])
  const filling=commit(input,proposed)
  // 改变显式勾选，即使写入后启用的列完全相同，也必须重新预览。
  await expect(409,submit,{...filling,optionalColumns:[]})
  const filled=await ok(submit,filling)
  const saved=await read()
  assert.equal(saved.version,2)
  assert.equal(saved.digest,filled.digest)
  assert.deepEqual(saved.optionalLensMaterials,materials)
  assert.deepEqual(saved.draft.optionalColumns,fields)
  assert.deepEqual(saved.draft.pColumns,[])
  assert.equal(saved.draft.autoLensColumns,undefined)
  for (const field of fields) {
    assert.equal(saved.draft.lines[0][field],source[field])
    assert.equal(saved.cellMeta['lines.'+rowId+'.'+field].version,2)
    assert.equal(saved.cellMeta['optionalColumns.'+field].version,field==='sku'?1:2)
  }
  const keep={...lookup,version:2,optionalColumns:[],operations:[set('lines','sku','SYN-REPLACEMENT',{rowId})]}
  const skipped=await ok(plan,keep)
  assert.equal(skipped.skipped,1)
  assert.deepEqual(skipped.optionalColumns,fields)
  assert.equal((await ok(submit,commit(keep,skipped))).version,2)

  const edit={...target,version:2,operations:[],optionalColumns:fields.slice(0,3)}
  await expect(400,preview,edit)
  await expect(400,preview,{...edit,optionalColumns:undefined})
  await expect(403,preview,edit,bob)
  const restore={...target,customerId,version:2,rowIds:saved.rowIds,token:randomUUID()}
  await expect(400,save,{...restore,draft:{...saved.draft,optionalColumns:[]}})
  await expect(409,save,{...restore,draft:{...saved.draft,optionalColumns:undefined}})
  const clear={op:'clear',sheet:'lines',rowId,field:'sku',expected:source.sku}
  await expect(409,preview,{...edit,operations:[{...clear,expected:'wrong'}]})
  const correction={...edit,operations:[clear,set('lines','P38','Clear',{rowId:saved.rowIds[4]})]}
  const corrected=await ok(preview,correction)
  assert.equal(corrected.issues.some(issue=>issue.field==='lensType'),false)
  assert.deepEqual(corrected.optionalColumns,edit.optionalColumns)
  const correctedResult=await ok(apply,commit(correction,corrected))
  assert.equal(correctedResult.version,3)
  const current=await read()
  assert.equal(current.cellMeta['optionalColumns.sku'].version,3)
  assert.equal(current.draft.lines[0].sku,'')
  assert.deepEqual(current.computed.map(row=>row.lensType),['','','','','optical'])

  const add={...edit,version:3,optionalColumns:fields}
  const beforeWeb=await ok(preview,add)
  const pending=await ok(save,{...restore,version:3,draft:current.draft,choosing:['P38',...fields]})
  assert.deepEqual(pending.choosing,['P38',...fields])
  await expect(409,apply,commit(add,beforeWeb))
  await expect(409,preview,{...add,version:pending.version})
  await expect(409,plan,{...lookup,version:pending.version,operations:[set('lines','sku',source.sku,{rowId})]})
  assert.deepEqual((await read()).draft.optionalColumns,edit.optionalColumns)
}

async function testOptionalCustomerPo() {
  const find='-draft-find',plan='-draft-fill-preview',submit='-draft-fill-apply'
  const lookup={teamId,customerId:'SYN-NO-PO'}
  const read=id=>ok('-draft?'+new URLSearchParams({teamId,id}))
  const number=async(year,orderType)=>(await ok('-number?'+new URLSearchParams({...lookup,year,orderType}))).po
  const commit=(input,preview)=>({...input,previewHash:preview.previewHash,token:randomUUID()})
  h.put({id:lookup.customerId,kind:'customer_account',customer:'SYN Blank PO',customerCode:'SYN-NOPO',active:true})
  h.put({...group,customerIds:[customerId,lookup.customerId]})
  const empty=await ok(find,lookup)
  assert.deepEqual(empty.matches,[])
  assert.equal(empty.target.version,0)
  const first={...lookup,...empty.target,operations:[
    set('header','orderType','样板单'),set('header','billDate','2031-03-16'),
    set('lines','drawing','SYN-D',{rowId:'new:1'})
  ]}
  const provisional=await ok(plan,first)
  assert.equal(provisional.suggestedPo,'2031-SYN-NOPO-YB-')
  assert.equal(provisional.suggestedPo,await number('2031','样板单'))
  assert.deepEqual((await ok(find,lookup)).matches,[],'预览不建稿、不占号')
  h.put({kind:'sales_order_source',id:'SYN-NOPO-HISTORY',orderNo:'PO#2031-SYN-NOPO-WEB-018'})
  await expect(409,submit,commit(first,provisional))
  const proposal=await ok(plan,first)
  assert.equal(proposal.suggestedPo,'2031-SYN-NOPO-YB-019')
  assert.equal(proposal.changed,first.operations.length)
  const input=commit(first,proposal)
  const saved=await ok(submit,input)
  assert.deepEqual(await ok(submit,input),saved)
  assert.equal(saved.suggestedPo,await number('2031','样板单'))
  const original=await read(first.id)
  assert.equal(original.draft.order.customerPo,'')
  assert.equal(original.draft.order.po,saved.suggestedPo)
  assert.equal(original.fixedPoYear,undefined)

  // 同客户只有一份也不能猜测。自动预填号可以重复，不作为选定草稿的依据。
  const blank=await ok(find,{...lookup,customerPo:'  '})
  const auto={...lookup,po:saved.suggestedPo}
  for (const result of [blank,await ok(find,auto),await ok(find,{...lookup,customerPo:saved.suggestedPo})]) {
    assert.deepEqual(result.matches.map(row=>row.id),[first.id])
    assert.equal(result.target,null)
  }
  assert.deepEqual((await ok(find,lookup,bob)).matches,[])
  assert.equal(blank.newDraft.version,0)
  assert.notEqual(blank.newDraft.id,first.id)
  const separate={...lookup,...blank.newDraft,operations:first.operations}
  const stale=await ok(plan,separate)
  const rowId=original.rowIds[0]
  const fill={...auto,id:first.id,version:saved.version,operations:[
    set('lines','drawing','SYN-OTHER',{rowId}),set('lines','quantity','7',{rowId})
  ]}
  await expect(403,plan,fill,bob)
  await expect(409,plan,{...fill,customerId,po:undefined})
  const filling=await ok(plan,fill)
  assert.equal(filling.skipped,1)
  assert.equal(filling.changed,1)
  await ok(submit,commit(fill,filling))
  const updated=await read(first.id)
  assert.equal(updated.draft.lines[0].drawing,'SYN-D')
  assert.equal(updated.draft.lines[0].quantity,'7')
  await expect(409,submit,commit(separate,stale))
  const created=await ok(submit,commit(separate,await ok(plan,separate)))
  assert.equal(created.suggestedPo,saved.suggestedPo)
  const candidates=await ok(find,lookup)
  assert.equal(candidates.target,null)
  assert.deepEqual(candidates.matches.map(m=>m.id).sort(),[first.id,created.id].sort())
  const byChoice={...fill,version:updated.version,operations:[set('lines','model','SYN-ONE',{rowId})]}
  assert.equal((await ok(plan,byChoice)).changed,1,'同一预填号可按已选草稿继续')

  const change=async(version,field,value,expected)=>{
    const input={teamId,id:first.id,version,operations:[set('header',field,value,{expected})]}
    await ok(apply,commit(input,await ok(preview,input)))
    return read(first.id)
  }
  const standard=await change(updated.version,'orderType','大货单','样板单')
  assert.equal(standard.draft.order.po,await number('2031','大货单'))
  const renamed=await change(standard.version,'billDate','2032-01-01','2031-03-16')
  assert.equal(renamed.draft.order.po,'2032-SYN-NOPO-')
  assert.equal((await read(created.id)).draft.order.po,saved.suggestedPo)

  // 人工先填数量，补空保护原格。点名改错需匹配原值，预览后人工改动必须使旧提交失效。
  const web=async(current,quantity)=>ok(save,{...lookup,id:current.id,version:current.version,
    token:randomUUID(),rowIds:current.rowIds,fixedPoYear:'2032',draft:{...current.draft,
      order:{...current.draft.order,po:'2032-SYN-NOPO-MANUAL'},lines:[{...current.draft.lines[0],quantity}]}})
  const human=await web(renamed,'100')
  const quantity=set('lines','quantity','200',{rowId})
  const target={teamId,id:human.id,version:human.version}
  const keep=await ok(plan,{...target,...lookup,operations:[quantity]})
  assert.equal(keep.changed,0)
  assert.equal(keep.skipped,1)
  const requested={...target,operations:[{...quantity,expected:'100'}]}
  const staleEdit=commit(requested,await ok(preview,requested))
  const newer=await web(human,'150')
  await expect(409,apply,staleEdit)
  await expect(409,preview,{...requested,version:newer.version})
  const correction={...target,version:newer.version,operations:[{...quantity,expected:'150'}]}
  await ok(apply,commit(correction,await ok(preview,correction)))
  const corrected=await read(human.id)
  assert.equal(corrected.draft.lines[0].quantity,'200')
  assert.equal(corrected.draft.order.po,'2032-SYN-NOPO-MANUAL')
  assert.deepEqual(corrected.draft.lines[0],{...newer.draft.lines[0],quantity:'200'})
  h.put(group)
}

async function testLiveDrafts() {
  const livePath='-draft-live?teamId='+teamId
  const watch=(known=[],user=alice)=>ok(livePath+(known.length?'&known='+known.join(','):''),undefined,user)
  const read=id=>ok('-draft?'+new URLSearchParams({teamId,id,view:'cells'}))
  const fillPreview='-draft-fill-preview',fillApply='-draft-fill-apply'
  const lookup={teamId,customerId,customerPo:'SYN-LIVE-PO'}
  const first={...lookup,...(await ok('-draft-find',lookup)).target,operations:[
    set('header','orderType','样板单'),
    ...Array.from({length:30},(_,i)=>set('lines','drawing','SYN-ROW-'+i,{rowId:'new:'+(i+1)}))]}
  const initial=await state()
  await expect(401,livePath,undefined,null)
  await expect(403,livePath,undefined,h.viewer)
  await expect(403,livePath,undefined,outsider)
  await expect(409,livePath,undefined,alice,otherTeam)
  assert.deepEqual((await watch([],bob)).runs,[])
  assert.deepEqual(await state(),initial)

  // 同组同事打开网页不会订阅本人的输入。本人未打开网页时不保留通知。
  const offline={...first,id:randomUUID(),customerPo:'SYN-OFFLINE'}
  const offPlan=await ok(fillPreview,offline)
  await ok(fillApply,{...offline,token:randomUUID(),previewHash:offPlan.previewHash})
  const start=await watch()
  assert.deepEqual(start.runs,[])
  assert.deepEqual(start.inFlight,[])
  const offlineSaved=await read(offline.id)
  assert.equal(offlineSaved.version,1)
  assert.equal(offlineSaved.draft.lines[0].drawing,offline.operations[1].value)
  assert.equal(start.teamId,teamId)
  assert.ok(start.listVersion)
  assert.equal(start.listVersion,(await ok(listPath)).listVersion)

  // 写入快照、提交数据库之前读取一次。批量保存不能等待网页展示，允许后台清理计时器。
  async function observe(action,input) {
    const before=await watch()
    const bucket=h.env.BUCKET,put=bucket.put,timeout=globalThis.setTimeout,timers=[]
    let during,result
    try {
      bucket.put=async(...args)=>{
        await put(...args)
        during=await watch()
        assert.deepEqual((await watch([],bob)).inFlight,[])
        assert.deepEqual((await watch([],h.admin)).inFlight,[])
      }
      globalThis.setTimeout=(callback,ms,...args)=>{
        const timer=timeout(callback,ms,...args)
        if (ms>=1000) timers.push(timer)
        return timer
      }
      result=await ok(action,input)
    } finally {
      globalThis.setTimeout=timeout
      bucket.put=put
    }
    assert.equal(timers.some(timer=>timer.hasRef()),false,'CLI 提交不得等待网页展示')
    assert.deepEqual({...during,inFlight:[]},before)
    assert.equal(during.inFlight.length,1)
    const [saving]=during.inFlight
    assert.equal(saving.phase,'saving')
    assert.equal(saving.id,input.id)
    assert.equal(saving.processed,input.operations.length)
    assert.equal(saving.total,input.operations.length)
    assert.equal(saving.skipped,result.skipped)
    assert.equal(saving.totalRows,new Set(input.operations.filter(op=>op.sheet==='lines').map(op=>op.rowId)).size)
    assert.equal(saving.processedRows,saving.totalRows)
    assert(!JSON.stringify(saving).includes(input.token))
    assert(!('operations' in saving||'changes' in saving))
    const after=await watch()
    assert.deepEqual(after.inFlight,[])
    assert.notEqual(after.listVersion,before.listVersion)
    assert.equal(after.listVersion,(await ok(listPath)).listVersion)
    const added=after.runs.filter(run=>!before.runs.some(old=>old.runId===run.runId))
    assert.equal(added.length,1)
    const [run]=added
    assert.ok(run.runId)
    assert.equal(run.runId,saving.runId)
    // 只推送提交摘要。旧网页兼容字段保持空值，整单内容由已授权的草稿详情回读。
    assert.deepEqual(run,{
      runId:run.runId,id:input.id,teamId,customer:order.customer,customerPo:lookup.customerPo,
      version:input.version,phase:'done',totalChanges:result.changed,skipped:result.skipped,
      changes:[],durationMs:0,elapsedMs:0
    })
    assert.ok(!JSON.stringify(after).includes(input.token))
    const known=await watch(after.runs.map(r=>r.runId))
    assert.deepEqual(known,after)
    const persisted=await read(run.id)
    assert.equal(persisted.version,run.version+1)
    assert.equal(persisted.digest,result.digest)
    return {result,run,persisted}
  }

  const firstPlan=await ok(fillPreview,first)
  const firstInput={...first,token:randomUUID(),previewHash:firstPlan.previewHash}
  await expect(409,fillApply,{...firstInput,previewHash:'0'.repeat(64)})
  const afterPreview=await watch()
  assert.equal(afterPreview.listVersion,start.listVersion)
  assert.deepEqual(afterPreview.runs,[])
  const {result:created,run:creation,persisted:saved}=await observe(fillApply,firstInput)
  assert.equal(creation.totalChanges,first.operations.length,'自动设置的客户和客户单号不计入 CLI 写入数')
  assert.equal(creation.skipped,0)
  assert.equal(saved.draft.order.orderType,first.operations[0].value)
  assert.deepEqual(saved.draft.lines.map(row=>row.drawing),first.operations.slice(1).map(op=>op.value))
  assert.deepEqual((await ok('-draft-find',lookup)).target,{id:first.id,version:1})
  assert.deepEqual((await watch([creation.runId],bob)).runs,[])
  assert.deepEqual((await watch([],h.admin)).runs,[])
  const other=h.rows().find(row=>row.id===otherTeam)
  h.put({...other,salesMemberIds:[...other.salesMemberIds,alice.id]})
  assert.deepEqual((await ok('-draft-live?teamId='+otherTeam,undefined,alice,otherTeam)).runs,[])
  h.put(other)
  assert.deepEqual(await ok(fillApply,firstInput),created)
  assert.deepEqual((await watch()).runs,[creation])

  // 网页保存后，补填只统计实际写入和跳过数量，通知不包含单元格或图片。
  const originalRemark='SYN-PRIVATE-ORIGINAL'
  const web=await ok(save,{...create,id:first.id,token:randomUUID(),version:saved.version,
    draft:{...draft,order:{...order,customerPo:lookup.customerPo},lines:[line,{...draft.lines[0],remark:originalRemark}]}})
  const rowId=web.rowIds[1]
  const fill={...lookup,id:web.id,version:web.version,operations:[
    set('lines','quantity','56',{rowId}),set('lines','sourcePrice','3.25',{rowId})]}
  assert.deepEqual((await watch()).runs,[])
  const plan=await ok(fillPreview,fill)
  assert.equal(plan.skipped,1)
  assert.deepEqual((await watch()).runs,[])
  const {run:fillEvent,persisted:current}=await observe(fillApply,{...fill,token:randomUUID(),previewHash:plan.previewHash})
  assert.equal(fillEvent.skipped,1)
  assert.equal(fillEvent.totalChanges,1)
  assert.ok(!JSON.stringify(fillEvent).includes(image))
  assert.equal(current.draft.lines[1].quantity,line.quantity)
  assert.equal(current.draft.lines[1].sourcePrice,'3.25')
  assert.equal(current.draft.lines[1].remark,originalRemark)
  const noOp={...fill,version:current.version}
  const noOpPlan=await ok(fillPreview,noOp)
  assert.equal(noOpPlan.changed,0)
  const beforeNoOp=await watch()
  await ok(fillApply,{...noOp,token:randomUUID(),previewHash:noOpPlan.previewHash})
  assert.deepEqual(await watch(),beforeNoOp)

  // 连续提交保留两个批次。撤权时立即隐藏已完成的通知，也不能用原预览继续写入。
  const edit={teamId,id:web.id,version:current.version,operations:[set('lines','remark','SYN-CLI',{rowId,expected:originalRemark})]}
  const proposal=await ok(preview,edit)
  const {result:edited,run:editEvent,persisted:updated}=await observe(apply,{...edit,token:randomUUID(),previewHash:proposal.previewHash})
  const consecutive=await watch()
  assert.deepEqual(consecutive.runs,[editEvent,fillEvent])
  const feed=JSON.stringify(consecutive)
  for (const privateValue of [originalRemark,'SYN-CLI',rowId,'3.25',image]) assert.ok(!feed.includes(privateValue))
  assert.equal(updated.draft.lines[1].remark,'SYN-CLI')
  const next={...edit,version:edited.version,operations:[set('header','collection','SYN-NEW')]}
  const nextPreview=await ok(preview,next)
  const nextApply={...next,token:randomUUID(),previewHash:nextPreview.previewHash}
  h.put({...group,customerIds:[]})
  assert.deepEqual((await watch()).runs,[])
  await expect(403,apply,nextApply)
  h.put(group)
  assert.deepEqual(await watch(),consecutive)

  // 网页在预览后先保存同一个版本。旧通知撤回，过期提交不生成通知，也不覆盖网页内容。
  const latest=await ok('-draft?'+new URLSearchParams({teamId,id:web.id}))
  latest.draft.order.collection='SYN-WEB'
  await ok(save,{...create,id:web.id,token:randomUUID(),version:edited.version,rowIds:latest.rowIds,draft:latest.draft})
  const afterWeb=await state(),webFeed=await watch()
  assert.deepEqual(webFeed.runs,[])
  await expect(409,apply,nextApply)
  assert.deepEqual(await watch(),webFeed)
  assert.deepEqual(await state(),afterWeb)
  const final=await read(web.id)
  assert.equal(final.version,edited.version+1)
  assert.equal(final.draft.order.collection,'SYN-WEB')
  assert.equal(final.cellMeta['header.collection'].origin,'web')

  const last={...edit,version:final.version,operations:[set('note','text','SYN-LAST')]}
  const lastPlan=await ok(preview,last)
  const put=h.env.BUCKET.put
  try {
    h.env.BUCKET.put=async()=>{throw Error('SYN storage failure')}
    await expect(500,apply,{...last,token:randomUUID(),previewHash:lastPlan.previewHash})
  } finally {h.env.BUCKET.put=put}
  assert.deepEqual(await watch(),webFeed)
  assert.deepEqual(await state(),afterWeb)

  // 删除和审核关闭后，已完成的输入也不能继续读取。
  const {result}=await observe(apply,{...last,token:randomUUID(),previewHash:lastPlan.previewHash})
  const layout={...last,version:result.version,operations:[],optionalColumns:['model','sku']}
  const layoutPlan=await ok(preview,layout)
  const adjustment=await observe(apply,{...layout,token:randomUUID(),previewHash:layoutPlan.previewHash})
  assert.equal(adjustment.run.totalChanges,0,'仅修改表头也要通知页面读取新版')
  assert.deepEqual(adjustment.persisted.draft.optionalColumns,layout.optionalColumns)
  assert.equal(adjustment.persisted.cellMeta['optionalColumns.sku'].version,adjustment.result.version)
  await ok(remove,{teamId,id:web.id,version:adjustment.result.version,token:randomUUID()})
  assert.deepEqual((await watch()).runs,[])
  const ready=await ok(save,{...create,id:randomUUID(),token:randomUUID(),
    draft:{...draft,order:{...order,po:'2026-SYN-CODE-077',customerPo:lookup.customerPo},lines:[line]}})
  const correction={...last,id:ready.id,version:ready.version}
  const correctionPlan=await ok(preview,correction)
  await observe(apply,{...correction,token:randomUUID(),previewHash:correctionPlan.previewHash})
  const reviewed=await ok('-draft?'+new URLSearchParams({teamId,id:ready.id}))
  await ok('-approve',{teamId,customerId,token:randomUUID(),glossaryVersion:0,reviewer:alice.name,
    draftId:ready.id,draftVersion:reviewed.version,draft:reviewed.draft})
  assert.deepEqual((await watch()).runs,[])
}

async function testProductionNumbers() {
  const find='-draft-find',plan='-draft-fill-preview',submit='-draft-fill-apply'
  const write=(po,customerPo='')=>ok(save,{...create,id:randomUUID(),token:randomUUID(),fixedPoYear:'2026',
    draft:{...draft,order:{...order,po,customerPo}}})
  const read=id=>ok('-draft?'+new URLSearchParams({id,teamId}))
  const prefix=order.po.slice(0,-3)
  const production=prefix+'781'
  const customerPo='SYN-PRODUCTION-LOOKUP'
  const lookup={teamId,customerId,customerPo}
  const byPo={...lookup,po:' ２０２６— syn-CODE-７81 '}
  await expect(400,find,{...lookup,po:' '})
  await expect(400,find,{...lookup,po:prefix})
  await write(prefix)
  assert.equal((await ok(find,{...lookup,customerPo:prefix})).target.version,0)
  const manual=await write(production)
  const first={id:manual.id,version:1}
  const unchanged=await state()
  assert.deepEqual((await ok(find,byPo)).target,first)
  assert.deepEqual((await ok(find,{teamId,customerId,po:byPo.po})).target,first)
  assert.deepEqual((await ok(find,{...lookup,customerPo:byPo.po})).target,first)
  assert.equal((await ok(find,byPo,bob)).target.version,0)
  const vacant=await ok(find,lookup)
  assert.equal(vacant.target.version,0)
  const operations=[set('lines','remark','SYN-MANUAL',{rowId:manual.rowIds[0]})]
  const number=set('header','po',production)
  const createOther={...lookup,...vacant.target,operations:[number]}
  await expect(409,plan,createOther)
  await expect(409,plan,{...createOther,po:prefix+'782'})
  await expect(409,plan,{...createOther,po:production,operations:[set('header','collection','SYN')]})
  await expect(400,plan,{...createOther,operations:[set('header','po',prefix)]})
  const fill={...byPo,...first,operations:[number,...operations]}
  const previewed=await ok(plan,fill)
  assert.equal(previewed.skipped,1)
  assert.equal(previewed.changed,1)
  assert.equal(previewed.mode,'fill')
  const fromHeader=await ok(plan,{...lookup,...first,operations:fill.operations})
  assert.notEqual(previewed.previewHash,fromHeader.previewHash)
  const commit={...fill,previewHash:previewed.previewHash,token:randomUUID()}
  await expect(409,submit,{...commit,po:undefined})
  assert.deepEqual(await state(),unchanged)
  await ok(submit,commit)
  const saved=await read(manual.id)
  assert.equal(saved.version,2)
  assert.equal(saved.draft.order.customerPo,'')
  assert.equal(saved.draft.order.po,production)
  assert.equal(saved.fixedPoYear,'2026')
  assert.equal(saved.draft.lines[0].remark,'SYN-MANUAL')

  // 不同的非空客户单号不能借相同生产单号合并，反向冲突和两个不同的命中也必须拦截。
  const different=await write(prefix+'782','SYN-DIFFERENT-NUMBER')
  for (const query of [{...lookup,po:different.po},{...lookup,customerPo:different.customerPo,po:prefix+'783'}]) {
    const blocked=await ok(find,query)
    assert.equal(blocked.matches.length,1)
    assert.equal(blocked.target,null)
    await expect(409,plan,{...query,id:different.id,version:1,operations:[set('header','collection','SYN')]})
  }
  const ambiguous=await ok(find,{...byPo,customerPo:different.customerPo})
  assert.equal(ambiguous.target,null)
  assert.deepEqual(ambiguous.matches.map(m=>m.id).sort(),[manual.id,different.id].sort())
  const candidate={...lookup,id:randomUUID(),version:0,
    operations:[set('header','billDate','2026-01-15'),set('header','po',prefix+'783')]}
  const proposal=await ok(plan,candidate)
  await write(prefix+'783')
  const before=await state()
  await expect(409,submit,{...candidate,token:randomUUID(),previewHash:proposal.previewHash})
  assert.deepEqual(await state(),before)
}

async function testExitSave() {
  const start=()=>({...create,id:randomUUID(),ownerId:alice.id,token:randomUUID()})
  const exit=first=>({...first,afterToken:first.token,token:randomUUID(),
    draft:{...draft,order:{...order,collection:'SYN-EXIT'}}})
  const first=start(),last=exit(first)
  await ok(save,first)
  const other=start()
  await ok(save,other)
  const saved=await state()
  await expect(409,save,{...last,afterToken:other.token})
  await expect(409,save,{...last,afterToken:randomUUID()})
  await expect(409,save,{...last,afterToken:last.token})
  await expect(403,save,last,bob)
  await expect(409,save,{...last,afterToken:undefined})
  assert.deepEqual(await state(),saved)
  const final=await ok(save,last)
  assert.equal(final.version,2)
  assert.equal(final.draft.order.collection,'SYN-EXIT')
  assert.deepEqual(await ok(save,last),final)
  await expect(409,save,{...last,token:randomUUID()})
  const faster=start()
  const won=await ok(save,exit(faster))
  assert.equal(won.version,1)
  assert.equal(won.draft.order.collection,'SYN-EXIT')
  await expect(409,save,faster)
  const failed={...start(),id:final.id,version:2}
  await expect(403,save,{...failed,ownerId:bob.id})
  assert.equal((await ok(save,exit(failed))).version,3)

  // 相同成员的 CLI 收据不能替代关页前的网页写入收据。
  const input={id:other.id,teamId,version:1,operations:[set('header','collection','SYN-CLI')]}
  const edit={...input,token:randomUUID(),previewHash:(await ok(preview,input)).previewHash}
  await ok(apply,edit)
  await expect(409,save,{...exit(other),version:1,afterToken:edit.token})
  await expect(409,save,exit(other))
}

function syntheticImage(length) {
  const png=Buffer.from(image.split(',')[1],'base64')
  const chunk=Buffer.alloc(length+12,65)
  chunk.writeUInt32BE(length,0)
  chunk.write('tEXtSYN\0',4)
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4)
  return 'data:image/png;base64,'+Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]).toString('base64')
}

async function testImageReuse() {
  assert.equal((await ok('')).draftImageReuse,true)
  const large=syntheticImage(84*1024)
  const saved=await ok(save,{...create,id:randomUUID(),token:randomUUID(),draft:{
    ...draft,lines:[{...line,image:large},{...line,image},line],note:{text:'',images:[image,large]},zhOverrides:{}}})
  const [one,two,empty]=saved.rowIds
  const marker={...line,image:'[image]'}
  const compact={id:saved.id,version:saved.version,teamId,customerId,ownerId:alice.id,token:randomUUID(),
    reuseImages:true,rowIds:[two,one,empty],draft:{...saved.draft,lines:[marker,{...marker,remark:'SYN-EXIT'},line],
      note:{text:'SYN-EXIT-NOTE',images:['[image]','[image]']}}}
  assert.ok(Buffer.byteLength(JSON.stringify(compact))<62*1024)
  assert.ok(Buffer.byteLength(JSON.stringify(saved))>62*1024)
  const original=await state()
  await expect(400,save,{...compact,reuseImages:undefined})
  await expect(403,save,{...compact,ownerId:undefined})
  await expect(403,save,{...compact,ownerId:bob.id})
  await expect(403,save,{...compact,ownerId:bob.id},bob)
  await expect(400,save,{...compact,id:randomUUID(),version:0})
  await expect(400,save,{...compact,afterToken:randomUUID()})
  await expect(400,save,{...compact,rowIds:undefined})
  await expect(400,save,{...compact,rowIds:[one,one,empty]})
  await expect(409,save,{...compact,rowIds:[randomUUID(),one,empty]})
  await expect(409,save,{...compact,rowIds:[empty,two,one]})
  await expect(409,save,{...compact,draft:{...compact.draft,note:{text:'',images:[image,image,'[image]']}}})

  // 压缩后请求体本身未超限，复原同版本原图后须按整张单复查。
  const big=syntheticImage(2_092_000)
  const extra=Array.from({length:12},()=>({...line,image:big}))
  const oversized={...compact,rowIds:[...compact.rowIds,...extra.map(()=>randomUUID())],
    draft:{...compact.draft,lines:[...compact.draft.lines,...extra]}}
  const bytes=Buffer.byteLength(JSON.stringify(oversized))
  assert.ok(bytes<32*1024*1024 && bytes+large.length>32*1024*1024)
  await expect(413,save,oversized)
  assert.deepEqual(await state(),original)

  const updated=await ok(save,compact)
  assert.equal(updated.version,2)
  assert.deepEqual(updated.rowIds,compact.rowIds)
  assert.deepEqual(updated.draft.lines.map(l=>l.image),[image,large,''])
  assert.equal(updated.draft.lines[1].remark,'SYN-EXIT')
  assert.deepEqual(updated.draft.note,{text:'SYN-EXIT-NOTE',images:[image,large]})
  assert.deepEqual(await ok(save,compact),updated)
  await expect(409,save,{...compact,token:randomUUID()})
  const read=await ok('-draft?'+new URLSearchParams({teamId,id:saved.id}))
  assert.deepEqual(read,updated)
  const explicit=await ok(save,{...compact,version:2,token:randomUUID(),draft:{...compact.draft,
    lines:[line,{...line,image},line],note:{text:'',images:[]}}})
  assert.deepEqual(explicit.draft.lines.map(l=>l.image),['',image,''])
  assert.deepEqual(explicit.draft.note.images,[])
}

async function testCliImages() {
  const photo=syntheticImage(8192)
  const jpeg='data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAJAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ4AbEP/2Q=='
  const decode=url=>Buffer.from(url.split(',')[1],'base64')
  const hash=url=>createHash('sha256').update(decode(url)).digest('hex')
  function change(index,key,before,after) {
    return {index,key,before:before?'[image]':'',after:after?'[image]':'',
      ...before?{beforeSha256:hash(before)}:{},...after?{sha256:hash(after),bytes:decode(after).length}:{}}
  }
  function masked(response) {
    const raw=JSON.stringify(response)
    assert.ok(!raw.includes('data:image/'))
    for (const url of [photo,image,jpeg]) assert.ok(!raw.includes(url.split(',')[1]))
  }
  const id=randomUUID()
  const read=()=>ok('-draft?'+new URLSearchParams({teamId,id,view:'cells'}))
  async function download(version,where,url) {
    const path='-draft-image?'+new URLSearchParams({teamId,id,version,...where})
    await expect(403,path,undefined,bob)
    const response=await request(path)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('X-Content-SHA256'),hash(url))
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),decode(url))
  }
  const upload=(rowId,value,expected)=>set('lines','image',value,{rowId,expected})
  const note=(index,value,expected)=>set('note','images.'+index,value,{expected})
  const removePhoto=(rowId,expected)=>({op:'clear',sheet:'lines',field:'image',rowId,expected})
  const removeNote=(index,expected)=>({op:'clear',sheet:'note',field:'images.'+index,expected})
  const createPreview='-draft-fill-preview',createApply='-draft-fill-apply'
  const initial={teamId,customerId,id,version:0,customerPo:'SYN-IMAGE-01',operations:[
    upload('new:1',photo),note(1,jpeg),set('lines','drawing','SYN-EMPTY-PHOTO',{rowId:'new:2'})]}
  const before=await state()
  await expect(400,createPreview,{...initial,operations:[note(2,jpeg)]})
  const plan=await ok(createPreview,initial)
  const key=plan.changes[0].key
  assert.match(key,/^lines\.[0-9a-f-]+\.image$/)
  assert.deepEqual(plan.changes.slice(0,2),[change(0,key,'',photo),change(1,'note.images.1','',jpeg)])
  masked(plan)
  const commit={...initial,previewHash:plan.previewHash,token:randomUUID()}
  await expect(409,createApply,{...commit,operations:[upload('new:1',image),...initial.operations.slice(1)]})
  assert.deepEqual(await state(),before)
  const created=await ok(createApply,commit)
  masked(created)
  assert.deepEqual(created.changes,plan.changes)
  assert.deepEqual(await ok(createApply,commit),created)
  const first=await read()
  masked(first)
  const [row,other]=first.rowIds
  assert.equal(key,'lines.'+row+'.image')
  const otherKey='lines.'+other+'.image'
  assert.deepEqual(first.imageHashes,{[key]:hash(photo),'note.images.1':hash(jpeg)})
  assert.equal(first.draft.lines[0].image,'[image]')
  assert.equal(first.draft.note.images[0],'[image]')
  assert.equal(first.cellMeta[key].origin,'cli')
  await download(1,{rowId:row},photo)
  await download(1,{noteIndex:1},jpeg)

  const base={teamId,id,version:1}
  const unchanged=await state()
  for (const invalid of [
    upload(row,'data:image/png;base64,YQ=='),upload(row,'data:image/gif;base64,YQ=='),
    upload(other,photo.replace('png','jpeg')),upload(other,true),upload(other,'[image]'),
    upload(undefined,image),upload(row,image,'[image]'),upload(row,image,hash(photo).toUpperCase()),
    upload(row,image,false),{...upload(row,image),channel:'source'},removePhoto(row),
    {...removePhoto(row,hash(photo)),value:image},removeNote(1),note(0,image),note(5,image),
    note(3,image),{...note(2,image),rowId:row},set('header','image',image),
    set('lines','remark','A'.repeat(4001),{rowId:row}),
    set('lines','remark','SYN-REM',{rowId:row,expected:'A'.repeat(4001)})
  ]) await expect(400,preview,{...base,operations:[invalid]})
  for (const invalid of [
    upload(row,jpeg,hash(image)),upload(other,image,hash(photo)),removePhoto(row,hash(jpeg)),removeNote(1,hash(image))
  ]) await expect(409,preview,{...base,operations:[invalid]})
  for (const invalid of [upload(row,image,hash(photo)),removePhoto(row,hash(photo)),removeNote(1,hash(jpeg))])
    await expect(400,createPreview,{...initial,version:1,operations:[invalid]})
  const protectedOps={...initial,version:1,operations:[upload(row,image),note(1,image)]}
  const protectedPlan=await ok(createPreview,protectedOps)
  assert.equal(protectedPlan.skipped,2)
  assert.equal(protectedPlan.changed,0)
  masked(protectedPlan)
  const skipped=await ok(createApply,{...protectedOps,previewHash:protectedPlan.previewHash,token:randomUUID()})
  assert.equal(skipped.version,1)
  masked(skipped)
  assert.deepEqual(await state(),unchanged)

  const replace={...base,operations:[
    upload(row,jpeg,hash(photo)),note(1,image,hash(jpeg)),upload(other,photo),
    note(2,jpeg),note(3,photo),note(4,image)]}
  const replacement=await ok(preview,replace)
  masked(replacement)
  assert.deepEqual(replacement.changes,[change(0,key,photo,jpeg),change(1,'note.images.1',jpeg,image),
    change(2,otherKey,'',photo),change(3,'note.images.2','',jpeg),change(4,'note.images.3','',photo),
    change(5,'note.images.4','',image)])
  const applied=await ok(apply,{...replace,previewHash:replacement.previewHash,token:randomUUID()})
  masked(applied)
  assert.deepEqual(applied.changes,replacement.changes)
  const second=await read()
  assert.equal(second.version,2)
  assert.equal(second.imageHashes[key],hash(jpeg))
  assert.equal(second.imageHashes[otherKey],hash(photo))
  await download(2,{rowId:row},jpeg)
  await download(2,{noteIndex:1},image)

  const clear={...base,version:2,operations:[removePhoto(row,hash(jpeg)),removeNote(4,hash(image)),
    removeNote(3,hash(photo)),removeNote(2,hash(jpeg)),removeNote(1,hash(image))]}
  await expect(400,preview,{...clear,operations:[removeNote(1,hash(image))]})
  await expect(409,preview,{...clear,operations:[removePhoto(row,hash(photo))]})
  const cleared=await ok(preview,clear)
  assert.deepEqual(cleared.changes,[change(0,key,jpeg,''),change(1,'note.images.4',image,''),
    change(2,'note.images.3',photo,''),change(3,'note.images.2',jpeg,''),change(4,'note.images.1',image,'')])
  const removal=await ok(apply,{...clear,token:randomUUID(),previewHash:cleared.previewHash})
  assert.deepEqual(removal.changes,cleared.changes)
  masked(removal)
  const last=await read()
  assert.equal(last.version,3)
  assert.deepEqual(last.imageHashes,{[otherKey]:hash(photo)})
  assert.equal(last.draft.lines[0].image,'')
  assert.deepEqual(last.draft.note?.images??[],[])
  assert.equal(last.cellMeta[key].version,3)
  await expect(404,'-draft-image?'+new URLSearchParams({teamId,id,version:3,rowId:row}))
  masked(h.rows().filter(row=>row.kind==='audit' || row.kind==='sales_entry_draft_request'))
}

async function testPageState(sourceId) {
  const action='-page-state',pageId=randomUUID(),ownerId=alice.id
  const page=action+'?pageId='+pageId
  const base={teamId,pageId,ownerId}
  const web=await ok(save,{...create,ownerId,id:randomUUID(),token:randomUUID()})
  const pageDraft={...draft,order:{...order,customerPo:'ＳＹＮ — ＰＡＧＥ'},optionalColumns:['model','sku'],
    lines:[{...line,sku:'000120',image:'[image]'}],note:{text:'SYN-PRIVATE-PAGE',images:['[image]']}}
  const current={id:'',teamId,customerId,remoteId:web.id,version:1,status:'editing',
    draft:pageDraft,choosing:['model','sku','customerColor','P10'],rowIds:web.rowIds}
  const local={id:'SYN-local:1',teamId,customerId,status:'local',sourceId,
    draft:{...pageDraft,order:{...order,po:'2026-SYN-CODE-873',customerPo:'SYN-LOCAL-ONLY'}}}
  const contents={view:'new',mode:'editing',modal:'',preview:'',visible:true,focus:{field:'P10',row:1},
    current,drafts:[local]}
  const send=(seq,changes={})=>ok(action,{...base,seq,state:{...contents,...changes}})
  const localPath=page+'&draftId='+encodeURIComponent(local.id)
  const initial=await state()
  const settings=await ok('')
  assert.equal(settings.draftPage,true)
  assert.equal(settings.draftPageOwnerId,ownerId)
  await expect(401,action,undefined,null)
  await expect(403,action,undefined,outsider)
  await expect(400,action,undefined,alice,'')
  await expect(400,action+'?teamId='+teamId,undefined,alice,'')
  await expect(400,action+'?draftId=SYN')
  await expect(400,action+'?pageId=SYN')
  await expect(403,action,{...base,seq:1,state:contents},bob)
  await expect(403,save,{...create,ownerId,id:randomUUID(),token:randomUUID()},bob)
  await expect(400,action,{...base,seq:1,state:{...contents,current:{...current,draft}}})
  await expect(400,action,{...base,seq:1,state:{...contents,current:{...current,draft:{...pageDraft,optionalColumns:['model']}}}})
  await expect(403,action,{...base,pageId:randomUUID(),seq:1,state:{...contents,current:{...current,previousId:'DENIED'},drafts:[]}})
  await expect(403,action,{...base,pageId:randomUUID(),seq:1,state:{...contents,current:{...current,customerId:'SYN-C2'},drafts:[]}})
  assert.deepEqual(await ok(action,{...base,seq:1}),{accepted:false})
  assert.deepEqual(await send(2),{accepted:true})
  assert.deepEqual(await send(1,{visible:false}),{accepted:false})
  assert.deepEqual(await ok(action,{...base,seq:3}),{accepted:true})
  assert.deepEqual(await send(3,{visible:false}),{accepted:false})
  const response=await request(action)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  const list=await response.json()
  assert.equal(list.teamId,teamId)
  assert.equal(list.pages.length,1)
  const [summary]=list.pages
  assert.equal(summary.seq,3)
  assert.equal(summary.pageId,pageId)
  assert.deepEqual(summary.focus,contents.focus)
  assert.deepEqual(summary.current.choosing,current.choosing)
  assert.equal(summary.visible,true)
  assert.equal(summary.current.lineCount,1)
  assert.equal(summary.current.totalQuantity,3)
  assert.equal(summary.current.customerPo,pageDraft.order.customerPo)
  assert.equal(summary.drafts[0].id,local.id)
  assert.ok(!JSON.stringify(list).includes('SYN-PRIVATE-PAGE'))
  assert.ok(!JSON.stringify(list).includes(web.rowIds[0]))
  assert.deepEqual((await ok(page)).form,current)
  assert.deepEqual((await ok(localPath)).form,local)
  await expect(403,page+'&draftId=MISSING')
  await expect(403,page,undefined,bob)
  await expect(403,localPath,undefined,h.admin)
  await expect(403,action,{...base,seq:4,ownerId:bob.id,state:contents},bob)
  assert.deepEqual((await ok(action,undefined,bob)).pages,[])
  assert.deepEqual(await state(),initial)

  // 多组页面按请求工作组分别投影。跨组时不能暴露当前表单、焦点和本地草稿。
  const other=h.rows().find(row=>row.id===otherTeam)
  h.put({...other,salesMemberIds:[...other.salesMemberIds,alice.id]})
  const second={...base,teamId:'',pageId:randomUUID()}
  const otherPath=action+'?pageId='+second.pageId
  const foreign={...local,sourceId:undefined,id:'SYN-other',teamId:otherTeam,customerId:'SYN-C2',
    draft:{...pageDraft,order:{...order,customer:'SYN-OTHER'}}}
  await ok(action,{...second,seq:1,state:{...contents,drafts:[local,foreign]}},alice,'')
  const scoped=(await ok(action)).pages
  assert.equal(scoped.length,2)
  assert.equal(scoped.every(p=>p.drafts.length===1 && p.drafts[0].id===local.id),true)
  const otherPages=(await ok(action,undefined,alice,otherTeam)).pages
  assert.equal(otherPages.length,1)
  assert.equal(otherPages[0].current,null)
  assert.equal(otherPages[0].focus,undefined)
  assert.equal(otherPages[0].drafts[0].id,foreign.id)
  await expect(403,otherPath,undefined,alice,otherTeam)
  await expect(403,otherPath+'&draftId='+foreign.id)
  assert.equal((await ok(otherPath+'&draftId='+foreign.id,undefined,alice,otherTeam)).form.teamId,otherTeam)
  const empty={teamId:'',customerId:'',id:'',status:'empty',draft:{
    order:{...order,po:'',customer:'',customerPo:'',salesperson:''},lines:[{...line,drawing:'',model:'',color:'',
      material:'',lensType:'',quantity:'',sourcePrice:'',pFields:{}}],pColumns:[],zhOverrides:{},layoutReady:false}}
  await ok(action,{...second,seq:2,state:{...contents,current:empty,drafts:[]}},alice,'')
  const blank=(await ok(otherPath,undefined,alice,otherTeam)).form
  assert.equal(blank.teamId,otherTeam)
  assert.equal(blank.draft.order.customer,'')
  assert.deepEqual(blank.draft.optionalColumns,[])
  assert.deepEqual(blank.draft.lines[0].pFields,{})
  await expect(403,action,{...second,seq:3,state:{...contents,current:{...empty,draft:pageDraft},drafts:[]}},alice,'')
  await expect(403,otherPath)
  await ok(action,{...second,seq:4,closed:true},alice,'')
  h.put(other)
  h.put({...group,customerIds:[]})
  await expect(403,page)
  await expect(403,localPath)
  assert.deepEqual((await ok(action)).pages,[])
  h.put(group)

  // 网页有待保存修改时，只阻止对应的实际 CLI 写入。匹配远端草稿 ID 或同客户的规范化单号。
  const edit={id:web.id,version:web.version,teamId,operations:[set('lines','remark','SYN-EDIT',{rowId:web.rowIds[0]})]}
  const editInput={...edit,token:randomUUID(),previewHash:(await ok(preview,edit)).previewHash}
  const fill={teamId,customerId,id:randomUUID(),version:0,customerPo:'syn-page',
    operations:[set('lines','drawing','SYN-PAGE',{rowId:'new:1'})]}
  const fillInput=async input=>({...input,token:randomUUID(),previewHash:(await ok('-draft-fill-preview',input)).previewHash})
  const pending=await fillInput(fill)
  const before=await state()
  await expect(409,apply,editInput)
  await expect(409,'-draft-fill-apply',pending)
  assert.deepEqual(await state(),before)
  const localOnly=await fillInput({...fill,id:randomUUID(),customerPo:local.draft.order.customerPo})
  await expect(409,'-draft-fill-apply',localOnly)
  const unrelated=await fillInput({...fill,id:randomUUID(),customerPo:'SYN-UNRELATED'})
  assert.equal((await ok('-draft-fill-apply',unrelated)).changed,1)
  const focused={...current,status:'synced'}
  const localPo={...local,draft:{...local.draft,order:{...local.draft.order,customerPo:''}}}
  await send(4,{current:focused,drafts:[localPo]})
  const noNumbers=await fillInput({...fill,id:randomUUID(),customerPo:undefined})
  await expect(409,'-draft-fill-apply',noNumbers)
  const poOnly=await fillInput({...fill,id:randomUUID(),customerPo:'２０２６—SYN-CODE-873'})
  await expect(409,'-draft-fill-apply',poOnly)
  const byHint=await fillInput({...fill,id:randomUUID(),po:localPo.draft.order.po})
  await expect(409,'-draft-fill-apply',byHint)
  const remoteCopy={...localPo,remoteId:web.id,version:web.version,status:'conflict'}
  await send(5,{current:focused,drafts:[remoteCopy]})
  await expect(409,apply,editInput)
  await send(6,{current:focused,drafts:[{...remoteCopy,status:'synced'}]})
  const committed=await ok(apply,editInput)
  await send(7,{current:{...current,status:'conflict'}})
  assert.deepEqual(await ok(apply,editInput),committed)
  await expect(409,'-draft-fill-apply',pending)

  // 在附件已写、事务尚未提交的间隙收到网页编辑，必须回滚并回收未发布的对象。
  await send(8,{current:focused,drafts:[{...remoteCopy,status:'synced'}]})
  const nextEdit={...edit,version:committed.version,operations:[set('header','collection','SYN-NEXT-EDIT')]}
  const nextResult=await ok(apply,{...nextEdit,token:randomUUID(),previewHash:(await ok(preview,nextEdit)).previewHash})
  assert.equal(nextResult.version,3,'已同步的旧版网页和本机备份不阻挡下一次写入')
  const baseline=await state()
  const storage=h.env.BUCKET,put=storage.put
  try {
    storage.put=async(...args)=>{await put(...args);await send(9)}
    await expect(409,'-draft-fill-apply',pending)
  } finally {
    storage.put=put
  }
  assert.deepEqual(await state(),baseline)
  assert.deepEqual(await ok(action,{...base,seq:10,closed:true}),{accepted:true})
  assert.deepEqual(await send(9),{accepted:false})
  await expect(403,page)
  assert.deepEqual(await ok(action,{...base,seq:11}),{accepted:false})
  await send(12)
  const now=Date.now
  try {
    const later=now()+31_000
    Date.now=()=>later
    assert.deepEqual((await ok(action)).pages,[])
    await expect(403,localPath)
    assert.deepEqual(await ok(action,{...base,seq:13}),{accepted:false})
    assert.deepEqual(await send(12),{accepted:false})
    await expect(403,page)
  } finally {
    Date.now=now
  }
  // 模拟旧标签页继续上报被另一端关闭的草稿。可查看原稿，但不能按同号另建。
  await ok(remove,{teamId,id:web.id,version:nextResult.version,token:randomUUID()})
  await send(14,{current:focused,drafts:[]})
  assert.equal((await ok(action)).pages[0].current.status,'conflict')
  assert.equal((await ok(page)).form.status,'conflict')
  assert.deepEqual((await ok(page)).form.draft,focused.draft)
  await expect(409,'-draft-fill-apply',pending)
  await ok(action,{...base,seq:15,closed:true})
  assert.equal((await ok('-draft-fill-apply',pending)).changed,1)

  // 两种单号都还没有的网页正在编辑，CLI 不能在后台静默另建同客户草稿。
  const candidate=(await ok('-draft-find',{teamId,customerId})).newDraft
  const noNumber=await fillInput({teamId,customerId,...candidate,operations:fill.operations})
  const unsaved={id:'',teamId,customerId,status:'editing',
    draft:{...pageDraft,order:{...order,po:'',customerPo:''}}}
  await send(16,{current:unsaved,drafts:[]})
  const protectedState=await state()
  await expect(409,'-draft-fill-apply',noNumber)
  assert.deepEqual(await state(),protectedState)
  await ok(action,{...base,seq:17,closed:true})
}

try {
  for (const row of [alice,bob,outsider,group,
    {...group,id:otherTeam,name:otherTeam,customerIds:['SYN-C2'],salesMemberIds:[outsider.id]},
    {id:'SYN-C2',kind:'customer_account',customer:'Other Customer',customerCode:'SYN-OTHER',active:true}
  ]) h.put(row)
  const original=await state()
  const number='-number?'+new URLSearchParams({teamId,customerId,year:'2026',orderType:order.orderType})
  const suggested=await ok(number)
  await expect(401,listPath,undefined,null)
  await expect(403,listPath,undefined,h.viewer)
  await expect(403,save,create,outsider)
  await expect(409,save,create,alice,otherTeam)
  await expect(403,save,{...create,customerId:'SYN-C2'})
  await expect(400,save,{...create,draft:{...draft,lines:[{...line,image:'data:image/png;base64,YQ=='}]}})
  const duplicate=randomUUID()
  await expect(400,save,{...create,rowIds:[duplicate,duplicate],draft:{...draft,lines:[line,line]}})
  assert.deepEqual(await state(),original)

  const first=await ok(save,create)
  assert.equal(first.id,create.id)
  assert.equal(first.version,1)
  assert.deepEqual(first.draft,draft)
  assert.equal(first.rowIds.length,1)
  const [rowId]=first.rowIds
  assert.ok(rowId)
  const afterCreate=await state()
  assert.equal(afterCreate.files.size,original.files.size+1)
  const [draftFile]=[...afterCreate.files.keys()].filter(key=>!original.files.has(key))
  h.files.set(draftFile,'{}')
  await expect(409,path)
  h.files.set(draftFile,afterCreate.files.get(draftFile))
  assert.deepEqual(await ok(save,create),first)
  await expect(409,save,{...create,token:randomUUID()})
  await expect(409,save,{...create,draft:{...draft,layoutReady:false}})
  assert.deepEqual(await ok(path),first)
  const list=await ok(listPath)
  assert.equal(list.teamId,teamId)
  assert.deepEqual(list.drafts.map(d=>d.id),[create.id])
  assert.ok(!JSON.stringify(list).includes(image))
  assert.deepEqual((await ok(listPath,undefined,bob)).drafts,[])
  await expect(403,path,undefined,bob)
  await expect(403,path,undefined,h.admin)
  await expect(403,remove,{...identity,version:1,token:randomUUID()},bob)
  const cells=await ok(path+'&view=cells')
  assert.ok(!JSON.stringify(cells).includes(image))
  assert.equal(cells.draft.lines[0].image,'[image]')
  assert.deepEqual(cells.draft.optionalColumns,['model'])
  assert.equal(cells.draft.note.images[0],'[image]')
  assert.ok(cells.digest)
  assert.ok(cells.issues.some(issue=>issue.field==='sourcePrice'))
  const key='lines.'+rowId+'.'
  assert.equal(cells.cellMeta[key+'P10'].origin,'web')
  assert.equal(cells.cellMeta[key+'P10.zh'].actorId,alice.id)
  await checkImage({rowId})
  await checkImage({noteIndex:1})
  const imagePath='-draft-image?'+new URLSearchParams({...identity,version:'1',rowId})
  await expect(403,imagePath,undefined,bob)
  await expect(400,imagePath+'&noteIndex=1')
  assert.deepEqual(await ok(number),suggested)
  const workspace=await ok('')
  assert.equal(workspace.draftSync,true)
  assert.equal(workspace.draftLive,true)
  assert.deepEqual(workspace.orders,[])
  assert.deepEqual(await state(),afterCreate)

  // 没有提供预期原值时，保留已填写的数量和译文。
  const price=set('lines','sourcePrice',line.sourcePrice,{rowId})
  const replacePo=set('header','customerPo','SYN-PO-2',{expected:order.customerPo})
  const operations=[price,replacePo,set('note','text','SYN-NOTE'),
    set('lines','quantity','50',{rowId}),set('lines','P10','深黑',{rowId,channel:'zh'})]
  const edit={...identity,version:1,operations}
  await expect(403,preview,edit,bob)
  await expect(409,path,undefined,alice,otherTeam)
  await expect(409,preview,edit,alice,otherTeam)
  await expect(409,preview,{...edit,operations:[price,{...replacePo,expected:'SYN-WRONG'}]})
  await expect(400,preview,{...edit,operations:[price,{...price,value:'0'}]})
  const replaceColor=set('lines','P10','White',{rowId,expected:'Black'})
  await expect(409,preview,{...edit,operations:[price,replaceColor]})
  const retranslating=await ok(preview,{...edit,operations:[replaceColor,
    set('lines','P10','白色',{rowId,channel:'zh',expected:'黑色'})]})
  assert.equal(retranslating.changed,2)
  await expect(400,preview,{...edit,operations:[price,set('lines','P20','中文',{rowId,channel:'zh'})]})
  await expect(400,preview,{...edit,operations:[price,set('lines','P38','Clear',{rowId})]})
  await expect(400,preview,{...edit,operations:[price,set('lines','quantity','-1',{rowId,expected:'3'})]})
  await expect(400,preview,{...edit,operations:[price,set('lines','productionQty','100',{rowId})]})
  await expect(400,preview,{...edit,operations:[price,set('header','customer','SYN-OTHER')]})
  await expect(409,preview,{...edit,operations:[price,set('lines','drawing','SYN-D',{rowId:randomUUID()})]})
  await expect(400,preview,{...edit,operations:[price,{op:'clear',sheet:'header',field:'customerPo'}]})
  const {plan,input}=await prepare(1,operations)
  assert.equal(plan.changed,3)
  assert.equal(plan.skipped,2)
  assert.deepEqual(plan.protected.map(cell=>cell.key).sort(),[key+'P10.zh',key+'quantity'])
  assert.equal(plan.totalQuantity,3)
  assert.equal(plan.total,4.01)
  assert.deepEqual(plan.issues,[])
  assert.equal(plan.changes.find(change=>change.key==='header.customerPo').before,order.customerPo)
  await expect(409,apply,{...input,operations:[price]})
  await expect(409,apply,input,alice,otherTeam)
  await expect(403,apply,input,bob)
  const protectedOnly=await prepare(1,[set('lines','quantity','20',{rowId})])
  assert.equal(protectedOnly.plan.skipped,1)
  assert.equal(protectedOnly.plan.changed,0)
  assert.deepEqual(await ok(apply,protectedOnly.input),protectedOnly.plan)
  assert.deepEqual(await state(),afterCreate)

  const applied=await ok(apply,input)
  assert.equal(applied.version,2)
  assert.equal(applied.changed,3)
  assert.equal(applied.skipped,2)
  const afterApply=await state()
  assert.equal(afterApply.files.size,afterCreate.files.size)
  assert.equal(afterApply.files.has(draftFile),false)
  assert.deepEqual(await ok(apply,input),applied)
  await expect(409,apply,{...input,token:randomUUID()})
  await expect(409,save,{...create,version:1,token:randomUUID()})
  await expect(409,remove,{...identity,version:1,token:randomUUID()})
  await expect(409,imagePath)
  const second=await ok(path)
  assert.equal(second.version,2)
  assert.deepEqual(second.rowIds,[rowId])
  assert.deepEqual(second.draft.lines,[{...line,image}])
  assert.deepEqual(second.draft.zhOverrides,draft.zhOverrides)
  assert.equal(second.draft.order.customerPo,replacePo.value)
  assert.deepEqual(second.draft.note,{text:'SYN-NOTE',images:[image]})
  await expect(409,preview,{...identity,version:2,operations:[set('header','urgent',true,{expected:false})]})
  const changed=await ok(path+'&view=cells')
  assert.notEqual(changed.digest,cells.digest)
  assert.equal(changed.digest,applied.digest)
  assert.deepEqual(changed.computed,[{rowId,productionQty:8,lossQty:5,sourceAmount:4.01,lensType:'sun'}])
  assert.equal(changed.cellMeta[key+'sourcePrice'].origin,'cli')
  assert.equal(changed.cellMeta['header.customerPo'].version,2)
  assert.deepEqual(changed.cellMeta[key+'P10.zh'],cells.cellMeta[key+'P10.zh'])
  assert.deepEqual(await state(),afterApply)

  // 同一账号在两个客户端基于同一版本提交，只能有一次成功。
  const choices=await Promise.all(['SYN-X','SYN-Y'].map(value=>prepare(2,[set('lines','remark',value,{rowId})])))
  const results=await Promise.all(choices.map(choice=>request(apply,choice.input)))
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const winner=results.findIndex(r=>r.ok)
  const current=await ok(path)
  assert.equal(current.version,3)
  assert.equal(current.draft.lines[0].remark,choices[winner].input.operations[0].value)
  assert.equal(h.files.size,afterApply.files.size)

  const approve={teamId,customerId,token:randomUUID(),glossaryVersion:0,reviewer:alice.name,
    draftId:create.id,draftVersion:current.version,draft:current.draft}
  const beforeApprove=await state()
  await expect(409,'-approve',{...approve,draftVersion:2})
  await expect(409,'-approve',{...approve,draftVersion:undefined})
  await expect(409,'-approve',{...approve,draft:{...current.draft,order:{...current.draft.order,customerPo:'SYN-DIFFERENT'}}})
  await expect(403,'-approve',approve,bob)
  assert.deepEqual(await state(),beforeApprove)
  assert.deepEqual(await ok(number),suggested)
  assert.deepEqual((await ok('')).orders,[])
  const archived=await ok('-approve',approve)
  assert.equal(archived.row.version,1)
  assert.equal(archived.row.total,4.01)
  assert.deepEqual(archived.draft.lines,current.draft.lines)
  const afterApprove=await state()
  assert.equal(afterApprove.files.size,original.files.size+1)
  assert.deepEqual(await ok('-approve',approve),archived)
  assert.deepEqual((await ok(listPath)).drafts,[])
  await expect(409,path)
  await expect(409,save,{...create,token:randomUUID()})
  assert.deepEqual(await state(),afterApprove)

  // 修订草稿可以扩行和清空，原单始终沿用审核快照。
  const revision={...create,id:randomUUID(),token:randomUUID(),previous:archived.row,draft:current.draft}
  const saved=await ok(save,revision)
  const revisionPath='-draft?'+new URLSearchParams({teamId,id:saved.id})
  assert.equal(saved.previous.id,archived.row.id)
  const append={teamId,id:saved.id,version:saved.version,operations:[
    {op:'clear',sheet:'header',field:'customerPo',expected:replacePo.value},
    {...replaceColor,rowId:saved.rowIds[0]},
    {op:'clear',sheet:'lines',rowId:saved.rowIds[0],field:'P10',channel:'zh',expected:'黑色'},
    set('lines','drawing','SYN-NEW',{rowId:'new:1'}),
    set('lines','quantity','4',{rowId:'new:1'}),
    set('lines','P10','Blue',{rowId:'new:1'})
  ]}
  const beforeAppend=await state()
  const expansion=await ok(preview,append)
  assert.equal(expansion.changed,6)
  assert.deepEqual(await state(),beforeAppend)
  const appendInput={...append,previewHash:expansion.previewHash,token:randomUUID()}
  const appended=await ok(apply,appendInput)
  assert.deepEqual(await ok(apply,appendInput),appended)
  const expanded=await ok(revisionPath+'&view=cells')
  assert.equal(expanded.version,2)
  assert.equal(expanded.draft.order.customerPo,'')
  assert.equal(expanded.draft.lines[0].pFields.P10,'White')
  assert.equal(expanded.draft.zhOverrides['0:P10'],undefined)
  assert.equal(expanded.cellMeta['header.customerPo'].version,2)
  assert.equal(expanded.rowIds[0],saved.rowIds[0])
  assert.equal(expanded.rowIds.length,2)
  assert.notEqual(expanded.rowIds[1],expanded.rowIds[0])
  assert.equal(expanded.draft.lines[1].drawing,'SYN-NEW')
  assert.equal(expanded.draft.lines[1].quantity,'4')
  assert.equal(expanded.draft.lines[1].pFields.P10,'Blue')

  const update={...revision,version:2,token:randomUUID(),rowIds:expanded.rowIds,
    draft:(await ok(revisionPath)).draft}
  const deniedEdit={...append,version:2}
  h.put({...group,customerIds:[]})
  const revoked=await state()
  assert.deepEqual((await ok(listPath)).drafts,[])
  await expect(403,revisionPath)
  await expect(403,preview,deniedEdit)
  await expect(403,apply,appendInput)
  await expect(403,save,update)
  assert.deepEqual(await state(),revoked)
  h.put(group)
  // 网页调整行顺序后，变更记录仍跟随原来的行 ID。
  const updated=await ok(save,{...update,rowIds:expanded.rowIds.toReversed(),
    draft:{...update.draft,lines:update.draft.lines.toReversed(),order:{...update.draft.order,collection:'SYN-COL'}}})
  assert.equal(updated.version,3)
  assert.deepEqual(updated.rowIds,expanded.rowIds.toReversed())
  const finalCells=await ok(revisionPath+'&view=cells')
  assert.equal(finalCells.cellMeta['header.collection'].origin,'web')
  assert.equal(finalCells.draft.lines[0].drawing,'SYN-NEW')
  assert.equal(finalCells.cellMeta['lines.'+finalCells.rowIds[0]+'.drawing'].origin,'cli')
  assert.equal(finalCells.cellMeta['lines.'+expanded.rowIds[0]+'.P10.zh'].version,2)
  const deletion={teamId,id:saved.id,version:updated.version,token:randomUUID()}
  const deleted=await ok(remove,deletion)
  const afterDelete=await state()
  assert.deepEqual(afterDelete.files,afterApprove.files)
  assert.deepEqual(await ok(remove,deletion),deleted)
  await expect(409,save,{...revision,token:randomUUID()})
  assert.deepEqual((await ok(listPath)).drafts,[])
  assert.deepEqual(await ok('-detail?id='+archived.row.id),archived)
  assert.deepEqual(await state(),afterDelete)

  // 末行也按稳定行号读写。整单 1000 行时再加一行必须整批拒绝。
  const lines=Array.from({length:1000},(_,i)=>({...line,drawing:'SYN-D-'+i}))
  const large=await ok(save,{...create,id:randomUUID(),token:randomUUID(),draft:{...draft,lines}})
  assert.equal(new Set(large.rowIds).size,1000)
  const largePath='-draft?'+new URLSearchParams({teamId,id:large.id,view:'cells'})
  const bulk={id:large.id,teamId,version:large.version,
    operations:large.rowIds.map((rowId,i)=>set('lines','remark','SYN-R-'+i,{rowId}))}
  const beforeBulk=await state()
  await expect(400,preview,{...bulk,operations:[...bulk.operations,set('lines','drawing','SYN-EXTRA',{rowId:'new:1'})]})
  const largePlan=await ok(preview,bulk)
  assert.equal(largePlan.changed,1000)
  assert.deepEqual(await state(),beforeBulk)
  const completed=await ok(apply,{...bulk,token:randomUUID(),previewHash:largePlan.previewHash})
  const readback=await ok(largePath)
  assert.equal(readback.version,2)
  assert.equal(readback.digest,completed.digest)
  assert.deepEqual(readback.rowIds,large.rowIds)
  assert.deepEqual(readback.draft.lines.map(row=>row.remark),bulk.operations.map(op=>op.value))
  assert.equal(readback.cellMeta['lines.'+large.rowIds[999]+'.remark'].version,2)
  assert.equal(readback.totalQuantity,3000)
  assert.deepEqual(await ok('-detail?id='+archived.row.id),archived)

  // 另一个页面先修订了原单。旧草稿不能只换版本参数就覆盖新内容。
  const staleInput={...revision,id:randomUUID(),token:randomUUID()}
  const stale=await ok(save,staleInput)
  const next=await ok('-approve',{
    teamId,customerId,token:randomUUID(),glossaryVersion:0,reviewer:alice.name,
    id:archived.row.id,version:archived.row.version,revision:archived.row.revision,
    draft:{...current.draft,order:{...current.draft.order,customerPo:'SYN-NEXT'}}
  })
  const afterRevision=await state()
  await expect(409,'-approve',{...approve,token:randomUUID(),id:next.row.id,version:next.row.version,
    revision:next.row.revision,draftId:stale.id,draftVersion:stale.version,draft:stale.draft})
  await expect(409,save,{...staleInput,token:randomUUID(),version:stale.version,previous:next.row})
  assert.deepEqual(await state(),afterRevision)
  assert.deepEqual(await ok('-detail?id='+next.row.id),next)
  await testDraftInbox()
  await testDraftReconcile()
  await testFillByCustomerPo()
  await testOptionalCustomerPo()
  await testLiveDrafts()
  await testProductionNumbers()
  await testExitSave()
  await testImageReuse()
  await testCliImages()
  await testPageState(next.row.id)
  await testOptionalColumns()
  assert.deepEqual(await ok('-detail?id='+next.row.id),next)
  assert.deepEqual(h.rows().filter(r=>original.rows.some(o=>o.id===r.id)),original.rows)
  const events=h.rows().filter(r=>r.kind==='audit')
  assert.ok(events.length>1)
  assert.ok(events.every(r=>r.actorId===alice.id))
  assert.ok(!JSON.stringify(events).includes('SYN-NOTE'))
  assert.ok(!JSON.stringify(events).includes('SYN-原款'))
  assert.ok(!JSON.stringify(events).includes(image))
  console.log('销售开单页面和本机草稿可见范围、未同步编辑保护、无客户原 PO 选稿与预填生产单号、草稿补填、实时进度、权限隔离、并发重放、图片及归档回读通过。')
} finally {
  await h.close()
}
