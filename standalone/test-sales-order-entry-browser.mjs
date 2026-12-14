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

async function pick(label,text) {
  const input=page.getByRole('combobox',{name:label,exact:true})
  await input.fill(text)
  await page.getByRole('option').filter({hasText:text}).first().waitFor()
  await input.press('Enter')
}

async function pasteInPlace(input,text) {
  return input.evaluate((node,value)=>{
    const data=new DataTransfer()
    data.setData('text/plain',value)
    const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})
    node.dispatchEvent(event)
    return event.defaultPrevented
  },text)
}

async function paste(input,text) {
  await input.click()
  await pasteInPlace(input,text)
}

async function workbook(button,po) {
  const [download]=await Promise.all([page.waitForEvent('download'),button.click()])
  assert(download.suggestedFilename().includes(po))
  assert.match(download.suggestedFilename(),/\.xlsx$/)
  assert.equal(await download.failure(),null)
  const data=XLSX.read(await fs.readFile(await download.path()),{type:'buffer'})
  assert.equal(data.SheetNames.length,1)
  const sheet=data.Sheets[data.SheetNames[0]]
  if(download.suggestedFilename().includes('金蝶')){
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
  page=await sales.newPage()
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin+'/sales-order-entry')
  const panel=page.locator('.sales-order-entry.soe-page')
  const button=name=>panel.getByRole('button',{name,exact:true})
  const start=button('开始填表'),editor=panel.locator('.soe-editor'),proof=panel.locator('.soe-proof')
  const review=button('一键审核'),download=panel.getByRole('button',{name:/^下载.*\.xlsx/})
  const cell=(row,field)=>editor.locator('[data-soe-row="'+row+'"] [data-field="'+field+'"] input[aria-label]')
  await start.waitFor()
  await page.locator('[data-nav-view="sales-order-entry"][aria-current="page"]').first().waitFor()
  assert(await start.isDisabled())
  assert.equal(await editor.count(),0)
  assert.equal(await proof.count(),0)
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
  await panel.getByText('请在末尾补填序号',{exact:true}).waitFor()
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
  await panel.locator('.soe-groups button').filter({hasText:'P10'}).click()
  assert.equal(await editor.count(),0)
  assert.equal(await proof.count(),0)
  await start.click()
  await editor.waitFor()
  await proof.waitFor()
  // 订单抬头勾选加急自动在整单备注附加带日期的加急说明，取消加急后自动移除
  const headerUrgent=panel.locator('.soe-fields [data-field="deliveryDate"]').getByLabel('加急',{exact:true})
  await headerUrgent.check()
  assert(await requested.locator('input').isDisabled())
  assert.match(await panel.getByLabel('整单备注',{exact:true}).inputValue(),/^加急订单（\d{4}-\d{2}-\d{2}）$/)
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
  assert(await lineDate.locator('input').isDisabled())
  assert(await lineDate.locator('button').isDisabled())
  await urgent.uncheck()
  await openDate('requestedDelivery')
  await calendar.getByRole('button',{name:'清空'}).click()
  assert.equal(await lineDate.locator('input').inputValue(),'')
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
  const source=cell(1,'model'),fillDown=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'向下填充',exact:true})
  const handle=editor.locator('[data-soe-row="1"] [data-field="model"] .soe-fill-handle')
  const checkModels=async (third,fifth)=>assert.deepEqual(
    await editor.locator('[data-soe-row] [data-field="model"] input[aria-label]').evaluateAll(nodes=>nodes.map(node=>node.value)),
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
    await editor.locator('[data-soe-row] [data-field="color"] input[aria-label]').evaluateAll(nodes=>nodes.slice(0,5).map(n=>n.value)),
    ['C1','C2','C3','C4','C5']
  )
  await page.keyboard.press('Control+z')
  await cell(0,'color').fill('C1')
  await cell(1,'color').fill('C2')
  await cell(0,'color').click()
  await cell(4,'color').click({modifiers:['Shift']})
  await page.keyboard.press('Control+d')
  assert.deepEqual(
    await editor.locator('[data-soe-row] [data-field="color"] input[aria-label]').evaluateAll(nodes=>nodes.slice(0,5).map(n=>n.value)),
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
  const copied=await cell(0,'drawing').evaluate(node=>{
    const data=new DataTransfer()
    node.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}))
    return data.getData('text/plain')
  })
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
    ['PMC 生产单（中文）','生产单',['D001','黑','待复','订单数量','生产数量']],
    ['客户确认单（英文）','客户确认单',['D001','Black','TBC','PCS']],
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
  const translation=proof.getByRole('textbox',{name:'第 1 行 P10 中文译文'})
  await translation.fill('亮黑')
  await translation.press('Enter')
  await panel.getByText(/译文已记入/).waitFor()
  // P2#5 & P2撤回译文隔离: 手工改译文后改无关字段(图纸号)再撤回，不冲掉独立改译；改P10英文再撤回，译文保留
  await cell(0,'drawing').fill('D001-TEMP')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'drawing').inputValue(),'D001')
  assert.equal(await translation.inputValue(),'亮黑')
  await cell(0,'P10').fill('Silver')
  assert.notEqual(await translation.inputValue(),'亮黑')
  const undoButton=editor.locator('.soe-grid-toolbar').getByRole('button',{name:'撤回',exact:true})
  await undoButton.click()
  assert.equal(await cell(0,'P10').inputValue(),'Black')
  assert.equal(await translation.inputValue(),'亮黑')
  await page.keyboard.press('Control+y')
  assert.equal(await cell(0,'P10').inputValue(),'Silver')
  await page.keyboard.press('Control+z')
  assert.equal(await cell(0,'P10').inputValue(),'Black')
  assert.equal(await translation.inputValue(),'亮黑')
  await review.click()
  await dialog.getByRole('button',{name:'审核通过并完成开单'}).click()
  await download.waitFor()
  const latest=await api(sales,'workspace/sales-entry')
  assert.equal(latest.orders[0].version,2)
  assert.equal(latest.orders[0].po,row.po)
  assert.equal(latest.glossary.black,'亮黑')
  await panel.getByRole('tab',{name:'历史订单 (1)'}).click()
  await page.screenshot({path:path.join(artifacts,'history.png'),animations:'disabled'})
  await button(row.po).click()
  const modal=page.getByRole('dialog')
  await modal.getByRole('button',{name:'v1'}).click()
  await modal.getByRole('button',{name:'v2'}).waitFor()
  await page.waitForFunction(()=>document.querySelector('[role=dialog] h2')?.textContent.includes('v1'))
  const original=await workbook(modal.getByRole('button',{name:'PMC 生产单（中文）'}),row.po)
  assert(original.includes('黑')&&!original.includes('亮黑'))
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  for(const verb of ['作废','恢复']){
    await button(verb).click()
    await modal.getByRole('button',{name:'确认'+verb}).click()
    await modal.waitFor({state:'hidden'})
  }
  await button('复制翻单').click()
  await editor.waitFor()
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
  await waitForPo(prefix+'028')
  assert(await po.isEditable())
  await po.fill(firstPo)
  await review.click()
  await dialog.getByRole('button',{name:'审核通过并完成开单'}).click()
  await dialog.getByRole('alert').filter({hasText:'序号已使用'}).waitFor()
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
  await button('继续开单').click()
  await pick('客户',customerCode)
  await pick('订单类别','样板单')
  await waitForPo(prefix+'040')
  await page.screenshot({path:path.join(artifacts,'suggested-number.png'),animations:'disabled'})
  await po.fill(prefix+'051')
  await pick('客户',secondCode)
  const otherPrefix=prefix.replace(customerCode,secondCode)
  await waitForPo(otherPrefix)
  await po.fill(otherPrefix+'005')
  await pick('客户',customerCode)
  await waitForPo(prefix+'040')
  console.log('PASS 重号提示后可返回改号，切换客户会清除原客户的手填号并重新查询')
  // 草稿区：填表到一半直接切走自动存草稿 -> 返回顶部可见可预览可继续编辑 -> 最多保留 3 份 -> 可删除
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
  // 验证直接填中文时：默认 PMC 单直接只读显示中文（不提供中译中改译框防污染词库），切到客户英文单自动译成英文且可改英文译文
  assert.equal(await proof.getByRole('textbox',{name:'第 1 行 P10 中文译文'}).count(),0)
  await proof.getByText('单绿AB2600T',{exact:true}).waitFor()
  await panel.getByRole('tab',{name:'客户确认单（英文）'}).click()
  assert.equal(await proof.getByRole('textbox',{name:'第 1 行 P10 英文译文'}).inputValue(),'Solid Green AB2600T')
  await panel.getByRole('tab',{name:'PMC 生产单（中文）'}).click()
  const otherNav=page.locator('[data-nav-view]:not([data-nav-view="sales-order-entry"])').first()
  await otherNav.click()
  await page.locator('[data-nav-view="sales-order-entry"][aria-current="page"]').waitFor({state:'detached'})
  await page.locator('[data-nav-view="sales-order-entry"]').first().click()
  const draftBox=panel.locator('section.soe-drafts')
  await draftBox.waitFor()
  assert.equal(await draftBox.locator('.soe-draft-card').count(),1)
  assert((await draftBox.textContent()).includes('1 / 3'))
  await draftBox.getByRole('button',{name:'预览',exact:true}).first().click()
  const draftPreview=page.getByRole('dialog')
  await draftPreview.getByText('DRAFT-A1',{exact:true}).waitFor()
  await draftPreview.getByText('退出自动暂存备注').waitFor()
  await draftPreview.getByRole('button',{name:'继续编辑此草稿',exact:true}).click()
  await draftPreview.waitFor({state:'hidden'})
  assert.equal(await cell(0,'drawing').inputValue(),'DRAFT-A1')
  assert.equal(await panel.getByLabel('整单备注',{exact:true}).inputValue(),'退出自动暂存备注')
  // 手动暂存后自动清空当前表单，无需手动清空即可连续开第 2、3、4 份草稿，最多只保留 3 份
  await button('暂存草稿').click()
  await page.waitForFunction(()=>document.querySelectorAll('.soe-editor').length===0)
  for (const tag of ['DRAFT-B2','DRAFT-C3','DRAFT-D4']) {
    await pick('客户',customerCode)
    await pick('订单类别','大货单')
    await start.click()
    await editor.waitFor()
    await cell(0,'drawing').fill(tag)
    await button('暂存草稿').click()
    await page.waitForFunction(()=>document.querySelectorAll('.soe-editor').length===0)
  }
  assert.equal(await draftBox.locator('.soe-draft-card').count(),3)
  assert((await draftBox.textContent()).includes('3 / 3'))
  // 删除其中一份草稿
  await draftBox.locator('.soe-draft-card').first().getByRole('button',{name:/^删除草稿/}).click()
  await page.waitForFunction(()=>document.querySelectorAll('section.soe-drafts .soe-draft-card').length===2)
  console.log('PASS 草稿箱退出自动保存、顶部预览、继续编辑、最多 3 份上限淘汰及手动删除均正常')
  console.log('PASS 图片原件预览、词库改译、保号修订、旧版重导、作废与恢复、翻单可改预填号、样板与大货按客户年度续号')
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
