import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import * as XLSX from 'xlsx'
import {testHttpPort} from './test-http-port.mjs'

assert(process.env.DOON_BUILD_DIR,'请先设置 DOON_BUILD_DIR 为 test-output 下的原生联合构建目录。')
const output=await fs.realpath('test-output'),dist=await fs.realpath(process.env.DOON_BUILD_DIR)
assert(dist.startsWith(output+path.sep))
const {chromium}=await import(process.env.DOON_PLAYWRIGHT_MODULE?pathToFileURL(process.env.DOON_PLAYWRIGHT_MODULE).href:'playwright')
const port=await testHttpPort(),origin='http://127.0.0.1:'+port
const artifacts=await fs.mkdtemp(path.join(output,'sales-entry-browser-')),dir=path.join(artifacts,'data')
const env={
  ...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(DOON_|SMTP_|IE_MAIL_)/i.test(key))),
  DOON_HOST:'127.0.0.1',DOON_PORT:String(port),DOON_DATA_DIR:dir,DOON_NO_AUTO_BACKUP:'1',
  DOON_KINGDEE_READONLY_ENABLED:'0',DOON_KINGDEE_SUPPLIER_SYNC_ENABLED:'0',DOON_KINGDEE_PENDING_SYNC_ENABLED:'0'
}
const secret=()=>randomUUID()+'Ab7!'
const customerCode='SYNWEB',secondCode='SYNALT',salesName='合成开单业务'
let browser,page,server,stopped

async function api(context,route,body) {
  const response=await context.request.fetch(origin+'/api/'+route,{
    method:body===undefined?'GET':'POST',headers:{Origin:origin},data:body
  })
  assert.equal(response.status(),200,route+' 请求失败，状态码 '+response.status())
  return response.json()
}

async function login(context,username,password) {
  await api(context,'auth/login',{username,password})
  await api(context,'auth/password',{currentPassword:password,password:secret()})
}

async function setup(sales) {
  const admin=await browser.newContext()
  const initial=(await fs.readFile(path.join(dir,'管理员首次登录.txt'),'utf8')).match(/初始密码：([^\r\n]+)/)[1]
  await login(admin,'admin',initial)
  const {me}=await api(admin,'workspace/data')
  const username='synthetic_sales_entry',password=secret()
  const seller=await api(admin,'auth/accounts',{username,name:salesName,role:'sales',personnelType:'internal',password,customers:[]})
  const assigned={salesMemberIds:[seller.memberId],serviceMemberIds:[me.id],active:true}
  await api(admin,'workspace/customer-save',{...assigned,customer:'合成开单客户',customerCode,salesName,
    serviceName:me.name,pmcName:'',quoteMemberIds:[],notes:''})
  await api(admin,'workspace/customer-save',{...assigned,customer:'合成切换客户',customerCode:secondCode,salesName,
    serviceName:me.name,pmcName:'',quoteMemberIds:[],notes:''})
  const accounts=(await api(admin,'workspace/data')).customerAccounts.filter(row=>[customerCode,secondCode].includes(row.customerCode))
  assert.equal(accounts.length,2)
  await api(admin,'workspace/customer-project-team-save',{...assigned,token:randomUUID(),name:'合成销售组',
    leaderIds:[me.id],customerIds:accounts.map(row=>row.id)})
  await admin.close()
  await login(sales,username,password)
  const data=await api(sales,'workspace/sales-entry')
  assert.deepEqual(data.customers.map(row=>row.customerCode).sort(),[secondCode,customerCode])
  assert.equal(data.orders.length,0)
}

async function pick(label,text,tab=page) {
  const input=tab.getByRole('combobox',{name:label,exact:true})
  await input.fill(text)
  await tab.getByRole('option').filter({hasText:text}).first().waitFor()
  await input.press('Enter')
}

async function checkFillProgress(tab,{changed,skipped},lineCount) {
  const progress=tab.locator('[data-soe-live][data-applied="true"]')
  await progress.waitFor()
  const text=await progress.innerText()
  assert(text.includes('已填写 '+changed+' 格'),text)
  assert(text.includes('保留 '+skipped+' 格'),text)
  assert.match(text,new RegExp('(?:^|\\D)'+lineCount+' 行'))
  assert.doesNotMatch(text,/回放|上一格|下一格|快速看完/)
  assert.equal(await progress.locator('button,input[type=range]').count(),0)
  assert.equal(await tab.locator('[data-soe-live-cell],[data-soe-live-value]').count(),0)
}

async function readPageState(context,teamId,query={}) {
  const response=await context.request.get(origin+'/api/workspace/sales-entry-page-state?'+new URLSearchParams(query),
    {headers:{Origin:origin,'X-Workspace-Team':teamId}})
  assert.equal(response.status(),200)
  return response.json()
}

async function waitForPageState(context,teamId,match) {
  for(let i=0;i<80;i++){
    const {pages}=await readPageState(context,teamId)
    const state=pages.find(match)
    if(state)return state
    await delay(125)
  }
  assert.fail('授权开单页面未在限时内同步预期状态')
}

const draftInbox=tab=>tab.getByRole('region',{name:'草稿箱',exact:true})
const draftCards=tab=>draftInbox(tab).locator('.soe-draft-card')
async function assertNoDraftCopy(tab) {
  assert.equal(await tab.getByRole('button',{name:/另存|副本/}).count(),0)
  assert.doesNotMatch(await draftInbox(tab).innerText(),/另存|副本/)
}

async function draftCard(tab,reference,editing=false) {
  const card=draftCards(tab).filter({hasText:reference})
  const resume=card.getByRole('button',{name:editing?'正在填写':'继续填写',exact:true})
  await resume.waitFor()
  assert.equal(await draftInbox(tab).count(),1)
  assert.equal(await card.count(),1,'同一份草稿只能显示一次')
  assert.equal(await tab.getByRole('region',{name:'同步草稿'}).count(),0)
  assert.equal(await tab.getByRole('button',{name:/^(立即同步|手动同步|载入草稿|载入新版|刷新同步草稿)$/}).count(),0)
  assert.equal(await card.getByRole('button',{name:'预览',exact:true}).count(),1)
  assert.equal(await card.getByRole('button',{name:/^删除草稿/}).count(),1)
  if(editing)assert(await resume.isDisabled())
  return card
}

async function continueDraft(tab,reference) {
  const card=await draftCard(tab,reference)
  await card.getByRole('button',{name:'继续填写',exact:true}).click()
  return draftCard(tab,reference,true)
}

async function checkFirstExit(sales) {
  const context=await browser.newContext({storageState:await sales.storageState()})
  const tab=await context.newPage()
  tab.setDefaultTimeout(15000)
  const {customers}=await api(sales,'workspace/sales-entry')
  const {id:customerId,teamId}=customers.find(row=>row.customerCode===customerCode)
  const customerPo='SYN-FIRST-EXIT'
  const find=()=>api(sales,'workspace/sales-entry-draft-find',{teamId,customerId,customerPo})
  await tab.goto(origin+'/sales-order-entry')
  const customer=tab.getByRole('combobox',{name:'客户',exact:true})
  await customer.fill(customerCode)
  await tab.getByRole('option').filter({hasText:customerCode}).first().click()
  await tab.getByLabel('客户原 PO',{exact:true}).fill(customerPo)
  await tab.close()
  let result
  for(let i=0;i<50;i++){
    result=await find()
    if(result.matches.length)break
    await delay(100)
  }
  assert.equal(result.matches.length,1,'首次保存前关页未同步到服务器')
  const {id,version}=result.target
  const reopened=await context.newPage()
  await reopened.goto(origin+'/sales-order-entry')
  await waitForPageState(sales,teamId,p=>p.drafts.some(d=>d.remoteId===id&&d.version===version&&d.status==='synced'))
  await draftCard(reopened,customerPo)
  assert.deepEqual((await find()).target,{id,version})
  await context.close()
  await api(sales,'workspace/sales-entry-draft-delete',{teamId,id,version,token:randomUUID()})
  console.log('PASS 首次编辑后立即关页也能查到草稿，重开核对后没有另建草稿或重复保存')
}

async function checkImmediateExit(sales,scenario) {
  const pending=scenario==='pending',withImage=scenario==='image'
  const context=await browser.newContext({storageState:await sales.storageState()})
  const tab=await context.newPage()
  tab.setDefaultTimeout(15000)
  const {customers}=await api(sales,'workspace/sales-entry')
  const {id:customerId,teamId}=customers.find(row=>row.customerCode===customerCode)
  const customerPo='SYN-CLOSE-'+scenario
  const lookup={customerId,teamId,customerPo}
  const {target}=await api(sales,'workspace/sales-entry-draft-find',lookup)
  const input={...lookup,...target,optionalColumns:pending?['model']:[],operations:[
    {op:'set',sheet:'header',field:'orderType',value:'样板单'},
    {op:'set',sheet:'lines',rowId:'new:1',field:'color',value:'SYN-KEEP'}
  ]}
  const {previewHash}=await api(sales,'workspace/sales-entry-draft-fill-preview',input)
  await api(sales,'workspace/sales-entry-draft-fill-apply',{...input,previewHash,token:randomUUID()})
  const path='workspace/sales-entry-draft?'+new URLSearchParams({teamId,id:target.id})
  const {rowIds,draft}=await api(sales,path)
  if(withImage){
    const image=await tab.evaluate(()=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=192
      const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(192,192)
      for(let i=0;i<pixels.data.length;i++)pixels.data[i]=i%4===3?255:Math.round(Math.random()*255)
      ctx.putImageData(pixels,0,0)
      return canvas.toDataURL()
    })
    assert(image.length>65536)
    draft.lines[0].image=image
    draft.note={text:'SYN-NOTE',images:[image]}
    await api(sales,'workspace/sales-entry-draft-save',{id:target.id,teamId,customerId,version:1,token:randomUUID(),rowIds,draft})
  }
  await tab.goto(origin+'/sales-order-entry')
  if(scenario==='simple'){
    const selected=await draftCard(tab,customerPo)
    await selected.getByRole('button',{name:'预览',exact:true}).click()
    const preview=tab.getByRole('dialog',{name:/草稿预览/})
    await preview.getByText('SYN-KEEP',{exact:true}).waitFor()
    await preview.getByRole('button',{name:'继续填写',exact:true}).waitFor()
    await tab.keyboard.press('Escape')
    await preview.waitFor({state:'hidden'})
    assert.deepEqual((await api(sales,'workspace/sales-entry-draft-find',lookup)).target,{id:target.id,version:1})
  }
  await continueDraft(tab,customerPo)
  const cell=field=>tab.locator('.soe-editor [data-soe-row="0"] [data-field="'+field+'"] :is(input,textarea)[aria-label]')
  if(pending){
    // 上一笔已在服务端提交，网页还没拿到回执。让下一笔离页保存走真实网络。
    await tab.evaluate(()=>{
      const send=window.fetch
      window.fetch=async (...args)=>{
        const res=await send(...args)
        if(res.url.includes('/sales-entry-draft-save')){
          window.fetch=send
          return new Promise(()=>{})
        }
        return res
      }
    })
    const saved=tab.waitForResponse(r=>r.url().includes('/sales-entry-draft-save')&&r.ok())
    await cell('model').fill('SYN-PENDING')
    await saved
  }
  await cell('drawing').fill('SYN-LAST-KEY')
  await tab.close()
  // 关页后不重新打开网页，由另一个客户端独立回读。
  let remote
  for(let i=0;i<50;i++){
    remote=await api(sales,path)
    if(remote.draft.lines[0].drawing==='SYN-LAST-KEY')break
    await delay(100)
  }
  const line=remote.draft.lines[0]
  assert.equal(line.drawing,'SYN-LAST-KEY','关闭页面后未读到最后一格')
  assert.equal(line.color,'SYN-KEEP')
  assert.equal(line.model,pending?'SYN-PENDING':'')
  assert.deepEqual(remote.rowIds,rowIds)
  assert.equal(remote.version,pending||withImage?3:2)
  if(withImage){
    assert(line.image===draft.lines[0].image)
    assert(remote.draft.note.images[0]===draft.note.images[0])
    assert.equal(remote.draft.note.text,draft.note.text)
  }
  assert.equal((await api(sales,'workspace/sales-entry-draft-find',lookup)).matches.length,1)
  if(scenario==='simple'){
    const another=await context.newPage()
    await another.goto(origin+'/sales-order-entry')
    await continueDraft(another,customerPo)
    await api(sales,'workspace/sales-entry-draft-delete',{teamId,id:target.id,version:remote.version,token:randomUUID()})
    await another.getByRole('status').filter({hasText:'草稿已删除或不可用'}).waitFor({timeout:10000})
    await assertNoDraftCopy(another)
    await waitForPageState(sales,teamId,p=>p.current?.remoteId===target.id&&p.current.status==='conflict')
    assert.equal(await another.locator('.soe-editor [data-soe-row="0"] [data-field="drawing"] :is(input,textarea)[aria-label]').inputValue(),line.drawing)
    assert.equal((await api(sales,'workspace/sales-entry-draft-find',lookup)).matches.length,0)
    console.log('PASS 另一端删除草稿，活动标签页提示不可用并保留内容，未重建草稿或提供另存入口')
  }
  await context.close()
  if(scenario!=='simple')await api(sales,'workspace/sales-entry-draft-delete',{teamId,id:target.id,version:remote.version,token:randomUUID()})
  console.log('PASS',pending?'上一笔保存尚未返回时再输入并关页':withImage?'含大图的草稿改字后关页':'输入后立即关页',
    '最后一格同步、已有内容和行号保留、未重复建稿')
}

async function checkNewLiveDraft(sales) {
  const context=await browser.newContext({storageState:await sales.storageState()})
  const tab=await context.newPage()
  tab.setDefaultTimeout(15000)
  const errors=[]
  tab.on('pageerror',error=>errors.push(error.message))
  // 仅在第一个批次暂停浏览器消费真实通知。服务端必须能在网页尚未消费完时提交并返回。
  await tab.addInitScript(()=>{
    const send=window.fetch
    const probe=window.fillProbe={frames:[],pause:true}
    const resume=new Promise(resolve=>{probe.resume=()=>{probe.pause=false;resolve()}})
    window.fetch=async(input,init)=>{
      const res=await send(input,init)
      const url=new URL(res.url)
      if(!url.pathname.endsWith('/sales-entry-draft-live'))return res
      if(url.searchParams.get('stream')!=='1'){
        if(probe.frames.length&&probe.pause)await resume
        return res
      }
      if(!res.ok||!res.body)return res
      const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
      let remaining=''
      const body=new ReadableStream({
        async start(controller){
          try{
            for(;;){
              const {value,done}=await reader.read()
              if(done)break
              const lines=(remaining+value).split('\n')
              remaining=lines.pop()
              for(const line of lines){
                if(!line)continue
                const event=JSON.parse(line)
                probe.frames.push(event)
                if(probe.pause&&event.processed===event.total&&event.phase==='filling'){
                  await new Promise(resolve=>{probe.next=resolve})
                }else if(probe.pause&&event.phase!=='filling')await resume
                controller.enqueue(new TextEncoder().encode(line+'\n'))
              }
            }
            controller.close()
          }catch(e){controller.error(e)}
        },
        cancel(){return reader.cancel()}
      })
      return new Response(body,{headers:res.headers})
    }
  })
  let interrupted=false
  await tab.route('**/api/workspace/sales-entry-draft-live?stream=1',route=>{
    interrupted=true
    return route.fulfill({status:503,body:''})
  },{times:1})
  const observed=tab.waitForResponse(r=>r.url().includes('/sales-entry-draft-live?stream=1')&&r.ok()&&
    r.headers()['content-type']?.startsWith('application/x-ndjson'))
  await tab.goto(origin+'/sales-order-entry')
  await observed
  assert(interrupted,'临时中断后应重连进度流')
  const {customers}=await api(sales,'workspace/sales-entry')
  const {id:customerId,teamId}=customers.find(row=>row.customerCode===customerCode)
  const lookup={customerId,teamId,customerPo:'SYN-LIVE-NEW'}
  const {target}=await api(sales,'workspace/sales-entry-draft-find',lookup)
  assert.equal(target.version,0)
  const lines=Array.from({length:15},(_,i)=>({
    drawing:'SYN-LIVE-'+i,model:'M-'+i,quantity:String(5+i),sourcePrice:'1.25'
  }))
  const [productImage,noteImage]=await tab.evaluate(()=>['#4080d0','#118850'].map((color,i)=>{
    const canvas=document.createElement('canvas')
    canvas.width=96
    canvas.height=56
    const ctx=canvas.getContext('2d')
    ctx.fillStyle=color
    ctx.fillRect(0,0,96,56)
    return canvas.toDataURL(i?'image/jpeg':'image/png')
  }))
  const input={...lookup,...target,operations:[
    {op:'set',sheet:'header',field:'orderType',value:'样板单'},
    {op:'set',sheet:'lines',rowId:'new:1',field:'image',value:productImage},
    {op:'set',sheet:'note',field:'images.1',value:noteImage},
    ...lines.flatMap((line,i)=>Object.entries(line).map(([field,value])=>({op:'set',sheet:'lines',rowId:'new:'+(i+1),field,value})))
  ]}
  const {previewHash}=await api(sales,'workspace/sales-entry-draft-fill-preview',input)
  assert.equal(await tab.locator('[data-soe-live]').count(),0)
  assert.equal(await tab.evaluate(()=>window.fillProbe.frames.length),0)
  const apply='workspace/sales-entry-draft-fill-apply'
  const started=performance.now()
  const saved=await api(sales,apply,{...input,previewHash,token:randomUUID()})
  const elapsed=Math.round(performance.now()-started)
  assert.equal(saved.version,1)
  assert.equal(saved.changed,63)
  assert.equal(saved.skipped,0)
  const filling=tab.locator('[data-soe-live][data-phase="filling"]')
  await filling.getByText('CLI 正在填写订单…',{exact:true}).waitFor()
  await tab.waitForFunction(()=>!!window.fillProbe.next)
  const frames=await tab.evaluate(()=>window.fillProbe.frames)
  assert.equal(frames[0].processed,0)
  assert.equal(frames[0].total,63)
  assert.equal(frames[0].totalRows,15)
  assert(!JSON.stringify(frames).includes(lines[0].drawing))
  assert(!JSON.stringify(frames).includes('data:image'))
  const half=frames.at(-2)
  assert(half.processed>0&&half.processed<63)
  await filling.getByText('已处理 '+half.processed+'/63 格 · '+half.processedRows+'/15 行',{exact:true}).waitFor()
  await tab.screenshot({path:path.join(artifacts,'filling.png'),animations:'disabled'})
  await tab.evaluate(()=>{window.fillProbe.next();window.fillProbe.resume()})
  await checkFillProgress(tab,saved,lines.length)
  await tab.waitForFunction(()=>window.fillProbe.frames.some(f=>f.phase==='done'))
  const events=await tab.evaluate(()=>window.fillProbe.frames)
  const counters=['runId','phase','total','processed','totalRows','processedRows','skipped','changed','totalChanges']
  assert(events.every(event=>Object.keys(event).every(key=>counters.includes(key))))
  assert(!JSON.stringify(events).includes(target.id))
  const saving=events.find(f=>f.phase==='saving')
  assert.equal(saving.processed,63)
  assert.equal(saving.processedRows,15)
  assert.equal(saving.changed,63)
  assert.equal(events.at(-1).runId,saving.runId)
  assert.equal(events.at(-1).totalChanges,saved.changed)
  console.log('PASS 真实开单进度流从 0 到 63 格，逐行计数，慢网页未阻塞整批保存，提交耗时',elapsed,'ms')
  await draftCard(tab,lookup.customerPo,true)
  // 进度显示完成时直接读取整表，不能等待逐格更新。
  const values=await tab.locator('.soe-editor tbody [data-soe-row]').evaluateAll((rows,fields)=>
    rows.map(row=>fields.map(field=>row.querySelector('[data-field="'+field+'"] :is(input,textarea)[aria-label]').value)),
    Object.keys(lines[0]))
  assert.deepEqual(values,lines.map(Object.values))
  const product=tab.locator('.soe-editor').getByRole('button',{name:'查看第 1 行产品图',exact:true}).locator('img')
  const note=tab.locator('.soe-note-body').getByRole('button',{name:'查看整单备注图 1',exact:true}).locator('img')
  for(const [locator,src] of [[product,productImage],[note,noteImage]]){
    await locator.waitFor()
    assert(await locator.evaluate(async (node,expected)=>{
      await node.decode()
      return node.src===expected&&node.naturalWidth===96
    },src))
  }
  await tab.locator('[data-soe-live]').evaluate(element=>element.scrollIntoView({block:'start'}))
  await tab.screenshot({path:path.join(artifacts,'progress.png'),animations:'disabled'})
  const field=(name,row=0)=>tab.locator('.soe-editor [data-soe-row="'+row+'"] [data-field="'+name+'"] :is(input,textarea)[aria-label]')
  const draftPath='workspace/sales-entry-draft?'+new URLSearchParams({teamId,id:target.id})
  const current=await api(sales,draftPath)
  const second={...lookup,id:target.id,version:1,operations:[
    {op:'set',sheet:'lines',rowId:current.rowIds[1],field:'drawing',value:'SYN-DO-NOT-OVERWRITE'},
    {op:'set',sheet:'lines',rowId:current.rowIds[0],field:'image',value:noteImage},
    {op:'set',sheet:'note',field:'images.1',value:productImage},
    {op:'set',sheet:'lines',rowId:current.rowIds[1],field:'color',value:'SYN-SECOND'}
  ]}
  const planned=await api(sales,'workspace/sales-entry-draft-fill-preview',second)
  const result=await api(sales,apply,{...second,previewHash:planned.previewHash,token:randomUUID()})
  assert.equal(result.version,2)
  assert.equal(result.changed,1)
  assert.equal(result.skipped,3)
  await waitForPageState(sales,teamId,p=>p.current?.remoteId===target.id&&p.current.version===2&&p.current.status==='synced')
  await checkFillProgress(tab,result,lines.length)
  await draftCard(tab,lookup.customerPo,true)
  assert.equal(await field('color',1).inputValue(),'SYN-SECOND')
  assert.equal(await field('drawing',1).inputValue(),'SYN-LIVE-1')
  assert(await product.getAttribute('src')===productImage)
  assert(await note.getAttribute('src')===noteImage)
  console.log('PASS 批量填写带产品图和备注图后网页自动显示原图，重复补图跳过已有图片')
  assert.equal((await api(sales,draftPath)).version,2)
  const repeat={...second,version:2}
  const unchanged=await api(sales,'workspace/sales-entry-draft-fill-preview',repeat)
  assert.equal(unchanged.changed,0)
  const unchangedResult=await api(sales,apply,{...repeat,previewHash:unchanged.previewHash,token:randomUUID()})
  assert.equal(unchangedResult.version,2)
  await tab.locator('[data-phase="unchanged"]').getByText('无需修改').waitFor()
  const invalid=await sales.request.post(origin+'/api/'+apply,{headers:{Origin:origin},
    data:{...repeat,previewHash:'0'.repeat(64),token:randomUUID()}})
  assert.equal(invalid.status(),409)
  await tab.locator('[data-phase="failed"]').getByText(/CLI 填写未完成/).waitFor()
  assert.equal((await api(sales,draftPath)).version,2)
  assert.equal(await field('drawing',1).inputValue(),'SYN-LIVE-1')
  await tab.getByRole('tab',{name:/历史订单/}).click()
  const reconnect=tab.waitForResponse(r=>r.url().includes('/sales-entry-draft-live?stream=1')&&r.ok())
  await tab.getByRole('tab',{name:'新建开单'}).click()
  await reconnect
  assert.equal(await tab.locator('[data-phase="failed"]').count(),0)
  console.log('PASS 无改动和提交失败均有独立提示，未增加版本或覆盖已填内容')
  const add={...lookup,id:target.id,version:2,operations:[
    {op:'set',sheet:'lines',rowId:current.rowIds[0],field:'color',value:'SYN-CLI-COLOR'},
    {op:'set',sheet:'lines',rowId:current.rowIds[0],field:'remark',value:'SYN-CLI-REMARK'}
  ]}
  // 暂停网页回读。CLI 已写入颜色和备注，人工随后只修改颜色。
  let release
  const hold=new Promise(resolve=>{release=resolve})
  const reading=new Promise(resolve=>tab.route('**/api/workspace/sales-entry-draft?*',async route=>{
    resolve()
    await hold
    await route.continue()
  },{times:1}))
  const plan=await api(sales,'workspace/sales-entry-draft-fill-preview',add)
  const third=await api(sales,apply,{...add,previewHash:plan.previewHash,token:randomUUID()})
  assert.equal(third.version,3)
  assert.equal(third.changed,2)
  await Promise.race([reading,delay(10000).then(()=>{throw Error('未自动读取 CLI 新版')})])
  try{
    await field('color').fill('SYN-HUMAN-COLOR')
    await field('color').blur()
  }finally{release()}
  await waitForPageState(sales,teamId,p=>p.current?.remoteId===target.id&&p.current.version===4&&p.current.status==='synced')
  await draftCard(tab,lookup.customerPo,true)
  await assertNoDraftCopy(tab)
  assert.equal(await field('color').inputValue(),'SYN-HUMAN-COLOR')
  assert.equal(await field('remark').inputValue(),'SYN-CLI-REMARK')
  const newer=await api(sales,draftPath+'&view=cells')
  assert.equal(newer.version,4)
  assert.deepEqual(newer.rowIds,current.rowIds)
  assert.equal(newer.draft.lines[0].color,'SYN-HUMAN-COLOR')
  assert.equal(newer.draft.lines[0].remark,'SYN-CLI-REMARK')
  const key='lines.'+current.rowIds[0]+'.'
  assert.equal(newer.cellMeta[key+'color'].origin,'web')
  assert.equal(newer.cellMeta[key+'color'].version,4)
  assert.equal(newer.cellMeta[key+'remark'].origin,'cli')
  assert.equal(newer.cellMeta[key+'remark'].version,3)
  assert.deepEqual(errors,[])
  await context.close()
  const {matches}=await api(sales,'workspace/sales-entry-draft-find',lookup)
  assert.deepEqual(matches.map(({id,version})=>({id,version})),[{id:target.id,version:4}])
  await api(sales,'workspace/sales-entry-draft-delete',{teamId,id:target.id,version:newer.version,token:randomUUID()})
  console.log('PASS CLI 填完网页自动展示整表和进度，回读期间人工改色自动保存到同一份草稿，保留 CLI 备注和各格来源')
}

async function checkDraftWithoutCustomerPo(sales,{teamId,customerId,billDate,po:approvedPo},prefix) {
  // 下载按钮出现后，上一单的网页快照仍可能处于保存中。等网页确认已审核后再开新单。
  await waitForPageState(sales,teamId,({current})=>current?.status==='approved'&&current.po===approvedPo)
  const find=()=>api(sales,'workspace/sales-entry-draft-find',{teamId,customerId})
  const {target}=await find()
  assert.equal(target.version,0)
  const input={teamId,customerId,...target,operations:[
    {op:'set',sheet:'header',field:'billDate',value:billDate},
    {op:'set',sheet:'header',field:'orderType',value:'样板单'},
    {op:'set',sheet:'lines',rowId:'new:1',field:'drawing',value:'SYN-NO-PO'}
  ]}
  const preview=await api(sales,'workspace/sales-entry-draft-fill-preview',input)
  const suggested=prefix+'YB-040'
  assert.equal(preview.suggestedPo,suggested)
  const saved=await api(sales,'workspace/sales-entry-draft-fill-apply',{...input,previewHash:preview.previewHash,token:randomUUID()})
  assert.equal(saved.suggestedPo,suggested)
  assert.equal(saved.changed,input.operations.length)
  const candidates=await find()
  assert.equal(candidates.target,null)
  assert.deepEqual(candidates.matches.map(d=>d.id),[target.id])
  assert.equal(candidates.matches[0].po,suggested)
  assert.equal(candidates.matches[0].customerPo,'')

  // 重新打开页面，使用草稿箱中这一份 CLI 草稿续填，验证建议号和手填号有不同的联动规则。
  const context=await browser.newContext({storageState:await sales.storageState()})
  const tab=await context.newPage()
  tab.setDefaultTimeout(15000)
  await tab.goto(origin+'/sales-order-entry')
  await continueDraft(tab,suggested)
  const po=tab.getByLabel('生产单号',{exact:true})
  const synced=(number,type)=>waitForPageState(sales,teamId,({current})=>current?.remoteId===target.id&&
    current.status==='synced'&&current.po===number&&current.orderType===type)
  await synced(suggested,'样板单')
  assert.equal(await po.inputValue(),suggested)
  assert.equal(await tab.getByLabel('客户原 PO',{exact:true}).inputValue(),'')
  await pick('订单类别','大货单',tab)
  await synced(prefix+'040','大货单')
  assert.equal(await po.inputValue(),prefix+'040')
  const manual=prefix+'MANUAL-01'
  await po.fill(manual)
  await pick('订单类别','样板单',tab)
  await synced(manual,'样板单')
  assert.equal(await po.inputValue(),manual)
  await context.close()
  const {id}=target
  const actual=await api(sales,'workspace/sales-entry-draft?'+new URLSearchParams({teamId,id}))
  assert.equal(actual.draft.order.po,manual)
  assert.equal(actual.draft.order.customerPo,'')
  assert.equal(actual.draft.lines[0].drawing,'SYN-NO-PO')
  await api(sales,'workspace/sales-entry-draft-delete',{teamId,id,version:actual.version,token:randomUUID()})
  console.log('PASS CLI 无客户原 PO 新建草稿，网页续填沿用同一份，切换类别自动续号，手填生产单号保持不变')
}

async function pasteInPlace(input,text,html) {
  return input.evaluate((node,{text,html})=>{
    const data=new DataTransfer()
    data.setData('text/plain',text)
    if(html) data.setData('text/html',html)
    const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})
    node.dispatchEvent(event)
    return event.defaultPrevented
  },{text,html})
}

async function paste(input,text) {
  await input.click()
  await pasteInPlace(input,text)
}

async function checkOptionalColumns(panel,editor,proof,cell,button) {
  const option=label=>panel.locator('.soe-groups').getByRole('button',{name:label,exact:true})
  const columns=()=>editor.locator('[data-soe-row="0"] td[data-field]').evaluateAll(cells=>cells.map(td=>td.dataset.field))
  const start=button('开始填表'),adjust=button('调整表头'),review=button('一键审核')
  for(const field of ['客款名','客款号','客色号','SKU'])assert.equal(await option(field).getAttribute('aria-pressed'),'false')
  const search=panel.getByLabel('搜索表头')
  await search.fill('sku')
  assert.equal(await option('客款号').count(),0)
  await option('SKU').click()
  await start.click()
  await editor.waitFor()
  assert.deepEqual((await columns()).slice(2,6),['drawing','sku','material','lensType'])

  const materials=['GJ','GJ-AC','GJ-TI','GJ-AC+TI']
  await paste(cell(0,'drawing'),materials.map((m,i)=>['H'+i,'0007'+i,m,'','C0'+i,'PCS','30','1.50'].join('\t')).join('\r\n'))
  for(const i of materials.keys()){
    assert.equal(await cell(i,'sku').inputValue(),'0007'+i)
    assert.equal(await cell(i,'lensType').inputValue(),'')
    assert.equal(await cell(i,'lensType').getAttribute('placeholder'),'选填')
    assert.equal(await cell(i,'quantity').inputValue(),'30')
  }
  assert.equal(await editor.locator('[data-field="P38"],[data-field="P39"]').count(),0)
  assert.equal(await proof.locator('[data-field="P38"],[data-field="P39"]').count(),0)
  await review.click()
  const dialog=page.getByRole('dialog',{name:'开单自动审核'})
  await dialog.getByRole('button',{name:'返回核对'}).click()
  await dialog.waitFor({state:'hidden'})
  await pick('基材，第 1 行','TI · 钛架')
  assert.equal(await cell(0,'lensType').getAttribute('placeholder'),'选择镜片')
  await review.click()
  await panel.getByRole('alert').filter({hasText:'第 1 行，请选择镜片类型'}).waitFor()
  await page.waitForFunction(()=>document.activeElement?.closest('[data-field]')?.dataset.field==='lensType')
  await pick('镜片类型，第 1 行','白片')
  await pick('基材，第 1 行','GJ · 挂架')
  await editor.getByText(/已保留原镜片类型/).waitFor()
  assert.equal(await cell(0,'lensType').inputValue(),'白片')
  await editor.getByRole('tab',{name:'逐行填写'}).click()
  await editor.getByRole('button',{name:'清空镜片类型'}).click()
  assert.equal(await editor.getByRole('combobox',{name:'镜片类型，第 1 行'}).inputValue(),'')
  await editor.getByRole('tab',{name:'在线表格'}).click()
  for(let i=0;i<4;i++)await cell(0,'drawing').press('Control+z')
  assert.equal(await cell(0,'lensType').getAttribute('placeholder'),'选填')
  assert.equal(await cell(0,'lensType').inputValue(),'')
  assert.equal(await cell(0,'P38').count(),0)
  await adjust.click()
  await option('SKU').click()
  await panel.getByRole('alert').filter({hasText:'SKU 列已有 4 行数据'}).waitFor()
  assert.equal(await option('SKU').getAttribute('aria-pressed'),'true')
  for(const field of ['客色号','客款号','客款名'])await option(field).click()
  await panel.locator('.soe-groups').locator('..').screenshot({path:path.join(artifacts,'optional-headers.png'),animations:'disabled'})
  await start.click()
  await editor.waitFor()
  assert.deepEqual((await columns()).slice(2,8),['drawing','modelName','model','customerColor','sku','material'])
  assert.equal(await cell(0,'sku').inputValue(),'00070')
  await paste(cell(0,'modelName'),'Aurora A\tST-01\tBLK-01\t00080')
  await cell(0,'sku').click()
  await editor.getByRole('button',{name:'序列递增',exact:true}).click()
  assert.equal(await cell(3,'sku').inputValue(),'00083')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(3,'sku').inputValue(),'00073')
  await editor.screenshot({path:path.join(artifacts,'clip-lines.png'),animations:'disabled'})
  for(const tab of ['客户确认单（英文）','PMC 生产单（中文）']){
    await panel.getByRole('tab',{name:tab}).click()
    for(const [key,value] of Object.entries({modelName:'Aurora A',model:'ST-01',customerColor:'BLK-01',sku:'00080'}))
      assert.equal(await proof.locator('tbody td[data-field="'+key+'"]').first().innerText(),value)
  }
  const skuFilter=editor.getByRole('button',{name:'筛选SKU',exact:true})
  await skuFilter.click()
  const filter=page.getByRole('dialog',{name:'筛选SKU',exact:true})
  await filter.getByRole('checkbox',{name:'00071',exact:true}).uncheck()
  await filter.getByRole('button',{name:'确定',exact:true}).click()
  assert.equal(await cell(1,'sku').count(),0)
  await editor.getByRole('button',{name:'清除全部筛选'}).click()
  assert.equal(await cell(1,'sku').inputValue(),'00071')
  await editor.getByRole('button',{name:'全选本页'}).click()
  await editor.getByRole('button',{name:'清空选区'}).click()
  await adjust.click()
  for(const field of ['客款名','客色号','SKU'])await option(field).click()
  assert.equal(await option('客款号').getAttribute('aria-pressed'),'true')
  console.log('PASS 独立基础列搜索、调整防丢、SKU 前导零及筛选、四种挂架无镜片、普通架校验与切换撤回、双语预览')
}

async function copySelection(input) {
  return input.evaluate(node=>{
    const data=new DataTransfer()
    node.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}))
    return data.getData('text/plain')
  })
}

async function checkMultilinePaste(editor,cell) {
  const anchor=cell(0,'P10')
  const readRows=()=>Promise.all([0,1,2].map(async row=>{
    const part=editor.locator('[data-soe-row="'+row+'"] [data-field="P10"]')
    const visible=await cell(row,'P10').inputValue()
    assert.equal(await part.getAttribute('data-filter-value'),visible)
    return [
      visible,
      await cell(row,'quantity').inputValue(),await cell(row,'sourcePrice').inputValue(),
      await cell(row,'remark').inputValue()
    ]
  }))
  const original=await readRows()
  await paste(cell(2,'P10'),'SYN-KEEP\t42\t5.25\t\tSYN-TAIL')
  const guard=['SYN-KEEP','42','5.25','SYN-TAIL']
  const baseline=[original[0],original[1],guard]
  assert.deepEqual(await readRows(),baseline)
  const pasteAndCheck=async (text,expected,html)=>{
    await anchor.click()
    assert.equal(await pasteInPlace(anchor,text,html),true)
    assert.deepEqual(await readRows(),[...expected,guard])
  }
  const undo=async ()=>{
    await page.keyboard.press('Control+z')
    assert.deepEqual(await readRows(),baseline)
  }

  // 从 P10 起依次为工艺、数量、单价、只读金额、备注，空金额仍占一列。
  const rows=[['Gun "Gray"\nBlue','21','2.75','First "A"\nSecond'],['Red\nGold','22','3.40','Next\tLine\nEnd']]
  await pasteAndCheck('"Gun ""Gray""\nBlue"\t21\t2.75\t\t"First ""A""\r\nSecond"\r\n"Red\r\nGold"\t22\t3.40\t\t"Next\tLine\nEnd"\r\n',rows)
  await anchor.click()
  await cell(1,'remark').click({modifiers:['Shift']})
  const copied=await copySelection(anchor)
  await undo()
  await pasteAndCheck(copied,rows)
  await undo()

  // Excel 同时提供的纯文本缺少引号，只有 HTML 表格能确定换行属于哪一格。
  await pasteAndCheck('Rose & Gold\nBlue\t31\t4.75\t\tFirst\nSecond\r\nAmber\t32\t4.25\t\tFinal\r\n',
    [['Rose & Gold\nBlue','31','4.75','First\nSecond'],['Amber','32','4.25','Final']],
    '<html><body><!--StartFragment--><table><tr><td><b>Rose &amp; Gold</b><br style="mso-data-placement:same-cell">Blue</td>'+
    '<td>31</td><td>4.75</td><td></td><td>First<br>Second</td></tr>'+
    '<tr><td>Amber</td><td>32</td><td>4.25</td><td></td><td>Final</td></tr></table><!--EndFragment--></body></html>')
  await undo()
  const single=value=>[[value,...original[0].slice(1)],original[1]]
  await pasteAndCheck('"White ""B""\nBlack"',single('White "B"\nBlack'))
  await undo()
  await pasteAndCheck('Green\nGrey\r\n',single('Green\nGrey'),'<table><tr><td>Green<br>Grey</td></tr></table>')
  await undo()
  await anchor.click()
  await anchor.dispatchEvent('keydown',{key:'v',ctrlKey:true,shiftKey:true})
  assert.equal(await pasteInPlace(anchor,'Line 1\r\nLine 2'),true)
  await anchor.dispatchEvent('keyup',{key:'v'})
  assert.deepEqual(await readRows(),[...single('Line 1\nLine 2'),guard])
  await undo()
  await pasteAndCheck('\uFEFF"First\rSecond"\r\n',single('First\nSecond'))
  await undo()
  assert.equal(await pasteInPlace(anchor,'Lost\nRow','<table><tr><td colspan="2">Lost<br>Row</td></tr></table>'),true)
  await editor.getByRole('alert').filter({hasText:/合并单元格/}).waitFor()
  assert.deepEqual(await readRows(),baseline)
  await page.keyboard.press('Control+z')
  assert.deepEqual(await readRows(),original)
  console.log('PASS Excel 单格及批量粘贴、区域复制再粘贴保留格内换行、引号和制表符，空列不串位，整批可撤回')
}

async function workbook(button,po) {
  const [download]=await Promise.all([page.waitForEvent('download'),button.click()])
  assert(download.suggestedFilename().includes(po))
  assert.match(download.suggestedFilename(),/\.xlsx$/)
  assert.equal(await download.failure(),null)
  const data=XLSX.read(await fs.readFile(await download.path()),{type:'buffer'})
  assert.equal(data.SheetNames.length,1)
  const sheet=data.Sheets[data.SheetNames[0]]
  if(download.suggestedFilename().includes('魔你账套')){
    assert.deepEqual(['E4','F4','G4','J4','K4','L4','J5','K5'].map(ref=>sheet[ref].v),['美金',7,'赊销',1200,1.25,0,3,1.335])
    assert.equal(sheet.O4.v,po)
  }else if(download.suggestedFilename().includes('金蝶')){
    assert.deepEqual(['E4','F4','G4','J4','K4','L4','J5','K5'].map(ref=>sheet[ref].v),['人民币',1,'赊销',1224,7.7875,13,8,8.3171])
    const date=new Date(sheet.B4.v+'T00:00:00Z')
    date.setUTCDate(date.getUTCDate()+105)
    assert.equal(sheet.N4.v,date.toISOString().slice(0,10))
  }
  const cells=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true}).flat()
  assert(cells.includes(po),'单据中的生产单号须与归档单号一致')
  return cells
}

try {
  execFileSync(process.execPath,[path.join(dist,'manage.mjs'),'init'],{env,windowsHide:true,stdio:'pipe'})
  server=spawn(process.execPath,[path.join(dist,'server.mjs')],{env,windowsHide:true,stdio:'ignore'})
  stopped=new Promise(resolve=>server.once('exit',resolve))
  let ready=false
  for (let i=0;i<120 && server.exitCode===null;i++) {
    ready=await fetch(origin+'/health').then(response=>response.ok,()=>false)
    if (ready) break
    await delay(100)
  }
  assert(ready,'临时服务未启动')
  browser=await chromium.launch({headless:true,args:['--no-proxy-server'],
    ...(process.env.DOON_CHROMIUM_PATH?{executablePath:process.env.DOON_CHROMIUM_PATH}:{channel:'chrome'})})
  const sales=await browser.newContext({viewport:{width:1536,height:1024},acceptDownloads:true})
  await setup(sales)
  await checkFirstExit(sales)
  for(const scenario of ['simple','pending','image'])await checkImmediateExit(sales,scenario)
  await checkNewLiveDraft(sales)
  page=await sales.newPage()
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin+'/sales-order-entry')
  const panel=page.locator('.sales-order-entry.soe-page')
  const button=name=>panel.getByRole('button',{name,exact:true})
  const start=button('开始填表'),editor=panel.locator('.soe-editor'),proof=panel.locator('.soe-proof')
  const review=button('一键审核'),download=panel.getByRole('button',{name:/^下载.*\.xlsx/})
  const cell=(row,field)=>editor.locator('[data-soe-row="'+row+'"] [data-field="'+field+'"] :is(input,textarea)[aria-label]')
  const previewCell=(key,scope=proof)=>scope.locator('tbody tr').first().locator('td[data-field="'+key+'"]')
  async function editPreview(td,text,key='Enter'){
    await td.click()
    const input=td.locator('input,textarea')
    assert(await input.evaluate(node=>node===document.activeElement))
    await input.fill(text)
    await input.press(key)
  }
  await start.waitFor()
  await page.locator('[data-nav-view="sales-order-entry"][aria-current="page"]').first().waitFor()
  assert(await start.isDisabled())
  assert.equal(await editor.count(),0)
  assert.equal(await proof.count(),0)
  await panel.getByRole('button',{name:/词库维护/}).click()
  const glossaryDialog=page.getByRole('dialog')
  const termSearch=glossaryDialog.getByLabel('搜索词库')
  await termSearch.fill('rose GOLD')
  await glossaryDialog.getByText('Light Rose Gold',{exact:true}).waitFor()
  await termSearch.fill('待复')
  await glossaryDialog.getByText('TBC',{exact:true}).waitFor()
  assert.equal(await glossaryDialog.getByRole('button',{name:'删除',exact:true}).count(),1)
  await glossaryDialog.getByLabel('英文原文').fill('uv semi-matt blue')
  await glossaryDialog.getByLabel('中文译文').fill('UV 半哑蓝')
  await glossaryDialog.getByRole('button',{name:'添加',exact:true}).click()
  await glossaryDialog.getByText('UV Semi-Matt Blue',{exact:true}).waitFor()
  await page.keyboard.press('Escape')
  await glossaryDialog.waitFor({state:'hidden'})
  console.log('PASS 词库按英文单词首字母大写显示，支持混合大小写搜索、新增词和缩写，待复只显示 TBC')
  await page.screenshot({path:path.join(artifacts,'initial.png'),animations:'disabled'})
  await page.setViewportSize({width:412,height:890})
  await page.waitForTimeout(250)
  await page.screenshot({path:path.join(artifacts,'mobile.png'),fullPage:true,animations:'disabled'})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1536,height:1024})
  await pick('客户',customerCode)
  await pick('订单类别','大货单')
  assert.equal(await panel.getByLabel('业务员',{exact:true}).inputValue(),salesName)
  await panel.getByLabel('客户原 PO',{exact:true}).fill('SYN-PO-01')
  const dateField=key=>panel.locator('[data-field="'+key+'"] .doon-datepicker')
  const calendar=page.locator('.doon-datepicker-popover[data-state="open"]')
  const day=n=>calendar.locator('.doon-dp-day').filter({hasText:new RegExp('^'+n+'$')})
  const openDate=async key=>{
    await dateField(key).getByRole('button',{name:'打开日历选择日期'}).click()
    await calendar.getByText('2090年 1月',{exact:true}).waitFor()
  }
  const bill=dateField('billDate').locator('input'), requested=dateField('deliveryDate')
  const po=panel.getByLabel('生产单号',{exact:true})
  const waitForPo=value=>page.waitForFunction(expected=>
    document.querySelector('[data-field="po"] input')?.value===expected,value)
  const prefix=(await bill.inputValue()).slice(0,4)+'-'+customerCode+'-'
  await waitForPo(prefix)
  assert(await po.isEditable())
  await page.screenshot({path:path.join(artifacts,'first-number.png'),animations:'disabled'})
  await bill.fill('2090/1/15')
  await bill.press('Tab')
  assert.equal(await bill.inputValue(),'2090-01-15')
  await waitForPo('2090-SYNWEB-')
  await po.fill('2090-SYNWEB-007')
  await bill.focus()
  await bill.pressSequentially('2090-01-14')
  await bill.press('Tab')
  assert.equal(await bill.inputValue(),'2090-01-14')
  assert.equal(await po.inputValue(),'2090-SYNWEB-007')
  await openDate('billDate')
  await day(16).click()
  assert.equal(await bill.inputValue(),'2090-01-16')
  assert.equal(await po.inputValue(),'2090-SYNWEB-007')
  await openDate('deliveryDate')
  assert(await day(15).isDisabled())
  assert(await day(16).isEnabled())
  assert(await calendar.getByRole('button',{name:'今天'}).isDisabled())
  await page.screenshot({path:path.join(artifacts,'calendar.png'),animations:'disabled'})
  await day(17).click()
  assert.equal(await requested.locator('input').inputValue(),'2090-01-17')
  await panel.getByLabel('TBC 待复',{exact:true}).check()
  assert(await requested.locator('input').isDisabled())
  assert(await requested.locator('button').isDisabled())
  await checkOptionalColumns(panel,editor,proof,cell,button)
  await panel.locator('.soe-groups button').filter({hasText:'P10'}).click()
  assert.equal(await editor.count(),0)
  assert.equal(await proof.count(),0)
  await start.click()
  await editor.waitFor()
  await proof.waitFor()
  // 订单抬头勾选加急时自动预填单据日期+10天并保持可编辑，修改日期后整单备注同步更新，且英文确认单自动译为英文
  const headerUrgent=panel.locator('.soe-fields [data-field="deliveryDate"]').getByLabel('加急',{exact:true})
  await headerUrgent.check()
  assert(await requested.locator('input').isEnabled())
  assert.equal(await requested.locator('input').inputValue(),'2090-01-26')
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'加急订单，要求出货日期：2090-01-26')
  await openDate('deliveryDate')
  await day(22).click()
  assert(await headerUrgent.isChecked())
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'加急订单，要求出货日期：2090-01-22')
  await requested.locator('input').fill('2090-01-20')
  assert(await headerUrgent.isChecked())
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'加急订单，要求出货日期：2090-01-20')
  await panel.getByRole('tab',{name:'客户确认单（英文）'}).click()
  await proof.getByText('URGENT ORDER, Requested Delivery Date: 2090-01-20').waitFor()
  await panel.getByRole('tab',{name:'PMC 生产单（中文）'}).click()
  await requested.locator('input').fill('TBC')
  assert(await panel.getByLabel('TBC 待复',{exact:true}).isChecked())
  assert(!await headerUrgent.isChecked())
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'')
  await headerUrgent.check()
  await panel.getByLabel('TBC 待复',{exact:true}).check()
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'')
  assert.equal(await editor.locator('thead tr').count(),3)
  assert.equal(await editor.locator('tbody [data-soe-row]').count(),8)
  assert.equal(await editor.locator('thead tr:first-child th').first().textContent(),'Item')
  assert.equal(await editor.locator('thead tr:last-child th').filter({hasText:'P10'}).count(),1)
  assert.equal(await download.count(),0)
  await review.click()
  await page.waitForFunction(()=>document.activeElement?.closest('[data-field]')?.dataset.field==='drawing')
  console.log('PASS 合成销售员进入销售开单，抬头、表头门控、空行和审核错误定位正常')

  await editor.getByRole('tab',{name:'逐行填写'}).click()
  const lineDate=dateField('requestedDelivery')
  await openDate('requestedDelivery')
  assert(await day(15).isDisabled())
  await day(18).click()
  assert.equal(await lineDate.locator('input').inputValue(),'2090-01-18')
  const urgent=editor.getByLabel('加急',{exact:true})
  await urgent.check()
  assert(await lineDate.locator('button').isEnabled())
  await openDate('requestedDelivery')
  await day(23).click()
  assert(await urgent.isChecked())
  assert.equal(await lineDate.locator('input').inputValue(),'2090-01-23')
  await proof.getByText('加急 2090-01-23',{exact:true}).waitFor()
  await urgent.uncheck()
  assert.equal(await lineDate.locator('input').inputValue(),'2090-01-23')
  await openDate('requestedDelivery')
  await calendar.getByRole('button',{name:'清空'}).click()
  assert.equal(await lineDate.locator('input').inputValue(),'')
  await lineDate.locator('input').fill('加急')
  assert(await urgent.isChecked())
  await editor.getByLabel('TBC 待复',{exact:true}).check()
  assert(!await urgent.isChecked())
  await editor.getByLabel('TBC 待复',{exact:true}).uncheck()
  await editor.getByRole('tab',{name:'在线表格'}).click()
  await openDate('billDate')
  await calendar.getByRole('button',{name:'今天'}).click()
  assert.notEqual(await bill.inputValue(),'2090-01-16')
  await waitForPo(prefix)
  console.log('PASS 单据日期、默认与本行交期复用日历，手输、禁用早期、今天、清空、待复和加急正常')

  await paste(cell(0,'drawing'),'D001\tM001\tAC\tDemo Lens\tC01\tPCS\tBlack\t1,200\tUS$1.25\r\nD002\tM002\tTI/Sun\t\tC02\tPRS\tTBC\t3\t$1.335')
  // 表头原本未勾 P38/P39，明细选白片自动加上 P38，选太阳片自动加上 P39
  assert.equal(await editor.locator('thead tr:last-child th').filter({hasText:'P38'}).count(),1)
  assert.equal(await editor.locator('thead tr:last-child th').filter({hasText:'P39'}).count(),1)
  assert.equal(await cell(0,'quantity').inputValue(),'1200')
  assert.equal(await cell(1,'sourcePrice').inputValue(),'1.335')
  assert.match(await cell(1,'lensType').inputValue(),/太阳片/)
  assert(await cell(0,'drawing').evaluate(node=>node===document.activeElement))
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'')
  assert.equal(await cell(0,'P38').count(),0)
  await page.keyboard.press('Control+y')
  assert.equal(await cell(0,'quantity').inputValue(),'1200')
  await paste(cell(0,'drawing'),'D001\tM001\tAC\tDemo Lens\tC01\tPCS\tBlack\t120\t3.00')
  assert.equal(await cell(0,'P38').inputValue(),'')
  assert.equal(await cell(0,'quantity').inputValue(),'120')
  assert.equal(await cell(0,'sourcePrice').inputValue(),'3.00')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'sourcePrice').inputValue(),'1.25')
  await checkMultilinePaste(editor,cell)
  const seriesButton=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'序列递增',exact:true})
  const selectRange=async (field,end)=>{
    await cell(0,field).click()
    await cell(end,field).click({modifiers:['Shift']})
  }
  await paste(cell(0,'sourcePrice'),'1.90\r\n1.95\r\n2.00')
  await selectRange('sourcePrice',2)
  await seriesButton.click()
  assert.equal(await cell(2,'sourcePrice').inputValue(),'2.00')
  await page.keyboard.press('Control+d')
  assert.equal(await cell(2,'sourcePrice').inputValue(),'1.90')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(1,'sourcePrice').inputValue(),'1.335')
  await selectRange('color',1)
  await page.keyboard.press('Control+d')
  assert.equal(await cell(1,'color').inputValue(),'C02')
  assert.equal(await cell(2,'color').inputValue(),'C03')
  await page.keyboard.press('Control+z')
  await paste(cell(0,'color'),'C2\r\nC1\r\nC0\r\nKEEP')
  await selectRange('color',4)
  await page.keyboard.press('Control+d')
  assert.equal(await cell(3,'color').inputValue(),'KEEP')
  assert.equal(await cell(4,'color').inputValue(),'')
  assert.match(await editor.locator('.soe-grid-hints [role=status]').textContent(),/边界/)
  await page.keyboard.press('Control+z')
  assert.equal(await cell(1,'color').inputValue(),'C02')
  console.log('PASS 自动加列后焦点、撤回重做及重复粘贴，单价保护、两格续号和递减边界')
  const source=cell(1,'model'),fillDown=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'向下填充',exact:true})
  const handle=editor.locator('[data-soe-row="1"] [data-field="model"] .soe-fill-handle')
  const checkModels=async (third,fifth)=>assert.deepEqual(
    await editor.locator('[data-soe-row] [data-field="model"] :is(input,textarea)[aria-label]').evaluateAll(nodes=>nodes.map(node=>node.value)),
    ['M001','M002',third,'',fifth,'','','']
  )
  await paste(cell(2,'drawing'),'D003\t\r\n\t\r\nD005\t')
  await source.click()
  assert(await fillDown.isEnabled())
  await handle.hover()
  assert.equal(await handle.evaluate(node=>getComputedStyle(node).cursor),'crosshair')
  await handle.dblclick()
  await checkModels('M002','M002')
  await cell(2,'model').fill('')
  await cell(4,'model').fill('KEEP')
  await source.click()
  await page.keyboard.press('Control+d')
  await checkModels('M002','M002')
  await page.keyboard.press('Control+z')
  await checkModels('','KEEP')
  await source.click()
  await fillDown.click()
  await checkModels('M002','M002')
  await cell(2,'model').fill('')
  await cell(2,'model').press('Control+d')
  await checkModels('M002','M002')
  await cell(4,'model').press('Control+d')
  assert.equal(await cell(5,'model').inputValue(),'M002')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(5,'model').inputValue(),'')
  // 序列递增：度昂色号填 C1，框选 5 行点「序列递增」生成 C1~C5；再测 C1、C2 框选 5 行 Ctrl+D 自动按步长续号
  await cell(0,'color').fill('C1')
  await cell(4,'color').click({modifiers:['Shift']})
  await editor.locator('.soe-grid-toolbar').getByRole('button',{name:'序列递增',exact:true}).click()
  assert.deepEqual(
    await editor.locator('[data-soe-row] [data-field="color"] :is(input,textarea)[aria-label]').evaluateAll(nodes=>nodes.slice(0,5).map(n=>n.value)),
    ['C1','C2','C3','C4','C5']
  )
  await page.keyboard.press('Control+z')
  await cell(0,'color').fill('C1')
  await cell(1,'color').fill('C2')
  await cell(0,'color').click()
  await cell(4,'color').click({modifiers:['Shift']})
  await page.keyboard.press('Control+d')
  assert.deepEqual(
    await editor.locator('[data-soe-row] [data-field="color"] :is(input,textarea)[aria-label]').evaluateAll(nodes=>nodes.slice(0,5).map(n=>n.value)),
    ['C1','C2','C3','C4','C5']
  )
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await cell(0,'color').fill('C01')
  await cell(1,'color').fill('C02')
  await paste(cell(2,'drawing'),'\t\r\n\t\r\n\t')
  console.log('PASS 单格双击十字填充柄、按钮和 Ctrl+D 直接填充（无弹窗），覆盖与预留行均可 Ctrl+Z 撤回')
  await cell(0,'drawing').click()
  await cell(1,'drawing').click({modifiers:['Shift']})
  await page.keyboard.press('Control+d')
  assert.equal(await cell(1,'drawing').inputValue(),'D001')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(1,'drawing').inputValue(),'D002')
  await page.keyboard.press('Control+y')
  assert.equal(await cell(1,'drawing').inputValue(),'D001')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(1,'drawing').inputValue(),'D002')
  const fromBox=await cell(0,'drawing').boundingBox(),toBox=await cell(0,'model').boundingBox()
  await page.mouse.move(fromBox.x+fromBox.width-8,fromBox.y+fromBox.height/2)
  await page.mouse.down()
  await page.mouse.move(toBox.x+24,toBox.y+toBox.height/2)
  await page.mouse.up()
  assert.equal(await editor.locator('.soe-grid-toolbar output').textContent(),'第 1 行 · 图纸号')
  await paste(cell(0,'drawing'),'WRONG1\tWRONG2')
  assert.equal(await cell(0,'drawing').inputValue(),'WRONG1')
  assert.equal(await cell(0,'model').inputValue(),'WRONG2')
  // P1#1: 多格粘贴后在首格选中字符再原地粘贴单值，不覆盖相邻格
  await cell(0,'drawing').evaluate(node=>node.setSelectionRange(0,1))
  assert.equal(await pasteInPlace(cell(0,'drawing'),'Z'),false)
  assert.equal(await cell(0,'model').inputValue(),'WRONG2')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  assert.equal(await cell(0,'model').inputValue(),'M001')
  // P1#2: 修改图纸号 -> 点客款号 -> Ctrl+Z 后焦点同步回图纸号，Delete 只清空图纸号
  await cell(0,'drawing').fill('D001X')
  await cell(0,'model').click()
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  assert.equal(await page.evaluate(()=>document.activeElement?.closest('[data-field]')?.dataset.field),'drawing')
  await page.keyboard.press('Delete')
  assert.equal(await cell(0,'drawing').inputValue(),'')
  assert.equal(await cell(0,'model').inputValue(),'M001')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  // P2#3: 反向框选（先点第 2 行，Shift 点第 1 行）后原地粘贴两行矩阵，从起点第 2 行开始
  await cell(1,'drawing').click()
  await cell(0,'drawing').click({modifiers:['Shift']})
  await pasteInPlace(cell(1,'drawing'),'REV1\r\nREV2')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  assert.equal(await cell(1,'drawing').inputValue(),'REV1')
  assert.equal(await cell(2,'drawing').inputValue(),'REV2')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(1,'drawing').inputValue(),'D002')
  assert.equal(await cell(2,'drawing').inputValue(),'')
  // P2#4: 基材下拉搜索框输入关键词后 Ctrl+Z 不误撤回表格修改
  const matInput=cell(0,'material')
  await matInput.click()
  await matInput.fill('TI')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  await page.keyboard.press('Escape')
  // P2#6: 首格 Ctrl+A 后点击全选本页，复制得到整页 TSV 而非首格文字
  await cell(0,'drawing').click()
  await page.keyboard.press('Control+a')
  await editor.getByRole('button',{name:'全选本页',exact:true}).click()
  const copied=await copySelection(cell(0,'drawing'))
  assert(copied.includes('\t') && copied.includes('\r\n'),'全选本页复制应输出整页 TSV')
  // P3#7: 勾选抬头 TBC checkbox 后 Shift 点击单元格不抛异常
  const tbcBox=panel.getByLabel('TBC 待复',{exact:true})
  await tbcBox.focus()
  await cell(0,'drawing').click({modifiers:['Shift']})
  assert.deepEqual(errors,[])
  console.log('PASS 格内拖选不误触跨格多选，原地粘贴、反向粘贴、全选复制、下拉搜索、TBC 勾选与 Ctrl+Z/Y 均正常')
  assert.equal(await proof.locator('tbody tr').count(),2)
  assert.equal(await proof.getAttribute('data-kind'),'pmc')
  assert.equal(await proof.locator('th').filter({hasText:/^(图片|备注)$/}).count(),0)
  assert.equal(await proof.locator('th').filter({hasText:'订单数量'}).count(),1)
  assert.equal(await proof.locator('th').filter({hasText:'生产数量'}).count(),1)
  const partCells=proof.locator('tbody td[data-field^="P"]')
  for (const label of ['客户确认单（英文）','PMC 生产单（中文）']) {
    await panel.getByRole('tab',{name:label}).click()
    assert.equal(await partCells.count(),6)
    for(const td of await partCells.all()){
      await td.click()
      assert(await td.getByRole('textbox').evaluate(input=>input===document.activeElement))
      await page.keyboard.press('Escape')
    }
  }
  const undoPreview=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'撤回',exact:true})
  const secondColor=proof.locator('tbody tr').nth(1).locator('td[data-field="P10"]')
  await editPreview(secondColor,'光银 PVD 205')
  assert.equal(await secondColor.getAttribute('data-untranslated'),'false')
  await editPreview(secondColor,'亮银 PVD 205')
  assert.equal(await cell(1,'P10').inputValue(),'亮银 PVD 205')
  await editPreview(secondColor,'')
  assert.equal(await secondColor.innerText(),'/')
  await editPreview(secondColor,'待复')
  assert.equal(await secondColor.innerText(),'待复')
  await editPreview(previewCell('P38'),'透明白片')
  await editPreview(previewCell('quantity'),'10')
  assert.equal(await previewCell('P38').innerText(),'透明白片')
  await undoPreview.click()
  assert.equal(await previewCell('P38').innerText(),'透明白片')
  const switchLens=page.getByRole('alertdialog',{name:/切换为太阳片/})
  await editPreview(previewCell('P39'),'浅啡')
  await switchLens.getByRole('button',{name:'取消'}).click()
  assert.equal(await previewCell('P38').innerText(),'透明白片')
  assert.equal(await previewCell('P39').innerText(),'/')
  await editPreview(previewCell('P39'),'浅啡')
  await switchLens.getByRole('button',{name:'切换并填写'}).click()
  await previewCell('P39').getByText('浅啡',{exact:true}).waitFor()
  assert.match(await cell(0,'lensType').inputValue(),/太阳片/)
  assert.equal(await previewCell('P38').count(),0)
  await undoPreview.click()
  assert.match(await cell(0,'lensType').inputValue(),/白片/)
  assert.equal(await previewCell('P38').innerText(),'透明白片')
  assert.equal(await previewCell('P39').innerText(),'/')
  console.log('PASS 两种单据的全部工艺格均可进入编辑，覆盖白底、待复、空格、默认镜片、切换镜片确认与撤回')
  const partCode='SYN-123456789012345678901234567890'
  const sourceTerm='Shiny Silver PVD '+partCode,manualTerm='亮银 PVD '+partCode
  await cell(0,'P38').fill(sourceTerm)
  const part=previewCell('P38'),partEditor=part.getByRole('textbox',{name:'第 1 行 P38 中文译文'})
  assert.equal(await proof.locator('tbody input,tbody textarea').count(),0)
  assert.equal(await part.getAttribute('data-untranslated'),'true')
  assert((await part.innerText()).includes(partCode))
  assert(await part.evaluate(td=>{
    const range=document.createRange()
    range.selectNodeContents(td)
    return range.getClientRects().length>1&&td.scrollWidth<=td.clientWidth&&td.scrollHeight<=td.clientHeight
  }),'预览中的连续长料号须换行显示完整')
  await proof.screenshot({path:path.join(artifacts,'translation-wrap.png'),animations:'disabled'})
  await part.press('Enter')
  assert(await partEditor.evaluate(el=>el===document.activeElement&&el.scrollHeight<=el.clientHeight+1&&getComputedStyle(el).borderWidth==='0px'))
  await part.getByText('原文 '+sourceTerm,{exact:true}).waitFor()
  await partEditor.fill('亮银 PVD')
  await partEditor.press('Enter')
  await part.getByRole('alert').filter({hasText:'料号和编码'}).waitFor()
  assert.equal(await partEditor.inputValue(),'亮银 PVD')
  await partEditor.press('Escape')
  assert.equal(await part.getByRole('alert').count(),0)
  assert(await part.evaluate(td=>td===document.activeElement))
  assert.equal(await part.getAttribute('data-untranslated'),'true')
  await part.press('F2')
  await partEditor.press('Enter')
  assert.equal(await part.getAttribute('data-untranslated'),'false')
  await part.click()
  await partEditor.fill(manualTerm)
  const nextPart=proof.locator('tbody tr').nth(1).locator('td[data-field="P10"]')
  await nextPart.click()
  assert(await nextPart.getByRole('textbox').evaluate(el=>el===document.activeElement))
  await page.keyboard.press('Escape')
  assert.equal(await part.innerText(),manualTerm)
  assert.equal(await part.getAttribute('data-untranslated'),'false')
  assert.equal(await cell(0,'P38').inputValue(),sourceTerm)
  assert.equal((await api(sales,'workspace/sales-entry')).glossary[sourceTerm.toLowerCase()],undefined)
  console.log('PASS 译文平铺换行、长料号、键盘编辑、就地纠错和中英混排改译，原文与共享词库未变')
  assert.equal(await review.count(),1)
  const dialog=page.getByRole('dialog',{name:'开单自动审核'})
  await review.click()
  await page.waitForFunction(()=>document.activeElement?.closest('[data-field]')?.dataset.field==='po')
  assert.equal(await dialog.count(),0)
  assert.equal((await api(sales,'workspace/sales-entry')).orders.length,0)
  const firstPo=prefix+'027'
  await po.fill(firstPo)
  await proof.getByText(firstPo,{exact:true}).waitFor()
  await review.click()
  await dialog.waitFor()
  for (const text of ['PMC 中文转译','客户英文转译','金蝶商品编码','交期完整性']) {
    assert.equal(await dialog.getByText(text,{exact:true}).count(),1)
  }
  await page.screenshot({path:path.join(artifacts,'review.png'),animations:'disabled'})
  const [approval]=await Promise.all([
    page.waitForResponse(response=>response.url()===origin+'/api/workspace/sales-entry-approve' && response.request().method()==='POST'),
    dialog.getByRole('button',{name:'审核通过并完成开单',exact:true}).click()
  ])
  assert.equal(approval.status(),200)
  const {row}=await approval.json()
  assert.equal(row.po,firstPo)
  assert.equal(row.reviewedBy,salesName)
  assert.equal(row.total,1504.01)
  assert.equal(row.lineCount,2)
  await download.waitFor()
  assert.equal(await review.count(),0)
  assert.equal(await po.inputValue(),firstPo)
  console.log('PASS 无历史只填年和客户、跨年重取、未填序号阻止审核、手填单号预览与归档、金额按行舍入和单按钮切换')

  const exports=[
    ['PMC 生产单（中文）','生产单',['D001','黑','待复','订单数量','生产数量',manualTerm]],
    ['客户确认单（英文）','客户确认单',['D001','Black','TBC','PCS',sourceTerm]],
    ['金蝶模板','金蝶模板',['CP-AC-SYNWEB-D001-M001-黑-C01',firstPo]]
  ]
  for (const [label,title,values] of exports) {
    await panel.getByRole('tab',{name:label,exact:true}).click()
    if (label==='金蝶模板') {
      assert.equal(await download.count(),2)
      const doonBox=await proof.locator('[data-account="doon"]').boundingBox()
      const moniBox=await proof.locator('[data-account="moni"]').boundingBox()
      assert(doonBox && moniBox && moniBox.y > doonBox.y,'度昂账套与魔你账套应上下排列显示')
      assert((await proof.locator('[data-account="doon"]').innerText()).includes('1224'))
      assert((await proof.locator('[data-account="moni"]').innerText()).includes('1200'))
      const doonCells=await workbook(download.first(),row.po)
      for (const value of values) assert(doonCells.includes(value),label+' 缺少预期合成单元格 '+value)
      continue
    }
    assert.equal(await download.count(),1)
    assert((await download.innerText()).includes(title))
    const cells=await workbook(download,row.po)
    for (const value of values) assert(cells.includes(value),label+' 缺少预期合成单元格 '+value)
  }
  await page.screenshot({path:path.join(artifacts,'approved.png'),fullPage:true})
  await cell(0,'quantity').press('Control+d')
  assert.equal(await cell(1,'quantity').inputValue(),'1200')
  await review.waitFor()
  assert.equal(await download.count(),0)
  await page.keyboard.press('Control+z')
  assert.equal(await cell(1,'quantity').inputValue(),'3')
  await cell(0,'quantity').fill('25')
  assert.equal(await po.isEditable(),false)
  assert.equal(await po.inputValue(),firstPo)
  const saved=await api(sales,'workspace/sales-entry')
  assert.equal(saved.orders.length,1)
  assert.equal(saved.orders[0].total,row.total)
  await page.getByRole('tab',{name:'客户确认单（英文）'}).click()
  await button('上传第 1 行产品图').click()
  await editor.locator('input[type=file]').setInputFiles({name:'example.png',mimeType:'image/png',buffer:await page.screenshot({clip:{x:0,y:0,width:128,height:80}})})
  const image=editor.getByRole('button',{name:'查看第 1 行产品图'})
  await image.click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert(await image.evaluate(el=>document.activeElement===el))
  await panel.getByRole('tab',{name:'PMC 生产单（中文）'}).click()
  const translation=previewCell('P10')
  await editor.getByRole('button',{name:/新增 .*行/}).first().click()
  await panel.getByLabel('手动改译时同步公司词库').check()
  await editPreview(translation,'亮黑')
  await panel.getByText(/译文已记入/).waitFor()
  await cell(0,'drawing').press('Control+z')
  assert.equal(await editor.locator('[data-soe-row]').count(),8)
  assert.equal(await translation.innerText(),'亮黑')
  // P2#5 & P2撤回译文隔离: 手工改译文后改无关字段(图纸号)再撤回，不冲掉独立改译；改P10英文再撤回，译文保留
  await cell(0,'drawing').fill('D001-TEMP')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  assert.equal(await translation.innerText(),'亮黑')
  await cell(0,'P10').fill('Silver')
  assert.notEqual(await translation.innerText(),'亮黑')
  const undoButton=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'撤回',exact:true})
  await undoButton.click()
  assert.equal(await cell(0,'P10').inputValue(),'Black')
  assert.equal(await translation.innerText(),'亮黑')
  await page.keyboard.press('Control+y')
  assert.equal(await cell(0,'P10').inputValue(),'Silver')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'P10').inputValue(),'Black')
  assert.equal(await translation.innerText(),'亮黑')
  await panel.getByLabel('整单备注',{exact:true}).fill('保留普通备注')
  await headerUrgent.check()
  assert.match(await panel.getByLabel('整单备注',{exact:true}).inputValue(),/加急订单/)
  await review.click()
  await dialog.getByRole('button',{name:'审核通过并完成开单'}).click()
  await download.waitFor()
  const latest=await api(sales,'workspace/sales-entry')
  assert.equal(latest.orders[0].version,2)
  assert.equal(latest.orders[0].po,row.po)
  assert.equal(latest.glossary.black,'亮黑')
  const historyTab=count=>panel.getByRole('tab',{name:'历史订单 ('+count+')',exact:true})
  const trashTab=count=>panel.getByRole('tab',{name:'回收站 ('+count+')',exact:true})
  const historyRow=number=>panel.getByRole('row').filter({has:page.getByRole('button',{name:number,exact:true})})
  await historyTab(1).click()
  await trashTab(0).waitFor()
  await page.screenshot({path:path.join(artifacts,'history.png'),animations:'disabled'})
  await button(row.po).click()
  const modal=page.getByRole('dialog')
  await modal.locator('.soe-facts').getByText(/^加急 \d{4}-\d{2}-\d{2}$/).waitFor()
  await modal.locator('.soe-proof tbody [data-field="drawing"]').first().click()
  await modal.locator('.soe-proof tbody [data-field="P38"]').first().click()
  assert.equal(await modal.locator('.soe-proof tbody input,.soe-proof tbody textarea').count(),0)
  assert.equal(await modal.getByText(/未完整记录导出格式/).count(),0)
  await modal.getByRole('button',{name:'v1'}).click()
  await modal.getByRole('button',{name:'v2'}).waitFor()
  await page.waitForFunction(()=>document.querySelector('[role=dialog] h2')?.textContent.includes('v1'))
  const original=await workbook(modal.getByRole('button',{name:'PMC 生产单（中文）'}),row.po)
  assert(original.includes('黑')&&!original.includes('亮黑'))
  await workbook(modal.getByRole('button',{name:'度昂账套金蝶模板'}),row.po)
  await workbook(modal.getByRole('button',{name:'魔你账套金蝶模板'}),row.po)
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  async function voidOrder(number){
    await historyRow(number).getByRole('button',{name:'作废',exact:true}).click()
    await page.getByRole('alertdialog').getByRole('button',{name:'确认作废'}).click()
    await page.getByRole('alertdialog').waitFor({state:'hidden'})
  }
  async function openRestore(order){
    await historyRow(order.po).getByRole('button',{name:'恢复',exact:true}).click()
    await editor.waitFor()
    await waitForPo(order.po)
    assert(await po.isEditable())
    assert.equal(await panel.getByLabel('客户原 PO',{exact:true}).inputValue(),order.customerPo)
    assert.equal(await panel.getByRole('combobox',{name:'订单类别',exact:true}).inputValue(),order.orderType)
    await trashTab(1).waitFor()
    const current=(await api(sales,'workspace/sales-entry')).orders.find(item=>item.id===order.id)
    assert.equal(current.status,'void')
    assert.equal(current.version,order.version)
    assert.equal(current.po,order.po)
  }
  async function submitReview(number){
    await review.click()
    await dialog.getByText(number,{exact:true}).waitFor()
    await dialog.getByRole('button',{name:'审核通过并完成开单'}).click()
  }
  await voidOrder(row.po)
  await historyTab(0).waitFor()
  assert.equal(await historyTab(0).getAttribute('aria-selected'),'true')
  assert.equal(await button(row.po).count(),0)
  assert.equal(await button('恢复').count(),0)
  await trashTab(1).click()
  await button('恢复').waitFor()
  assert.equal(await button('复制翻单').count(),0)
  assert.equal(await button('修订').count(),0)
  await page.screenshot({path:path.join(artifacts,'recycle.png'),animations:'disabled'})
  const params=new URLSearchParams({teamId:row.teamId,customerId:row.customerId,year:row.billDate.slice(0,4),orderType:'样板单'})
  assert.equal((await api(sales,'workspace/sales-entry-number?'+params)).po,prefix+'YB-')
  await button(row.po).click()
  await modal.getByText('此单已作废，保留历史版本供核对。').waitFor()
  await modal.getByRole('button',{name:'v1'}).click()
  await page.waitForFunction(()=>document.querySelector('[role=dialog] h2')?.textContent.includes('v1'))
  assert.deepEqual(await workbook(modal.getByRole('button',{name:'PMC 生产单（中文）'}),row.po),original)
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  await openRestore(latest.orders[0])
  assert(await headerUrgent.isChecked())
  assert.equal(await cell(0,'quantity').inputValue(),'25')
  assert.equal(await image.count(),1)
  await submitReview(row.po)
  await download.waitFor()
  await trashTab(0).waitFor()
  const restored=(await api(sales,'workspace/sales-entry')).orders
  assert.equal(restored.length,1)
  assert.equal(restored[0].id,row.id)
  assert.equal(restored[0].po,row.po)
  assert.equal(restored[0].status,'approved')
  assert.equal(restored[0].version,3)
  await historyTab(1).click()
  await historyRow(row.po).getByRole('button',{name:'作废'}).waitFor()
  console.log('PASS 作废释放序号，回收站可下载旧版，恢复带回最新内容并允许改号，审核后保留原订单 ID 并新增版本')
  await button('复制翻单').click()
  await editor.waitFor()
  assert(!await headerUrgent.isChecked())
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'保留普通备注')
  // P3#8: 全新表格仅一步历史时点击撤回按钮变禁用，焦点留在表格内，紧接着 Ctrl+Y 仍可重做
  const freshUndo=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'撤回',exact:true})
  assert(await freshUndo.isDisabled())
  await cell(0,'model').fill('M001-COPY')
  assert(await freshUndo.isEnabled())
  await freshUndo.click()
  assert(await freshUndo.isDisabled())
  assert.equal(await cell(0,'model').inputValue(),'M001')
  await page.keyboard.press('Control+y')
  assert.equal(await cell(0,'model').inputValue(),'M001-COPY')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'model').inputValue(),'M001')
  await paste(cell(0,'drawing'),'D001\tM001\tAC\tDemo Lens\tC01\tPCS\tBlack\t120\t3.00')
  assert.equal(await cell(0,'quantity').inputValue(),'120')
  assert.equal(await cell(0,'sourcePrice').inputValue(),'3.00')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'sourcePrice').inputValue(),'1.25')
  await waitForPo(prefix+'028')
  assert(await po.isEditable())
  const usedNumberMessage='该生产单号已使用，请返回核对并更换单号。'
  await po.fill(firstPo)
  await submitReview(firstPo)
  await dialog.getByRole('alert').filter({hasText:usedNumberMessage}).waitFor()
  await dialog.getByRole('button',{name:'返回核对'}).click()
  assert.equal((await api(sales,'workspace/sales-entry')).orders.length,1)
  const copiedPo=prefix+'039'
  await po.fill(copiedPo)
  await proof.getByText(copiedPo,{exact:true}).waitFor()
  assert.equal(await panel.getByRole('combobox',{name:'订单类别',exact:true}).inputValue(),'大货单-翻单')
  assert.equal(await image.count(),1)
  await review.click()
  await dialog.getByRole('button',{name:'审核通过并完成开单'}).click()
  await download.waitFor()
  const copy=await api(sales,'workspace/sales-entry')
  assert.equal(copy.orders.length,2)
  assert.equal(copy.orders[0].po,copiedPo)
  assert.equal(copy.orders[0].version,1)
  await checkDraftWithoutCustomerPo(sales,copy.orders[0],prefix)
  await button('继续开单').click()
  await pick('客户',customerCode)
  await pick('订单类别','样板单')
  const samplePrefix=prefix+'YB-'
  await waitForPo(samplePrefix+'040')
  await page.screenshot({path:path.join(artifacts,'suggested-number.png'),animations:'disabled'})
  await pick('订单类别','大货单')
  await waitForPo(prefix+'040')
  await pick('订单类别','样板单')
  await waitForPo(samplePrefix+'040')
  const manualPo=samplePrefix+'006-01'
  await po.fill(manualPo)
  await pick('订单类别','大货单')
  await waitForPo(manualPo)
  await pick('订单类别','样板单-翻单')
  await waitForPo(manualPo)
  await pick('客户',secondCode)
  const otherPrefix=samplePrefix.replace(customerCode,secondCode)
  await waitForPo(otherPrefix)
  await po.fill(otherPrefix+'005')
  await pick('客户',customerCode)
  await waitForPo(samplePrefix+'040')
  console.log('PASS 切换样板与大货时自动预填随类别变化，手填单号保持不变，切换客户按类别重新预填')
  // 同一单据从当前表单、离页备份和 CLI 查看时仍是同一份草稿。
  const draftPo=prefix+'0052'
  await po.fill(draftPo)
  await panel.locator('.soe-groups').getByRole('button',{name:'客款号',exact:true}).click()
  await panel.locator('.soe-groups button').filter({hasText:'P10'}).click()
  await start.click()
  await editor.waitFor()
  await cell(0,'drawing').fill('DRAFT-A1')
  await cell(0,'model').fill('DM-01')
  await cell(0,'color').fill('C99')
  await cell(0,'quantity').fill('10')
  await cell(0,'sourcePrice').fill('5')
  await cell(0,'P10').fill('单绿AB2600T')
  await panel.getByLabel('整单备注',{exact:true}).fill('退出自动暂存备注')
  // 原文和译文均直接显示，点击后才进入编辑。
  assert.equal(await proof.getByRole('textbox',{name:'第 1 行 P10 中文译文'}).count(),0)
  await proof.getByText('单绿AB2600T',{exact:true}).waitFor()
  await panel.getByRole('tab',{name:'客户确认单（英文）'}).click()
  assert.equal(await previewCell('P10').innerText(),'Solid Green AB2600T')
  assert.equal(await previewCell('P10').getByRole('textbox').count(),0)
  await panel.getByRole('tab',{name:'PMC 生产单（中文）'}).click()
  const pageTeam=(await api(sales,'workspace/sales-entry')).customers.find(c=>c.customerCode===customerCode).teamId
  await cell(0,'P10').focus()
  const activeState=await waitForPageState(sales,pageTeam,item=>item.current?.po===draftPo&&item.current.status==='synced'&&
    item.focus?.field==='P10'&&item.focus.row===1)
  const {form}=await readPageState(sales,pageTeam,{pageId:activeState.pageId})
  assert.equal(form.draft.lines[0].drawing,'DRAFT-A1')
  assert.equal(form.draft.lines[0].pFields.P10,'单绿AB2600T')
  assert.equal(form.draft.note.text,'退出自动暂存备注')
  assert(form.remoteId&&form.version>0)
  await cell(0,'P10').blur()
  const draftBox=draftInbox(page),cards=draftCards(page)
  await draftCard(page,draftPo,true)
  await draftBox.locator('header').screenshot({path:path.join(artifacts,'draft-header.png')})
  // 同一表单从浏览器的往返缓存恢复后再次离开，只占用一个草稿位。
  await page.evaluate(()=>{
    for (const type of ['pagehide','pageshow']) window.dispatchEvent(new PageTransitionEvent(type,{persisted:true}))
  })
  const otherNav=page.locator('[data-nav-view]:not([data-nav-view="sales-order-entry"])').first()
  await otherNav.click()
  await page.locator('[data-nav-view="sales-order-entry"][aria-current="page"]').waitFor({state:'detached'})
  await page.locator('[data-nav-view="sales-order-entry"]').first().click()
  const reopened=await waitForPageState(sales,pageTeam,item=>item.pageId!==activeState.pageId&&
    item.drafts.some(d=>d.po===draftPo&&d.remoteId===form.remoteId))
  const local=reopened.drafts.find(d=>d.po===draftPo)
  const personal=await readPageState(sales,pageTeam,{pageId:reopened.pageId,draftId:local.id})
  assert.deepEqual(personal.form.draft,form.draft)
  console.log('PASS 无需手动同步，网页当前表单、焦点、行号、个人草稿箱和整单备注均可按本人权限回读')
  const linked=await draftCard(page,draftPo)
  await linked.getByRole('button',{name:'预览',exact:true}).click()
  const draftPreview=page.getByRole('dialog')
  await draftPreview.getByText(draftPo,{exact:true}).waitFor()
  await draftPreview.getByText('DRAFT-A1',{exact:true}).waitFor()
  await draftPreview.getByText('退出自动暂存备注').waitFor()
  await draftPreview.getByRole('button',{name:'继续填写',exact:true}).click()
  await draftPreview.waitFor({state:'hidden'})
  await draftCard(page,draftPo,true)
  await waitForPo(draftPo)
  assert.equal(await panel.getByRole('combobox',{name:'订单类别',exact:true}).inputValue(),'样板单-翻单')
  assert.equal(await cell(0,'drawing').inputValue(),'DRAFT-A1')
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'退出自动暂存备注')
  // 两个标签页恢复同一份草稿，后退出且未修改的页面不能写回旧版本。
  const stale=await sales.newPage()
  stale.on('pageerror',error=>errors.push(error.message))
  await stale.goto(origin+'/sales-order-entry')
  await continueDraft(stale,draftPo)
  const staleCell=stale.locator('.soe-editor [data-soe-row="0"] [data-field="drawing"] :is(input,textarea)[aria-label]')
  await staleCell.waitFor()
  assert.equal(await staleCell.inputValue(),'DRAFT-A1')
  await cell(0,'drawing').fill('DRAFT-A1-NEW')
  await button('暂存草稿').click()
  await editor.waitFor({state:'detached'})
  await stale.reload()
  await continueDraft(stale,draftPo)
  assert.equal(await staleCell.inputValue(),'DRAFT-A1-NEW')
  await continueDraft(page,draftPo)
  await cell(0,'drawing').fill('DRAFT-A1-LATEST')
  await button('暂存草稿').click()
  await editor.waitFor({state:'detached'})
  await staleCell.fill('DRAFT-STALE')
  await stale.locator('.sales-order-entry').getByRole('button',{name:'暂存草稿',exact:true}).click()
  await stale.getByRole('alert').filter({hasText:'其他页面'}).waitFor()
  assert.equal(await staleCell.inputValue(),'DRAFT-STALE')
  await assertNoDraftCopy(stale)
  await stale.close()
  await draftCard(page,draftPo)
  await assertNoDraftCopy(page)
  await continueDraft(page,draftPo)
  assert.equal(await cell(0,'drawing').inputValue(),'DRAFT-A1-LATEST')
  console.log('PASS 未修改草稿退出不覆盖新版本，过期暂存保留当前表单并提示冲突')
  // 网页已收到填写进度，但焦点仍在表内时先保留输入，离开后自动接收已核实的版本。
  await draftBox.getByText('已保存',{exact:true}).waitFor()
  const matchingDrafts=async()=> (await api(sales,'workspace/sales-entry-drafts')).drafts.filter(row=>row.po===draftPo)
  const [latestDraft]=await matchingDrafts()
  assert.equal(latestDraft.id,form.remoteId)
  const target={id:latestDraft.id,teamId:latestDraft.teamId,version:latestDraft.version}
  const cellsPath='workspace/sales-entry-draft?'+new URLSearchParams({id:target.id,teamId:target.teamId,view:'cells'})
  const webDraft=await api(sales,cellsPath)
  const firstId=webDraft.rowIds[0]
  assert.equal(webDraft.draft.lines[0].drawing,'DRAFT-A1-LATEST')
  assert.deepEqual(webDraft.draft.optionalColumns,['model'])
  assert.equal(webDraft.cellMeta['lines.'+firstId+'.drawing'].origin,'web')
  const patch={...target,operations:[
    {op:'set',sheet:'lines',rowId:firstId,field:'drawing',value:'KEEP-ORIGINAL'},
    {op:'set',sheet:'lines',rowId:firstId,field:'quantity',value:'12',expected:'10'},
    {op:'set',sheet:'lines',rowId:firstId,field:'sku',value:'000CLI-12'},
    {op:'set',sheet:'lines',rowId:firstId,field:'material',value:'GJ-AC'},
    {op:'set',sheet:'lines',rowId:firstId,field:'remark',value:'SYN-CLI'}
  ]}
  const preview=await api(sales,'workspace/sales-entry-draft-edit-preview',patch)
  assert.equal(preview.skipped,1)
  assert.equal(preview.changed,4)
  assert.equal((await api(sales,cellsPath)).version,target.version)
  await cell(0,'drawing').focus()
  const written=await api(sales,'workspace/sales-entry-draft-edit-apply',{...patch,token:randomUUID(),previewHash:preview.previewHash})
  assert.equal(written.version,target.version+1)
  await page.locator('[data-soe-live][data-applied="false"]').waitFor()
  assert(await cell(0,'drawing').evaluate(node=>node===document.activeElement))
  assert.equal(await cell(0,'quantity').inputValue(),'10')
  assert.equal(await cell(0,'sku').count(),0)
  await cell(0,'drawing').blur()
  await checkFillProgress(page,written,1)
  await panel.getByText('CLI 填写完成',{exact:true}).waitFor()
  await draftCard(page,draftPo,true)
  assert.equal(await cell(0,'quantity').inputValue(),'12')
  assert.equal(await cell(0,'sku').inputValue(),'000CLI-12')
  assert.equal(await cell(0,'lensType').getAttribute('placeholder'),'选填')
  assert.equal(await cell(0,'drawing').inputValue(),'DRAFT-A1-LATEST')
  assert.equal(await editor.locator('[data-soe-row="0"] [data-field="remark"] textarea').inputValue(),'SYN-CLI')
  assert.equal((await api(sales,cellsPath)).version,target.version+1)
  await draftBox.scrollIntoViewIfNeeded()
  await page.screenshot({path:path.join(artifacts,'shared-draft.png'),animations:'disabled'})
  await cell(0,'model').fill('DM-HUMAN')
  await cell(0,'model').blur()
  await waitForPageState(sales,pageTeam,p=>p.current?.remoteId===target.id&&
    p.current.version>written.version&&p.current.status==='synced')
  const checked=await api(sales,cellsPath)
  assert.equal(checked.rowIds[0],firstId)
  assert.equal(checked.draft.lines[0].model,'DM-HUMAN')
  assert.deepEqual(checked.draft.optionalColumns,['model','sku'])
  assert.equal(checked.draft.lines[0].sku,'000CLI-12')
  assert.equal(checked.draft.lines[0].lensType,'')
  assert.equal(checked.draft.lines[0].quantity,'12')
  assert.equal(checked.draft.lines[0].remark,'SYN-CLI')
  assert.equal(checked.cellMeta['lines.'+firstId+'.model'].origin,'web')
  assert.equal(checked.cellMeta['lines.'+firstId+'.remark'].origin,'cli')
  assert.deepEqual((await matchingDrafts()).map(row=>row.id),[form.remoteId])
  console.log('PASS 同一份草稿先由人工填写、CLI 补填、人工再修改，保留焦点、原值、行号和各格来源')
  const layoutOnly={...target,version:checked.version,optionalColumns:['model','customerColor','sku'],operations:[]}
  const layoutPlan=await api(sales,'workspace/sales-entry-draft-edit-preview',layoutOnly)
  assert.equal(layoutPlan.changed,0)
  assert.equal(layoutPlan.columnsChanged,true)
  const newLayout=await api(sales,'workspace/sales-entry-draft-edit-apply',{...layoutOnly,token:randomUUID(),previewHash:layoutPlan.previewHash})
  assert.equal(newLayout.version,checked.version+1)
  await cell(0,'customerColor').waitFor()
  assert.equal(await cell(0,'customerColor').inputValue(),'')
  assert.equal(await cell(0,'sku').inputValue(),'000CLI-12')
  // 刚打开的同步草稿没有其他人工编辑。原样确认仍要从服务端撤销待调整状态。
  await button('调整表头').click()
  await waitForPageState(sales,pageTeam,p=>p.current?.remoteId===target.id&&p.current.status==='synced'&&
    p.current.version>newLayout.version&&p.current.choosing?.includes('sku'))
  const stagedLayout=await api(sales,cellsPath)
  assert(stagedLayout.choosing.includes('sku'))
  await start.click()
  await waitForPageState(sales,pageTeam,p=>p.current?.remoteId===target.id&&p.current.status==='synced'&&
    p.current.version>stagedLayout.version&&!p.current.choosing)
  assert.equal((await api(sales,cellsPath)).choosing,undefined)
  await button('调整表头').click()
  const pendingName=panel.locator('.soe-groups').getByRole('button',{name:'客款名',exact:true})
  await pendingName.click()
  await button('暂存草稿').click()
  await pendingName.waitFor({state:'detached'})
  const pendingLayout=await api(sales,cellsPath)
  assert(pendingLayout.choosing.includes('modelName'))
  assert.deepEqual(pendingLayout.draft.optionalColumns,newLayout.optionalColumns)
  await continueDraft(page,draftPo)
  await pendingName.waitFor()
  assert.equal(await pendingName.getAttribute('aria-pressed'),'true')
  await start.click()
  await cell(0,'modelName').waitFor()
  assert.equal(await cell(0,'sku').inputValue(),'000CLI-12')
  console.log('PASS CLI 单独开启空列后网页自动加列，暂存未确认表头后恢复勾选，确认后明细未错位')
  // 本机只保留三份，较早的在线草稿仍可直接预览、恢复和删除。
  await button('暂存草稿').click()
  await page.waitForFunction(()=>document.querySelectorAll('.soe-editor').length===0)
  const otherDrafts=['DRAFT-B2','DRAFT-C3','DRAFT-D4']
  for (const tag of otherDrafts) {
    await pick('客户',customerCode)
    await pick('订单类别','大货单')
    await panel.getByLabel('客户原 PO',{exact:true}).fill(tag)
    await start.click()
    await editor.waitFor()
    await cell(0,'drawing').fill(tag)
    await button('暂存草稿').click()
    await page.waitForFunction(()=>document.querySelectorAll('.soe-editor').length===0)
  }
  await waitForPageState(sales,pageTeam,p=>p.drafts.length===3&&otherDrafts.every(tag=>p.drafts.some(d=>d.customerPo===tag)))
  for(const tag of otherDrafts)await draftCard(page,tag)
  const originalCard=await draftCard(page,draftPo)
  await originalCard.getByRole('button',{name:'预览',exact:true}).click()
  await draftPreview.getByText('DM-HUMAN',{exact:true}).waitFor()
  await draftPreview.getByText('000CLI-12',{exact:true}).waitFor()
  await draftPreview.getByRole('columnheader',{name:'客款名',exact:true}).waitFor()
  await draftPreview.getByRole('columnheader',{name:'客色号',exact:true}).waitFor()
  await draftPreview.getByText('DRAFT-A1-LATEST',{exact:true}).waitFor()
  await draftPreview.getByRole('button',{name:'继续填写',exact:true}).click()
  await draftPreview.waitFor({state:'hidden'})
  const active=await draftCard(page,draftPo,true)
  assert.equal(await cell(0,'remark').inputValue(),'SYN-CLI')
  await active.getByRole('button',{name:/^删除草稿/}).click()
  const remove=page.getByRole('alertdialog')
  await remove.getByRole('button',{name:'删除草稿',exact:true}).click()
  await editor.waitFor({state:'detached'})
  await originalCard.waitFor({state:'detached'})
  assert.deepEqual(await matchingDrafts(),[])
  for(const tag of otherDrafts)await draftCard(page,tag)
  console.log('PASS 三份本机备份之外的同一份草稿仍可预览和继续填写，确认删除后表单关闭且 CLI 不再列出')
  await page.addInitScript(()=>{
    const open=IDBFactory.prototype.open
    IDBFactory.prototype.open=function(name,...args){
      if(name==='doon_sales_entry_drafts')throw new DOMException('storage unavailable','SecurityError')
      return open.call(this,name,...args)
    }
  })
  // 保持工作台可加载，让草稿写入断网，覆盖仅本机三份的轮换和删除。
  // 重载时后台补传可能早于页面级网络拦截器。每次启动脚本前就拦下保存，包括退出时的 keepalive。
  await page.addInitScript(()=>{
    const send=window.fetch
    window.fetch=(input,init)=>{
      const url=new URL(input instanceof Request?input.url:input,location.href)
      if(sessionStorage.getItem('SYN-offline')&&url.pathname==='/api/workspace/sales-entry-draft-save')
        return Promise.reject(new TypeError('Failed to fetch'))
      return send(input,init)
    }
  })
  await page.evaluate(()=>sessionStorage.setItem('SYN-offline','1'))
  await page.reload()
  for(const tag of ['LOCAL-1','LOCAL-2','LOCAL-3','LOCAL-4']){
    await pick('客户',customerCode)
    await pick('订单类别','大货单')
    await po.fill(prefix+'88'+tag.at(-1))
    await panel.getByLabel('客户原 PO',{exact:true}).fill(tag)
    await start.click()
    await cell(0,'drawing').fill(tag)
    if(tag==='LOCAL-1')await draftBox.getByRole('button',{name:'重试',exact:true}).waitFor()
    await button('暂存草稿').click()
    await editor.waitFor({state:'detached'})
  }
  await page.reload()
  const localCards=cards.filter({hasText:'LOCAL-'})
  await localCards.nth(2).waitFor()
  assert.equal(await localCards.count(),3)
  assert.equal(await localCards.filter({hasText:'LOCAL-1'}).count(),0)
  assert(!(await api(sales,'workspace/sales-entry-drafts')).drafts.some(row=>row.customerPo?.startsWith('LOCAL-')))
  for(const [i,tag] of ['LOCAL-4','LOCAL-3','LOCAL-2'].entries()){
    await localCards.nth(i).getByRole('button',{name:'预览',exact:true}).click()
    await draftPreview.getByText(tag,{exact:true}).waitFor()
    await page.keyboard.press('Escape')
    await draftPreview.waitFor({state:'hidden'})
  }
  await localCards.first().getByRole('button',{name:/^删除草稿/}).click()
  await remove.getByRole('button',{name:'删除草稿',exact:true}).click()
  await localCards.nth(2).waitFor({state:'detached'})
  await page.reload()
  await localCards.nth(1).waitFor()
  assert.equal(await localCards.count(),2)
  await continueDraft(page,'LOCAL-3')
  await editor.waitFor()
  await localCards.filter({hasText:'LOCAL-3'}).getByRole('button',{name:/^删除草稿/}).click()
  await remove.getByRole('button',{name:'删除草稿',exact:true}).click()
  await localCards.nth(1).waitFor({state:'detached'})
  assert.equal(await cell(0,'drawing').inputValue(),'LOCAL-3')
  assert(await button('清空当前草稿').isEnabled())
  await button('暂存草稿').click()
  await editor.waitFor({state:'detached'})
  await localCards.nth(1).waitFor()
  await page.evaluate(()=>{
    sessionStorage.removeItem('SYN-offline')
    window.dispatchEvent(new Event('online'))
  })
  await waitForPageState(sales,pageTeam,p=>['LOCAL-2','LOCAL-3'].every(tag=>
    p.drafts.some(d=>d.customerPo===tag&&d.status==='synced')))
  for(const tag of ['LOCAL-2','LOCAL-3'])await draftCard(page,tag)
  assert.equal(await localCards.count(),2)
  console.log('PASS 写入断网且 IndexedDB 不可用时可轮换三份本机备份，恢复连接后草稿箱不重复')
  await pick('客户',customerCode)
  await pick('订单类别','样板单')
  await pick('客户等级','B')
  for(const label of ['客款名','客款号','客色号','SKU'])
    await panel.locator('.soe-groups').getByRole('button',{name:label,exact:true}).click()
  await panel.locator('.soe-groups button').filter({hasText:'P10'}).click()
  await start.click()
  const previewNo=samplePrefix+'991'
  const identifiers=['Aurora Mix','ST-MIX-01','Graphite-X','00082400']
  await paste(cell(0,'drawing'),['D000',...identifiers,'GJ-AC','','C01','PCS','浅玫瑰金','10','2'].join('\t'))
  await paste(cell(2,'drawing'),['D002','Nova','M001','Rose','00082401','AC','Demo Lens','C01','PCS','浅玫瑰金','10','2'].join('\t'))
  for(const invalid of ['C93-YB-006-01','2090-'+customerCode+'-006',otherPrefix+'006',prefix,prefix+'  ',samplePrefix]){
    await po.fill(invalid)
    await review.click()
    await page.waitForFunction(()=>document.activeElement?.closest('[data-field]')?.dataset.field==='po')
    assert.equal(await dialog.count(),0)
  }
  await po.fill(manualPo)
  await review.click()
  await dialog.getByText(manualPo,{exact:true}).waitFor()
  await dialog.getByRole('button',{name:'返回核对'}).click()
  await po.fill(previewNo)
  await proof.getByText(previewNo,{exact:true}).waitFor()
  await proof.getByRole('button',{name:/筛选.*图纸号/}).first().click()
  await page.locator('.excel-sort-row').getByText(/降序/).click()
  assert.equal(await previewCell('drawing').innerText(),'D002')
  await headerUrgent.check()
  await editPreview(previewCell('requestedDelivery'),'2090-01-23')
  assert.equal(await previewCell('requestedDelivery').innerText(),'加急 2090-01-23')
  await editPreview(previewCell('requestedDelivery'),'TBC')
  assert.equal(await previewCell('requestedDelivery').innerText(),'待复')
  await editPreview(previewCell('requestedDelivery'),'')
  await headerUrgent.uncheck()
  await editPreview(previewCell('quantity'),'63')
  assert.equal(await cell(2,'quantity').inputValue(),'63')
  assert.equal(await cell(0,'quantity').inputValue(),'10')
  assert.equal(await previewCell('productionQty').innerText(),'71')
  await editPreview(previewCell('model'),'放弃修改','Escape')
  assert.equal(await cell(2,'model').inputValue(),'M001')
  await editPreview(previewCell('P10'),'半光哑玫瑰金','Tab')
  assert.equal(await cell(2,'P10').inputValue(),'半光哑玫瑰金')
  await undoButton.click()
  assert.equal(await cell(2,'P10').inputValue(),'浅玫瑰金')
  await panel.getByRole('tab',{name:'客户确认单（英文）'}).click()
  const englishPart=drawing=>proof.locator('tbody tr').filter({has:page.getByText(drawing,{exact:true})}).locator('td[data-field="P10"]')
  const englishTerm=englishPart('D002')
  assert.equal(await englishTerm.innerText(),'Light Rose Gold')
  await editPreview(englishTerm,'无效译文','Tab')
  await englishTerm.getByRole('alert').filter({hasText:'请填写英文'}).waitFor()
  assert((await englishTerm.innerText()).includes('Light Rose Gold'))
  assert(await undoButton.isEnabled())
  await editPreview(englishPart('D000'),'另一处无效译文','Tab')
  assert.equal(await proof.getByRole('alert').count(),2)
  await englishPart('D000').click()
  await page.keyboard.press('Escape')
  await englishTerm.click()
  const englishInput=englishTerm.getByRole('textbox',{name:'第 3 行 P10 英文译文'})
  assert.equal(await englishInput.inputValue(),'无效译文')
  await englishInput.fill('Pale Rose Gold')
  await englishInput.press('Enter')
  assert.equal(await englishTerm.innerText(),'Pale Rose Gold')
  assert.equal(await englishPart('D000').innerText(),'Light Rose Gold')
  assert.equal((await api(sales,'workspace/sales-entry')).glossary['pale rose gold'],undefined)
  await panel.getByRole('tab',{name:'金蝶模板'}).click()
  await editPreview(previewCell('price',proof.locator('[data-account="moni"]')),'3.25')
  assert.equal(await cell(0,'sourcePrice').inputValue(),'3.25')
  await panel.getByRole('tab',{name:'客户确认单（英文）'}).click()
  await review.click()
  await dialog.getByText(previewNo,{exact:true}).waitFor()
  await dialog.getByRole('button',{name:'审核通过并完成开单'}).click()
  const previewValues=await workbook(download,previewNo)
  for(const value of [...identifiers,'Light Rose Gold','Pale Rose Gold',63,3.25,32.5])assert(previewValues.includes(value),String(value))
  console.log('PASS 预览排序和空行定位、点击改原文、撤回、单格改译、双账套价格联动与英文确认单导出')
  await historyTab(3).click()
  await voidOrder(copiedPo)
  await historyTab(2).waitFor()
  await historyRow(firstPo).getByRole('button',{name:'复制翻单'}).click()
  await waitForPo(prefix+'992')
  await po.fill(copiedPo)
  await submitReview(copiedPo)
  await download.waitFor()
  await trashTab(1).click()
  await openRestore(copy.orders[0])
  await submitReview(copiedPo)
  await dialog.getByRole('alert').filter({hasText:usedNumberMessage}).waitFor()
  await dialog.getByRole('button',{name:'返回核对'}).click()
  const sameNumber=(await api(sales,'workspace/sales-entry')).orders.filter(order=>order.po===copiedPo)
  assert.equal(sameNumber.length,2)
  assert.equal(sameNumber.find(order=>order.id===copy.orders[0].id)?.status,'void')
  const reuser=sameNumber.find(order=>order.id!==copy.orders[0].id)
  assert.equal(reuser?.status,'approved')
  await po.fill('  '+manualPo+'  ')
  await submitReview(manualPo)
  await download.waitFor()
  const afterRestore=(await api(sales,'workspace/sales-entry')).orders
  assert.equal(afterRestore.length,4)
  assert.deepEqual(afterRestore.find(order=>order.id===reuser.id),reuser)
  const renumbered=afterRestore.find(order=>order.id===copy.orders[0].id)
  assert.equal(renumbered.po,manualPo)
  assert.equal(renumbered.status,'approved')
  assert.equal(renumbered.version,2)
  await trashTab(0).waitFor()
  await historyTab(4).click()
  await historyRow(copiedPo).getByRole('button',{name:'作废'}).waitFor()
  await historyRow(manualPo).getByRole('button',{name:'作废'}).waitFor()
  console.log('PASS 作废单号被复用后仍可进入开单页，审核提示重号，返回改号后恢复成功并保留同号新单')
  const sampleRow=historyRow(previewNo)
  await sampleRow.getByText('样板单',{exact:true}).waitFor()
  const history=panel.getByRole('region',{name:'历史订单列表'})
  const historyTable=history.getByRole('table',{name:'历史订单',exact:true})
  await sampleRow.getByRole('cell',{name:customerCode,exact:true}).waitFor()
  await sampleRow.getByRole('cell',{name:'B',exact:true}).waitFor()
  const historySearch=panel.getByLabel('搜索历史订单',{exact:true})
  for(const id of identifiers){
    await historySearch.fill(id.toLowerCase())
    await historyRow(firstPo).waitFor({state:'hidden'})
    await sampleRow.getByText('样板单',{exact:true}).waitFor()
    assert.equal(await historyTable.locator('tbody:not([data-excel-ui]) tr').count(),1)
  }
  await historySearch.fill('')
  await historyRow(firstPo).waitFor()
  await sampleRow.getByRole('button',{name:'查看详情',exact:true}).click()
  await modal.getByText('查看原始明细和损耗计算依据',{exact:true}).click()
  await modal.locator('details').getByText(/GJ-AC · C01 · — · 10/).waitFor()
  const originals=await modal.locator('details').innerText()
  for(const id of identifiers)assert(originals.includes(id))
  assert.doesNotMatch(await previewCell('P38',modal.locator('.soe-proof')).innerText(),/白片|Demo Lens/)
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  console.log('PASS 混合订单四种客户字段在英文工作簿、历史搜索和详情中保留原文，无镜片挂架未生成白片')
  for(const width of [1920,1280,1024,412,1536]){
    await page.setViewportSize({width,height:1024})
    await page.evaluate(async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
      await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished))
    })
    const layout=await history.evaluate(region=>{
      const {left,right}=region.getBoundingClientRect()
      return {left,right,viewport:innerWidth,page:document.documentElement.scrollWidth,overflow:region.scrollWidth-region.clientWidth}
    })
    assert(layout.left>=-1&&layout.right<=layout.viewport+1&&layout.page<=layout.viewport+1,JSON.stringify(layout))
    assert(layout.overflow<=1,JSON.stringify(layout))
  }
  await historyTable.getByRole('button',{name:'筛选客户',exact:true}).click()
  const customers=page.getByRole('dialog',{name:'筛选客户',exact:true})
  await customers.getByRole('checkbox',{name:customerCode,exact:true}).waitFor()
  assert.deepEqual(await customers.locator('.excel-filter-options label').allTextContents(),[customerCode])
  await page.keyboard.press('Escape')
  await customers.waitFor({state:'hidden'})
  await historyTable.getByRole('button',{name:'筛选等级',exact:true}).click()
  const grades=page.getByRole('dialog',{name:'筛选等级',exact:true})
  await grades.getByRole('checkbox',{name:'AAA',exact:true}).uncheck()
  await grades.getByRole('button',{name:'确定',exact:true}).click()
  await historyRow(firstPo).waitFor({state:'hidden'})
  assert.equal(await historyTable.locator('tbody:not([data-excel-ui]) tr').count(),1)
  await sampleRow.getByRole('button',{name:'查看详情',exact:true}).waitFor()
  await historyTable.getByRole('button',{name:'清除全部筛选'}).click()
  await historyRow(firstPo).waitFor()
  console.log('PASS 历史订单客户和等级分列，同客户可按等级单独筛选，桌面表格和窄屏页面宽度不溢出')
  await sampleRow.getByRole('button',{name:'复制翻单'}).click()
  await waitForPo(samplePrefix+'992')
  assert.deepEqual(await Promise.all(['modelName','model','customerColor','sku'].map(field=>cell(0,field).inputValue())),identifiers)
  assert.equal(await cell(0,'lensType').inputValue(),'')
  assert.equal(await cell(0,'lensType').getAttribute('placeholder'),'选填')
  assert.equal(await panel.getByRole('combobox',{name:'订单类别',exact:true}).inputValue(),'样板单-翻单')
  const caseVariant=prefix+'yb-006-01'
  await po.fill(caseVariant)
  await submitReview(caseVariant)
  await dialog.getByRole('alert').filter({hasText:usedNumberMessage}).waitFor()
  await dialog.getByRole('button',{name:'返回核对'}).click()
  console.log('PASS 校验年份和客户编号，允许手填多段后缀，整号不分大小写查重，样板单可预览、审核、导出和复制翻单续号')
  const pendingNumber=Promise.withResolvers()
  await page.route('**/api/workspace/sales-entry-number?*',async route=>{
    const year=new URL(route.request().url()).searchParams.get('year')
    if(year==='2091'){
      await pendingNumber.promise
      return route.fulfill({status:503,json:{error:'合成查询失败'}})
    }
    return route.fulfill({status:403,json:{error:'客户不在开单授权范围内。'}})
  })
  await bill.fill('2091-01-15')
  await bill.press('Tab')
  try{
    await panel.getByText('正在查询序号…',{exact:true}).waitFor()
    assert.equal(await po.inputValue(),'2091-SYNWEB-YB-')
  }finally{pendingNumber.resolve()}
  await panel.getByText(/查询失败/).waitFor()
  await po.fill('2091-SYNWEB-YB-015')
  await proof.getByText('2091-SYNWEB-YB-015',{exact:true}).waitFor()
  await bill.fill('2092-01-15')
  await page.getByText('客户不在开单授权范围内。',{exact:true}).waitFor()
  assert.equal(await po.count(),0)
  console.log('PASS 样板翻单跨年取号时保留 YB 前缀，查询失败可手填，授权撤销后关闭表单')
  console.log('PASS 图片原件预览、词库改译、保号修订、旧版重导、作废与恢复、翻单可改预填号、样板与大货按客户年度续号')
  await page.unroute('**/api/workspace/sales-entry-number?*')
  const guestCode='SYN-GUEST',customerField=panel.getByRole('combobox',{name:'客户',exact:true})
  const available=await api(sales,'workspace/sales-entry')
  const legacy={...renumbered,id:'SYN-LEGACY',customerId:'manual:'+renumbered.teamId+':'+guestCode,customer:guestCode,po:'2090-SYN-GUEST-001'}
  const legacyVoid={...legacy,id:'SYN-VOID',po:'2090-SYN-GUEST-002',status:'void'}
  const feed={...available,teams:available.teams.map(t=>({...t,manualSalespeople:[salesName]})),orders:[legacy,legacyVoid,...available.orders]}
  await page.route('**/api/workspace/sales-entry',route=>route.fulfill({json:feed}))
  const guestRequests=[]
  page.on('request',request=>{
    const url=new URL(request.url())
    if(url.pathname.endsWith('/sales-entry-number')&&url.searchParams.get('customerId')?.startsWith('manual:'))guestRequests.push(url.pathname)
  })
  await page.reload()
  const unmatched=page.getByText('未找到客户，请先在客户管理中建档。',{exact:true})
  for(const key of ['Tab','Enter']){
    await customerField.fill(guestCode.toLowerCase())
    await unmatched.waitFor()
    if(key==='Tab')await page.screenshot({path:path.join(artifacts,'unmatched-customer.png'),animations:'disabled'})
    await customerField.press(key)
    await bill.focus()
    await unmatched.waitFor({state:'hidden'})
    assert.equal(await customerField.inputValue(),'')
    assert(await po.isDisabled())
  }
  await historyTab(afterRestore.length+1).click()
  const legacyRow=historyRow(legacy.po)
  await legacyRow.getByRole('button',{name:'查看详情',exact:true}).waitFor()
  assert.equal(await legacyRow.getByRole('button',{name:/复制翻单|修订/}).count(),0)
  await legacyRow.getByRole('button',{name:'作废',exact:true}).click()
  const voidWarning=page.getByRole('alertdialog')
  await voidWarning.getByText(/作废后不能恢复/).waitFor()
  await page.keyboard.press('Escape')
  await voidWarning.waitFor({state:'hidden'})
  await trashTab(1).click()
  await historyRow(legacyVoid.po).getByRole('button',{name:'查看详情',exact:true}).waitFor()
  assert.equal(await historyRow(legacyVoid.po).getByRole('button',{name:'恢复',exact:true}).count(),0)
  await panel.getByRole('tab',{name:'新建开单',exact:true}).click()
  await pick('客户','合成开单客户')
  await customerField.fill(guestCode)
  await unmatched.waitFor()
  await customerField.press('Tab')
  await unmatched.waitFor({state:'hidden'})
  assert((await customerField.inputValue()).includes(customerCode))
  await pick('订单类别','大货单')
  await start.click()
  await cell(0,'drawing').fill('SYN-KEEP')
  const stalePo=prefix+'SYN-001'
  await po.fill(stalePo)
  await button('暂存草稿').click()
  const staleDraft=cards.filter({hasText:stalePo})
  await staleDraft.waitFor()
  // 此页已禁用 IndexedDB，用刚保存的合成明细模拟升级前的手填草稿。
  await page.evaluate(({stalePo,legacy})=>{
    const prefix='doon:sales-entry-exit-draft:v2:'
    const saved=Object.keys(localStorage).filter(key=>key.startsWith(prefix))
      .map(key=>JSON.parse(localStorage.getItem(key))).find(item=>item.summary.po===stalePo)
    const {customerId,customer,po}=legacy
    const draft={...saved.draft,order:{...saved.draft.order,customer,po}}
    const item={...saved,draft,id:'SYN-OLD-DRAFT',remote:undefined,customerId,customerName:'',summary:{...saved.summary,customer,po}}
    localStorage.setItem(prefix+saved.scopeKey,JSON.stringify(item))
  },{stalePo,legacy})
  await page.reload()
  await cards.filter({hasText:legacy.po}).getByRole('button',{name:'继续填写',exact:true}).click()
  await panel.getByRole('alert').filter({hasText:'请重新选择客户'}).waitFor()
  assert(await po.isDisabled())
  assert.equal(await customerField.inputValue(),'')
  assert.equal(await cell(0,'drawing').inputValue(),'SYN-KEEP')
  await pick('客户',customerCode)
  assert(await po.isEditable())
  assert((await po.inputValue()).startsWith(prefix))
  assert.equal(await cell(0,'drawing').inputValue(),'SYN-KEEP')
  await button('暂存草稿').click()
  await editor.waitFor({state:'detached'})
  const updatedCode='SYNUPDATED',updatedPrefix=prefix.replace(customerCode,updatedCode)
  feed.customers=available.customers.map(c=>c.customerCode===customerCode?{...c,customerCode:updatedCode}:c)
  await page.reload()
  await staleDraft.getByRole('button',{name:'继续填写',exact:true}).click()
  await panel.getByRole('alert').filter({hasText:'请重新选择客户'}).waitFor()
  assert(await po.isDisabled())
  assert.equal(await customerField.inputValue(),'')
  await page.route('**/api/workspace/sales-entry-number?*',route=>route.fulfill({json:{po:updatedPrefix}}),{times:1})
  await pick('客户',updatedCode)
  await waitForPo(updatedPrefix)
  assert(await po.isEditable())
  assert.equal(await panel.getByRole('alert').filter({hasText:'请重新选择客户'}).count(),0)
  feed.customers=[]
  await page.reload()
  await panel.getByText(/暂无可选客户.*客户管理/).waitFor()
  assert(await customerField.isDisabled())
  assert(await po.isDisabled())
  assert.deepEqual(guestRequests,[])
  assert.deepEqual((await api(sales,'workspace/sales-entry')).orders,afterRestore)
  console.log('PASS 开单仅选择已建档客户，旧手填单限制操作，客户编号变更后草稿须重选，无客户提示建档')
  assert.deepEqual(errors,[])
  console.log('PASS 三张工作簿可读且内容匹配，编辑后须重新审核，已归档金额未被草稿修改')
  console.log('合成浏览器验收目录',artifacts)
} catch (error) {
  if (page) await page.screenshot({path:path.join(artifacts,'failure.png'),fullPage:true}).catch(()=>{})
  console.error('合成浏览器验收失败目录',artifacts)
  throw error
} finally {
  if (browser) await browser.close()
  if (server && server.exitCode===null) server.kill()
  await stopped
  assert(path.dirname(dir)===artifacts && path.dirname(artifacts)===output)
  await fs.rm(dir,{recursive:true,force:true,maxRetries:3})
}
