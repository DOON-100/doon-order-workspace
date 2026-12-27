import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {strFromU8,unzipSync} from 'fflate'
import * as XLSX from 'xlsx'

const output = await build({
  stdin:{contents:[...['entry','glossary','translate','workbooks'].map(name=>`export * from './lib/sales-order-${name}'`),
    "export * from './app/sales-order-entry-lines'"].join('\n'),resolveDir:process.cwd()},
  bundle:true,platform:'browser',format:'esm',write:false
})
const sales = await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].contents).toString('base64'))
const {
  newOrder,newLine,analyze,currentSalesFormatVersion,formatUrgentNoteLine,isBlankLine,lineAmount,lensTypeFor,normalizeLens,normalizeMoney,normalizeUnit,parseMaterial,
  transactionTypes,doonUnitPrice,calcProductionQty,kingdeeDeliveryDate,buildSalesOrderPreview,buildSalesOrderXlsx,baseGlossary,pOptions,
  translate,translateOrderNoteForEnglish,translateToEnglish,preservesCodes,validZhTranslation,validEnTranslation,zhKey,glossaryCsv,parseGlossaryCsv
} = sales

assert.equal(newOrder().styleCode,'CP')
assert.equal(newOrder().transactionType,'赊销')
assert.deepEqual(transactionTypes,['赊销','现销'])
assert.equal(doonUnitPrice(12.50),77.875)
assert.equal(doonUnitPrice(1.335),8.3171)
assert.equal(doonUnitPrice(1.334999),8.317)
assert.equal(doonUnitPrice(0),0)
assert.equal(doonUnitPrice(null),null)
assert.equal(newOrder().customerGrade,'AAA')
assert.equal(newOrder().qualityGrade,'3Q')

{
  const account={id:'customer-a',teamId:'team-a',customerCode:'C93'}
  const legacy=sales.manualCustomerId(account.teamId,'C94')
  const data={teams:[{id:account.teamId,manualSalespeople:['A']}],customers:[account]}
  assert.equal(sales.salesEntryCustomer(data,account.id),account)
  for(const id of ['',account.customerCode,'unknown',legacy])assert.equal(sales.salesEntryCustomer(data,id),undefined)
  assert.equal(sales.salesEntryCustomer({customers:[{...account,id:legacy}]},legacy),undefined)
  assert.equal(sales.salesEntryCustomer({customers:[{...account,customerCode:' '}]},account.id),undefined)
}

const base=sales.salesPoPrefix('2026','C93')
assert.equal(base,'2026-C93-')
for (const type of ['样板单','样板单-翻单']) assert.equal(sales.salesPoPrefix('2026','C93',type),base+'YB-')
for (const type of ['大货单','大货单-翻单']) assert.equal(sales.salesPoPrefix('2026','C93',type),base)
for (const po of ['',base,base+'  ',base+'YB-','2025-C93-007','2026-C931-01','C93-YB-006-01'])
  assert.ok(sales.salesPoIssue(po,base))
for (const suffix of ['YB-006-01','006-01','007A','样板 / 补件','A-0'])
  assert.equal(sales.salesPoIssue(base+suffix,base),'')

// 增删行和粘贴扩行时，译文必须跟随原行，不能从旧快照覆盖后来修改的其他格。
{
  const line = text=>({...newLine(),pFields:{P10:text,P15:'白'}})
  const original = {lines:[line('Black'),line('Sun Lens')],pColumns:['P10','P15'],zhOverrides:{'0:P10':'亮黑'}}
  const added = sales.changeSalesLines(original,[...original.lines,newLine()])
  added.zhOverrides['1:P10']='太阳镜片'
  added.enOverrides={'1:P15':'Pure White'}
  const undone = sales.changeSalesLines(added,original.lines,original)
  assert.deepEqual(undone.zhOverrides,{'0:P10':'亮黑','1:P10':'太阳镜片'})
  assert.deepEqual(undone.enOverrides,{'1:P15':'Pure White'})
  const removed = sales.changeSalesLines(undone,[undone.lines[1]])
  assert.deepEqual(removed.zhOverrides,{'0:P10':'太阳镜片'})
  removed.zhOverrides['0:P10']='太阳眼镜片'
  const restored = sales.changeSalesLines(removed,undone.lines,undone)
  assert.deepEqual(restored.zhOverrides,{'0:P10':'亮黑','1:P10':'太阳眼镜片'})
  const expanded = sales.changeSalesLines(restored,[restored.lines[0],{...restored.lines[1],quantity:'10'},line('Blue')])
  assert.deepEqual(expanded.zhOverrides,restored.zhOverrides)
  assert.deepEqual(expanded.enOverrides,restored.enOverrides)
}
{
  const optical={...newLine(),lensType:'optical'},sun={...newLine(),lensType:'sun'}
  const draft={lines:[optical,sun],pColumns:['P38','P39'],zhOverrides:{'0:P38':'透明白片','1:P39':'有色太阳片'}}
  const edited=sales.changeSalesLines(draft,[{...optical,quantity:'24'},sun])
  assert.deepEqual(edited.zhOverrides,draft.zhOverrides)
  const switched=sales.changeSalesLines(edited,[{...edited.lines[0],lensType:'sun',pFields:{P39:'浅啡'}},sun])
  const switchedBack=sales.changeSalesLines(switched,[{...switched.lines[0],lensType:'optical'},sun])
  assert.deepEqual(switchedBack.zhOverrides,draft.zhOverrides)
  assert.deepEqual(switchedBack.lines[0].pFields,{P39:'浅啡'})
  assert.deepEqual(sales.changeSalesLines(edited,[sun]).zhOverrides,{'0:P39':'有色太阳片'})
  const replaced=sales.changeSalesLines(edited,[{...optical,pFields:{P38:'Blue'}},sun])
  assert.deepEqual(replaced.zhOverrides,{'1:P39':'有色太阳片'})
  assert.deepEqual(sales.changeSalesLines(replaced,edited.lines,edited).zhOverrides,draft.zhOverrides)
}
assert.equal(Object.keys(baseGlossary).length,147)
assert.deepEqual(Object.keys(baseGlossary).filter(key=>baseGlossary[key]==='待复'),['tbc'])
assert.equal(translate('TBD').value,'待复')
assert.equal(translate('Black TBD').value,'黑待复')
assert.equal(translate('Black TBD',{black:'黑',tbc:'待复',tbd:'另定'}).value,'黑另定')
assert.deepEqual(new Set(pOptions.map(p=>p.code)),new Set(Array.from({length:67},(_,i)=>'P'+(i+1))))
assert.deepEqual(parseMaterial('Ti/Sun'),{material:'TI',lensType:'sun'})
assert.equal(parseMaterial('胶架（板料）').material,'AC')
assert.equal(normalizeLens('Demo Lens'),'optical')
assert.equal(normalizeLens('太阳片'),'sun')
assert.equal(normalizeUnit('PCS'),'副')
assert.equal(normalizeUnit('PRS'),'对')
assert.equal(normalizeUnit('SET'),'套')
assert.equal(normalizeMoney('US$1,020.40'),'1020.40')
assert.equal(normalizeMoney('1,2'),'1,2')
assert.equal(lensTypeFor({...newLine(),pFields:{P38:'Demo Lens'}},['P38']),'optical')
assert.ok(isBlankLine(newLine()))
assert.ok(!isBlankLine({...newLine(),pFields:{P1:'TBC'}}))
assert.ok(!isBlankLine({...newLine(),remark:'合成备注'}))
assert.equal(lineAmount({quantity:'1',sourcePrice:'1.005'}),1.01)
assert.equal(lineAmount({quantity:'0.25',sourcePrice:'0.02'}),null)
assert.equal(lineAmount({quantity:'3',sourcePrice:'1.335'}),4.01)
assert.equal(lineAmount({quantity:'3',sourcePrice:'0'}),0)
for (const price of ['', '5e2', '-1', '1.0000001']) assert.equal(lineAmount({quantity:'1',sourcePrice:price}),null)
for (const [qty,expected] of [[1,6],[50,55],[51,59],[100,108],[101,111],[200,210],[201,212],[300,315],
  [301,314],[500,520],[501,517],[1000,1030],[1001,1022],[2000,2040],[2001,2022],[3000,3030],[3001,3026],[4499,4535],[4500,4527],[4501,4529]]) {
  assert.equal(calcProductionQty('大货单',qty).productionQty,expected)
}
for (const qty of [1,2,3,4]) assert.equal(calcProductionQty('样板单-翻单',qty).productionQty,5)
assert.equal(calcProductionQty('样板单',5).productionQty,10)
assert.equal(calcProductionQty('样板单',1.5).productionQty,null)
for (const due of ['','TBC','待复','2027-02-01']) assert.equal(kingdeeDeliveryDate('2026-01-01',due,false),'2026-04-16')
assert.equal(kingdeeDeliveryDate('2026-01-01','2026-02-12',false),'2026-02-12')
assert.equal(kingdeeDeliveryDate('2026-01-01','',true,'2028-02-19'),'2028-02-29')

const codes = 'L-9000A ZC3032S AB456 JP-000249 G016 IP AR 1.5mm'
assert.deepEqual(translate('Shiny Black '+codes),{value:'光黑 '+codes,unknown:false})
assert.equal(translate('Semi-matt rose gold').value,'半光哑玫瑰金')
assert.equal(translate('SEMI-MATT ROSE GOLD').value,'半光哑玫瑰金')
assert.equal(translate('Light   gold brushed').value,'扫浅金')
assert.equal(translate('Demo Lens').value,'白片')
assert.equal(translate('Sun Lens',{}).value,'太阳片')
assert.equal(translate('待复').value,'待复')
assert.equal(translate('TBC').unknown,false)
assert.equal(translate('unknown finish').unknown,true)
assert.equal(translate('Unknown Finish',{'unknown finish':'合成译文'}).value,'合成译文')
assert.equal(translate('black',{}).unknown,true)
assert.deepEqual(translateToEnglish('光黑 '+codes),{value:'Shiny Black '+codes,unknown:false})
assert.deepEqual(translateToEnglish('单绿AB2600T'),{value:'Solid Green AB2600T',unknown:false})
assert.equal(translateToEnglish('半光哑玫瑰金').value,'Semi-Matt Rose Gold')
assert.equal(translateToEnglish('白片').value,'Demo Lens')
assert.equal(translateToEnglish('太阳片',{}).value,'Sun Lens')
assert.equal(translateToEnglish('待复').value,'TBC')
for (const zh of new Set(Object.values(baseGlossary))) {
  const {value,unknown}=translateToEnglish(zh)
  assert.equal(unknown,false,zh)
  assert.deepEqual(translate(value),{value:zh,unknown:false},zh+' → '+value)
}
assert.deepEqual(translateToEnglish('光黑 IP AR L-9000A'),{value:'Shiny Black IP AR L-9000A',unknown:false})
assert.deepEqual(translateToEnglish('Shiny Black L-9000A'),{value:'Shiny Black L-9000A',unknown:false})
assert.equal(translateToEnglish('未知特殊工艺').unknown,true)
assert.equal(translateToEnglish('合成译文',{'custom finish':'合成译文'}).value,'Custom Finish')
assert.equal(translateToEnglish('单绿',{...baseGlossary,'deep solid green':'单绿'}).value,'Deep Solid Green')
assert.equal(validZhTranslation('Black','黑色'),true)
assert.equal(validZhTranslation('Black','Black'),false)
assert.equal(validZhTranslation('Shiny Black L-9000A','光黑'),false)
assert.equal(validZhTranslation('Shiny Silver PVD SYN-202','亮银 PVD SYN-202'),true)
assert.equal(validZhTranslation('Tint Green PA-123','绿色 TINT PA-123'),true)
assert.equal(validZhTranslation('Shiny Silver PVD SYN-202','亮银 PVD SYN-203'),false)
assert.equal(validZhTranslation('Shiny Silver PVD SYN-202','亮银 PVD'),false)
assert.equal(validZhTranslation('Shiny Silver PVD SYN-202','亮银 OTHER SYN-202'),false)
assert.equal(validZhTranslation('Shiny Silver PVD SYN-202','亮银 SYN-202'),true)
assert.equal(translate('Shiny Silver PVD SYN-202').unknown,true)
assert.equal(validEnTranslation('单绿AB2600T','Solid Green AB2600T'),true)
assert.equal(validEnTranslation('单绿AB2600T','单绿AB2600T'),false)
assert.equal(validEnTranslation('单绿AB2600T','Solid Green'),false)
assert.ok(!preservesCodes(codes,codes.replace('G016','G015')))
assert.ok(!preservesCodes('Shiny Black IP','光黑'))
const dict = {...baseGlossary,'test, "quote"':'合成，"双引号"\n换行','=literal':'=等号'}
assert.equal(glossaryCsv(dict).charCodeAt(0),0xfeff)
assert.match(glossaryCsv(dict),/"Light Rose Gold","浅玫瑰金","内置"/)
assert.match(glossaryCsv(dict),/"TBC","待复","内置"/)
assert.match(glossaryCsv({'uv semi-matt blue':'UV 半哑蓝'}),/"UV Semi-Matt Blue","UV 半哑蓝","自定义"/)
assert.match(glossaryCsv({'black/rose gold (matt)':'黑色/玫瑰金（哑光）'}),/"Black\/Rose Gold \(Matt\)"/)
assert.deepEqual(parseGlossaryCsv(glossaryCsv(dict)),dict)
assert.deepEqual(parseGlossaryCsv('en\tzh\n SAMPLE   text \t测试项'),{'sample text':'测试项'})

const draft = {
  order:{...newOrder(),po:'TEST-001',customer:'TEST',customerPo:'SYNTHETIC',salesperson:'合成业务员',
    orderType:'样板单',billDate:'2026-01-01',deliveryDate:'待复',reviewedAt:'2026-01-03T18:00:00.000Z',formatVersion:currentSalesFormatVersion},
  lines:Array.from({length:8},()=>newLine()),pColumns:['P10','P67','P15','P56'],zhOverrides:{},layoutReady:true
}
assert.equal(analyze(draft).issues[0].field,'items')
const first = draft.lines[2] = {...newLine(),drawing:'T1',model:'M2',material:'AC',color:'B1',
  lensType:'optical',pFields:{P10:'Black',P15:'待复',P67:'Horn'},quantity:'3',sourcePrice:'34.90'}
const second = draft.lines[5] = {...first,color:'B2',lensType:'sun',pFields:{P56:'Light Gold'},
  quantity:'51',sourcePrice:'1.005',urgent:true,unit:'对'}
const report = analyze(draft)
assert.deepEqual(report.issues,[])
{
  const ids={modelName:'Aurora 系列',model:'00M-1',customerColor:'00bLk',sku:'00000123'}
  const fields=Object.keys(ids)
  const clips=['GJ','GJ-AC','GJ-TI','GJ-AC+TI']
  assert.equal(currentSalesFormatVersion,4)
  assert.deepEqual(sales.optionalColumnFields,fields)
  assert.deepEqual(sales.optionalLensMaterials,clips)
  assert.deepEqual(sales.selectedOptionalColumns({}),['model'])
  assert.deepEqual(sales.selectedOptionalColumns({optionalColumns:[]}),[])
  const clip={...first,model:'',material:'GJ',lensType:'',pFields:{}}
  const sample={...draft,optionalColumns:[],lines:[clip],pColumns:[]}
  const kdCode=buildSalesOrderPreview(sample,'kingdee').rows[0][7]
  for(let mask=0;mask<16;mask++){
    const selected=fields.filter((_,i)=>mask&(1<<i))
    const line={...clip,...Object.fromEntries(selected.map(k=>[k,ids[k]]))}
    const form={...sample,optionalColumns:selected.toReversed(),lines:[line]}
    const result=analyze(form)
    assert.deepEqual(result.issues,[])
    assert.deepEqual(result.optionalColumns,selected)
    assert.deepEqual(result.pColumns,[])
    for(const kind of ['pmc','customer']){
      const {columns,rows}=buildSalesOrderPreview(form,kind)
      const keys=columns.map(c=>c.key)
      assert.deepEqual(keys.filter(k=>fields.includes(k)),selected)
      assert.deepEqual(keys.slice(2,2+selected.length),selected)
      assert(!keys.includes('P38')&&!keys.includes('P39'))
      const {bytes}=buildSalesOrderXlsx(form,kind,baseGlossary,'合成审核')
      const files=unzipSync(bytes)
      const lastColumn=XLSX.utils.encode_col(columns.length-(kind==='pmc'?2:1))
      assert.ok(strFromU8(files['xl/workbook.xml']).includes('!$A$1:$'+lastColumn+'$11<'))
      assert.match(strFromU8(files['xl/worksheets/sheet1.xml']),/fitToWidth="1"/)
      const book=XLSX.read(bytes,{type:'array'}),sheet=book.Sheets[book.SheetNames[0]]
      for(const key of selected){
        const c=keys.indexOf(key)
        const cell=sheet[XLSX.utils.encode_cell({r:6,c})]
        assert.equal(rows[0][c],ids[key])
        assert.equal(cell.t,'s')
        assert.equal(cell.v,ids[key])
        assert.equal(cell.f,undefined)
      }
      assert.equal(sheet[XLSX.utils.encode_cell({r:7,c:keys.indexOf('quantity')})].v,3)
    }
    for(const account of ['doon','moni']){
      const kd=buildSalesOrderPreview(form,'kingdee',baseGlossary,result,account)
      assert.equal(kd.columns.length,15)
      assert.equal(kd.rows[0][7],selected.includes('model')?kdCode.replace('T1-','T1-00M-1-'):kdCode)
    }
  }
  for(const key of fields){
    assert.equal(isBlankLine({...newLine(),[key]:ids[key]}),false)
    assert.equal(analyze({...sample,lines:[{...clip,[key]:ids[key]}]}).issues[0].field,'layout')
    const empty={...sample,optionalColumns:[key]}
    assert(!buildSalesOrderPreview(empty,'pmc').columns.some(c=>c.key===key))
  }
  for(const {value:material} of sales.materials){
    const result=analyze({...sample,lines:[{...clip,material}]})
    assert.deepEqual(result.issues.map(x=>x.field),clips.includes(material)?[]:['lensType'])
  }
  const mixed={...sample,lines:[clip,{...clip,material:'TI',lensType:'sun'},
    {...clip,material:'GJ-TI',lensType:'optical'},{...clip,material:'GJ-AC',pFields:{P40:'Green',P58:'Grey'}}],pColumns:['P40','P58']}
  const check=analyze(mixed)
  assert.deepEqual(check.issues,[])
  assert.deepEqual(check.resolved.map(row=>row.lensType),['','sun','optical',''])
  assert.deepEqual(check.resolved[0].pFields,{})
  assert.deepEqual(check.resolved[3].pFields,{P40:'Green',P58:'Grey'})
  for(const kind of ['pmc','customer']){
    const {columns,rows}=buildSalesOrderPreview(mixed,kind)
    for(const key of ['P38','P39']){
      const index=columns.findIndex(c=>c.key===key)
      assert.equal(rows[0][index],'/')
      assert.equal(rows[3][index],'/')
    }
  }
  const withParts=pFields=>analyze({...sample,pColumns:['P38','P39'],lines:[{...clip,pFields}]})
  assert.equal(withParts({P38:'Clear'}).resolved[0].lensType,'optical')
  assert.equal(withParts({P39:'Grey'}).resolved[0].lensType,'sun')
  assert.deepEqual(withParts({P38:'/',P39:'—'}).resolved[0].pFields,{})
  assert.equal(withParts({P38:'Clear',P39:'Grey'}).issues[0].field,'lensType')
  const v3={...draft,order:{...draft.order,formatVersion:3}}
  const legacyXlsx=buildSalesOrderXlsx(v3,'pmc',baseGlossary,'合成审核')
  assert.doesNotMatch(strFromU8(unzipSync(legacyXlsx.bytes)['xl/workbook.xml']),/Print_Area/)
  assert.equal(analyze({...v3,lines:[clip]}).issues[0].field,'lensType')
  assert.deepEqual(buildSalesOrderPreview(v3,'customer').rows,buildSalesOrderPreview(draft,'customer').rows)
}
assert.deepEqual(report.resolved.map(line=>[line.sourceRow,line.item]),[[2,1],[5,2]])
assert.equal(report.totalQuantity,54)
assert.equal(report.totalProductionQty,64)
assert.equal(report.total,155.96)
assert.equal(analyze({...draft,order:{...draft.order,billDate:'2026-02-29'}}).issues[0].field,'billDate')
assert.equal(analyze({...draft,order:{...draft.order,deliveryDate:'2025-12-31'}}).issues[0].field,'deliveryDate')
const urgentHeaderDraft = {...draft,order:{...draft.order,deliveryDate:'2026-01-20',urgent:true},lines:[{...first,requestedDelivery:'',urgent:false}]}
assert.deepEqual(analyze(urgentHeaderDraft).issues,[])
assert.equal(analyze(urgentHeaderDraft).resolved[0].urgent,true)
assert.equal(analyze(urgentHeaderDraft).resolved[0].requestedDelivery,'加急 2026-01-20')
assert.equal(buildSalesOrderPreview(urgentHeaderDraft,'customer',baseGlossary).rows[0][buildSalesOrderPreview(urgentHeaderDraft,'customer',baseGlossary).columns.findIndex(c=>c.key==='requestedDelivery')],'URGENT 2026-01-20')
assert.equal(formatUrgentNoteLine('2026-01-20'),'加急订单，要求出货日期：2026-01-20')
assert.equal(translateOrderNoteForEnglish(formatUrgentNoteLine('2026-01-20')),'URGENT ORDER, Requested Delivery Date: 2026-01-20')
assert.equal(translateOrderNoteForEnglish(formatUrgentNoteLine('')),'URGENT ORDER (Requested Delivery Date TBC)')
const manualNote = {text:'保留人工备注',images:['synthetic-image']}
const urgentNote = sales.syncUrgentNote(manualNote,true,'2026-01-20')
assert.equal(urgentNote.text,'保留人工备注\n加急订单，要求出货日期：2026-01-20')
assert.deepEqual(sales.syncUrgentNote(urgentNote,false,''),manualNote)
assert.deepEqual(sales.syncUrgentNote({...manualNote,text:'加急订单（2026-01-03）\n保留人工备注'},false,''),manualNote)
assert.equal(sales.syncUrgentNote({text:formatUrgentNoteLine(''),images:[]},false,''),undefined)
for (const requestedDelivery of ['2025-12-31','2026-02-29','非法日期','TBC']) {
  const invalid = analyze({...draft,lines:[{...first,urgent:true,requestedDelivery}]})
  assert.equal(invalid.issues[0]?.field,'requestedDelivery')
  assert.equal(invalid.issues[0]?.row,0)
}
assert.equal(analyze({...draft,order:{...draft.order,urgent:true}}).issues[0]?.field,'deliveryDate')
for (const requestedDelivery of ['加急',' urgent ']) {
  const typed = {...draft,lines:[{...first,requestedDelivery}]}
  const checked = {...draft,lines:[{...first,urgent:true}]}
  assert.deepEqual(analyze(typed).issues,[])
  assert.equal(analyze(typed).resolved[0].urgent,true)
  for (const kind of ['pmc','customer','kingdee'])
    assert.deepEqual(buildSalesOrderPreview(typed,kind).rows,buildSalesOrderPreview(checked,kind).rows)
}
const overrideDelivery = analyze({...urgentHeaderDraft,lines:[{...first,requestedDelivery:'TBC'}]})
assert.equal(overrideDelivery.resolved[0].urgent,false)
assert.equal(overrideDelivery.resolved[0].requestedDelivery,'TBC')
assert.equal(analyze({...draft,lines:[newLine(),{...first,quantity:''}]}).issues[0].row,1)
assert.equal(analyze({...draft,lines:[{...first,quantity:'0.5'}]}).issues[0].field,'quantity')
assert.equal(analyze({...draft,order:{...draft.order,transactionType:'其他'}}).issues[0].field,'transactionType')
assert.equal(analyze({...draft,order:{...draft.order,transactionType:undefined}}).outputOrder.transactionType,'赊销')

function preview(kind) {return buildSalesOrderPreview(draft,kind,baseGlossary)}
const customer = preview('customer')
const keys = customer.columns.map(c=>c.key)
assert.ok(!keys.includes('image') && !keys.includes('remark') && !keys.includes('styleCode'))
assert.equal(keys[keys.indexOf('model')+1],'P67')
assert.equal(customer.rows[0][keys.indexOf('P15')],'TBC')
assert.equal(customer.rows[0][keys.indexOf('P38')],'Demo Lens')
assert.equal(customer.rows[0][keys.indexOf('P39')],'/')
assert.equal(customer.rows[1][keys.indexOf('P39')],'Sun Lens')
assert.equal(customer.rows[1][keys.indexOf('unit')],'PRS')
assert.equal(preview('kingdee').rows[0][7],'CP-AC-TEST-T1-M2-黑-B1')
assert.equal(preview('kingdee').rows[1][7],'CP-AC-TEST-T1-M2-浅金-B2')
const dual = {...draft,pColumns:['P1','P10','P56'],lines:['TI','AC','TI+AC','AC+TI'].map(material=>({
  ...first,material,pFields:{P1:'Gold',P10:'Black',P56:'Silver'}
}))}
assert.deepEqual(buildSalesOrderPreview(dual,'kingdee').rows.map(row=>row[7]),[
  'CP-TI-TEST-T1-M2-金-B1','CP-AC-TEST-T1-M2-黑-B1','CP-TI+AC-TEST-T1-M2-金-B1','CP-AC+TI-TEST-T1-M2-黑-B1'
])
draft.zhOverrides[zhKey(2,'P10')] = '黑色'
const kd = preview('kingdee')
assert.equal(kd.rows[0][7],'CP-AC-TEST-T1-M2-黑色-B1')
assert.equal(kd.rows[1][13],'2026-01-14')
assert.equal(kd.rows[0][13],'2026-04-16')
assert.throws(()=>buildSalesOrderXlsx({...draft,order:{...draft.order,po:''}},'customer',baseGlossary,'测试审核'),/审核/)

function workbook(kind,note) {
  const {filename,bytes} = buildSalesOrderXlsx({...draft,note},kind,baseGlossary,'测试审核')
  const zip = unzipSync(bytes)
  const source = strFromU8(zip['xl/worksheets/sheet1.xml'])
  const styles = strFromU8(zip['xl/styles.xml'])
  const book = XLSX.read(bytes,{type:'array',cellNF:true,cellStyles:true})
  const sheet = book.Sheets[book.SheetNames[0]]
  return {zip,source,styles,sheet,name:book.SheetNames[0],filename}
}

const plain = workbook('customer')
assert.ok(!plain.zip['xl/drawings/drawing1.xml'])
assert.match(plain.source,/<row r="7" ht="28"/)
assert.deepEqual(workbook('customer',{text:' \n',images:[]}).zip,plain.zip)
const wide = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAkAAAADCAIAAADOaLIhAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWMwDKnAhRjIlAMAWckasKaPxkoAAAAASUVORK5CYII='
const tall = 'data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAJAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ4AbEP/2Q=='
const photoOnly = workbook('pmc',{text:'',images:[tall]})
assert.equal(photoOnly.sheet.A15.v,'整单备注')
assert.equal(photoOnly.sheet.B5.v,'图纸号')
assert.ok(photoOnly.zip['xl/media/image1.jpeg'])
assert.throws(()=>workbook('pmc',{text:'',images:['data:image/png;base64,iVBORw0KGgo=']}),/图片尺寸/)
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
first.image = 'data:image/png;base64,'+png
second.remark = '=1+2 & <测试>'
const note = {text:'=1+2 & <测试>\r\n\r\n'+('图纸 & finish 😀 '.repeat(12))+'X'.repeat(260)+'\nEnd',images:[wide,tall,first.image,wide]}
for (const kind of ['customer','pmc']) {
  const en = kind==='customer'
  const {zip,name,filename,source,sheet,styles} = workbook(kind)
  assert.equal(name,en?'Sales Order':'生产单-PMC')
  assert.equal(filename,en?'PO#TEST-001-EN.xlsx':'PO#TEST-001-PMC.xlsx')
  const fields = preview(kind).columns
  const ref = (key,r)=>XLSX.utils.encode_cell({r:r-1,c:fields.findIndex(f=>f.key===key)})
  const at = (key,r)=>sheet[ref(key,r)]
  assert.equal(sheet.A4.v,en?'SALES ORDER CONFIRMATION':'生 产 单')
  assert.equal(sheet.B5.v,en?'Image':'图片')
  assert.equal(at('remark',8).v,second.remark)
  assert.equal(at('remark',8).f,undefined)
  assert.equal(at('P67',6).v,'P67')
  assert.equal(at('P10',7).v,en?'Black':'黑色')
  assert.equal(at('P10',8).v,'/')
  assert.equal(at('P15',7).v,en?'TBC':'待复')
  assert.equal(at('requestedDelivery',7).v,en?'TBC':'待复')
  assert.equal(at('sourcePrice',7).v,34.9)
  assert.equal(at('sourcePrice',7).w,'US$34.90')
  const quantity = en?'quantity':'productionQty'
  assert.equal(at(quantity,7).v,en?3:5)
  assert.equal(at(quantity,8).w,en?'51':'59')
  assert.equal(at(quantity,9).v,en?54:64)
  if (en) assert.equal(at('sourceAmount',9).w,'US$155.96')
  else {
    assert.equal(fields.at(-1).key,'sourcePrice')
    assert.ok(!fields.some(f=>f.key==='sourceAmount'))
    assert.equal(fields.findIndex(f=>f.key==='quantity')+1,fields.findIndex(f=>f.key==='productionQty'))
    assert.equal(at('quantity',5).v,'订单数量')
    assert.equal(at('quantity',7).v,3)
    assert.equal(at('quantity',8).w,'51')
    assert.equal(at('quantity',9).v,54)
    assert.ok(!source.includes('订单总数量：'))
  }
  assert.equal(sheet.A9.v,en?'TOTAL':'合计')
  const right = fields.length-(en?1:2)
  assert.equal(sheet[XLSX.utils.encode_cell({r:10,c:right-1})].v,'测试审核')
  assert.equal(sheet[XLSX.utils.encode_cell({r:11,c:right-1})].v,'2026-01-04')
  assert.ok(sheet['!merges'].some(m=>m.s.r===3 && m.e.c===right))
  assert.ok(sheet['!merges'].some(m=>m.s.r===8 && m.e.c===fields.findIndex(f=>f.key==='quantity')-1))
  for (const [r,ht] of [29,29,29,32,42,30,42,42].entries()) assert.ok(source.includes(`<row r="${r+1}" ht="${ht}"`))
  assert.equal(sheet.A9.s.fgColor.rgb,'EBF3FA')
  for (const field of fields.slice(0,right+1)) assert.equal(at(field.key,5).s.fgColor.rgb,en?'5B9BD5':sheet.A9.s.fgColor.rgb)
  if(!en){
    assert.equal(at('sourcePrice',5).v,'单价')
    assert.equal(at('sourcePrice',5).s?.fgColor,undefined)
    assert.equal(at('sourcePrice',9),undefined)
    assert.equal(sheet[XLSX.utils.encode_cell({r:4,c:fields.length})],undefined)
  }
  assert.match(styles,/FF14283D/)
  assert.match(styles,/FFFFFF00/)
  assert.match(styles,/<bottom style="double"/)
  assert.match(styles,/<right style="medium"/)
  assert.equal(Buffer.from(zip['xl/media/image1.png']).toString('base64'),png)
  assert.match(strFromU8(zip['xl/drawings/drawing1.xml']),/<xdr:col>1<\/xdr:col>.*<xdr:row>6<\/xdr:row>/)
  assert.match(strFromU8(zip['xl/drawings/_rels/drawing1.xml.rels']),/image1.png/)
  const noted=workbook(kind,note), page=noted.sheet, end=XLSX.utils.decode_range(page['!ref']).e.r+1
  assert.equal(page.A5.s.fgColor.rgb,sheet.A5.s.fgColor.rgb)
  assert.equal(noted.source.match(/<sheetData>(.*?)<row r="15"/s)[1],source.match(/<sheetData>(.*?)<\/sheetData>/s)[1])
  assert.equal(page[ref(quantity,9)].v,at(quantity,9).v)
  if (en) assert.equal(page[ref('sourceAmount',9)].v,report.total)
  assert.equal(page.A15.v,en?'Notes':'整单备注')
  assert.equal(page.A16.f,undefined)
  const style=noted.source.match(/<c r="A16" s="(\d+)"/)[1]
  assert.match(noted.styles.split('<cellXfs')[1].split('</xf>')[style],/horizontal="left".*wrapText="1"/)
  const lines=[]
  for (let r=16;r<=end-2;r++) {
    const span=page['!merges'].find(m=>m.s.r===r-1 && m.s.c===0)
    assert.ok(span && span.e.r===r-1 && span.e.c>0 && span.e.c<right)
    lines.push(page['A'+r]?.v??'')
  }
  assert.deepEqual(lines.slice(0,2),['=1+2 & <测试>',''])
  assert.ok(lines.length>8 && lines.every(line=>line.length<100))
  assert.equal(lines.at(-1),'End')
  assert.equal(lines.join(''),note.text.replace(/[\r\n]/g,''))
  assert.ok(strFromU8(noted.zip['xl/workbook.xml']).includes(`name="_xlnm.Print_Area" localSheetId="0">'${name}'!$A$1:$${XLSX.utils.encode_col(right)}$${end}<`))
  const drawing=strFromU8(noted.zip['xl/drawings/drawing1.xml'])
  assert.ok(drawing.includes(strFromU8(zip['xl/drawings/drawing1.xml']).match(/<xdr:twoCellAnchor.*?<\/xdr:twoCellAnchor>/s)[0]))
  const anchors=drawing.match(/<xdr:oneCellAnchor>.*?<\/xdr:oneCellAnchor>/gs)
  assert.equal(anchors.length,4)
  for (const [i,anchor] of anchors.entries()) {
    const [col,x,row,y,cx,cy]=anchor.match(/<xdr:col>(\d+).*?<xdr:colOff>(\d+).*?<xdr:row>(\d+).*?<xdr:rowOff>(\d+).*?<xdr:ext cx="(\d+)" cy="(\d+)"/s).slice(1).map(Number)
    assert.equal(row,end-2+Math.floor(i/2))
    assert.equal(col===0,i%2===0)
    const span=page['!merges'].find(m=>m.s.r===row && m.s.c===col)
    const px=fields.slice(col,span.e.c+1).reduce((sum,f)=>sum+f.width*7,0)
    assert.ok(x+cx<=px*9525 && y+cy<=120*12700)
    assert.ok(Math.abs(cx/cy-[3,1/3,1,3][i])<0.00001)
    const file='xl/media/image'+(i+2)+(i===1?'.jpeg':'.png')
    assert.equal(Buffer.from(noted.zip[file]).toString('base64'),note.images[i].split(',')[1])
  }
}
const {name,sheet,filename,zip} = workbook('kingdee')
assert.equal(sheet.A3.s.fgColor.rgb,'5B9BD5')
assert.deepEqual(workbook('kingdee',note).zip,zip)
assert.equal(name,'sheet1（名称勿改）')
assert.equal(filename,'销售订单-TEST-001-金蝶导入.xlsx')
assert.deepEqual(sheet['!merges'].map(m=>XLSX.utils.encode_range(m)),['A1:G1','H1:O1','A2:O2'])
assert.equal(sheet.A1.v,'销售订单 # sal_bill_order')
assert.equal(sheet.H1.v,'商品分录 # material_entity')
assert.equal(sheet.A2.v,'请将鼠标移到灰色标题行查看字段录入要求')
assert.equal(sheet['!ref'],'A1:O5')
const rows = XLSX.utils.sheet_to_json(sheet,{header:1,raw:true})
assert.deepEqual(rows[2].map(v=>v.split('# ')[1]),['billno','billdate','customerid.number','empid.name','currencyid.name',
  'exchangerate','transtype','materialid.number','unit.name','qty','price','cess','is_free','deliverydate','custbillno'])
assert.deepEqual(rows.slice(3),kd.rows)
assert.deepEqual(rows[3].slice(4,13),['人民币',1,'赊销','CP-AC-TEST-T1-M2-黑色-B1','副',5,217.427,13,'否'])
assert.equal(sheet.K4.t,'n')
assert.equal(sheet.K5.v,6.2612)
assert.equal(sheet.K5.w,'6.2612')
draft.order.transactionType = '现销'
first.sourcePrice = '12.50'
second.sourcePrice = '1.335'
const cash = workbook('kingdee').sheet
assert.equal(cash.G4.v,'现销')
assert.equal(cash.K4.v,77.875)
assert.equal(cash.K4.w,'77.875')
assert.equal(cash.K5.v,8.3171)
assert.equal(cash.K5.w,'8.3171')
assert.equal(cash.O4.v,'TEST-001')
const moniPreview = buildSalesOrderPreview(draft,'kingdee',baseGlossary,analyze(draft),'moni')
assert.deepEqual(moniPreview.rows[0].slice(4,13),['美金',7,'现销','CP-AC-TEST-T1-M2-黑色-B1','副',3,12.5,0,'否'])
assert.equal(moniPreview.rows[0][14],'TEST-001')
assert.deepEqual(moniPreview.rows[1].slice(4,13),['美金',7,'现销','CP-AC-TEST-T1-M2-浅金-B2','对',51,1.335,0,'否'])
const moniFile = buildSalesOrderXlsx(draft,'kingdee',baseGlossary,'测试审核','moni')
assert.equal(moniFile.filename,'销售订单-TEST-001-魔你账套-金蝶导入.xlsx')
const moniSheet = XLSX.read(moniFile.bytes,{type:'array'}).Sheets['sheet1（名称勿改）']
assert.deepEqual(['E4','F4','G4','J4','K4','L4','J5','K5','O4'].map(ref=>moniSheet[ref].v),['美金',7,'现销',3,12.5,0,51,1.335,'TEST-001'])
draft.pColumns = pOptions.map(p=>p.code)
const prunedPmc = buildSalesOrderPreview(draft,'pmc',baseGlossary).columns.map(c=>c.key)
assert.ok(prunedPmc.includes('P10') && prunedPmc.includes('P67') && !prunedPmc.includes('P1') && !prunedPmc.includes('P2'))
const sparseDraft = {
  ...draft,order:{...draft.order,deliveryDate:''},pColumns:['P1','P10'],
  lines:[{...first,model:'',requestedDelivery:'',urgent:false,image:'',remark:'',pFields:{P10:'Black'}}]
}
for (const kind of ['pmc','customer']) {
  const cols = buildSalesOrderPreview(sparseDraft,kind,baseGlossary).columns.map(c=>c.key)
  assert.ok(cols.includes('P10') && !cols.includes('P1') && !cols.includes('model') && !cols.includes('requestedDelivery'))
}
const legacyDraft = {...sparseDraft,order:{...sparseDraft.order,formatVersion:undefined,reviewedAt:'2026-01-03T18:00:00.000Z'}}
const legacyPmcCols = buildSalesOrderPreview(legacyDraft,'pmc',baseGlossary).columns.map(c=>c.key)
assert.ok(legacyPmcCols.includes('P1') && !legacyPmcCols.includes('quantity') && legacyPmcCols.includes('productionQty'))
const legacyPmcXml = strFromU8(unzipSync(buildSalesOrderXlsx(legacyDraft,'pmc',baseGlossary,'测试审核').bytes)['xl/worksheets/sheet1.xml'])
assert.ok(legacyPmcXml.includes('订单总数量：'))
function readArchivedSheet(snapshot,kind,account='doon') {
  const {bytes} = buildSalesOrderXlsx(snapshot,kind,baseGlossary,'测试审核',account)
  const book = XLSX.read(bytes,{type:'array'})
  return book.Sheets[book.SheetNames[0]]
}
const bilingual = {...legacyDraft,lines:[{...sparseDraft.lines[0],pFields:{P10:'光黑'}}],
  enOverrides:{'0:P10':'Glossy Black'}}
const bilingualPmc = buildSalesOrderPreview(bilingual,'pmc')
assert.ok(bilingualPmc.columns.some(c=>c.key==='quantity'))
assert.ok(!bilingualPmc.columns.some(c=>c.key==='P1'))
for (const [kind,expected] of [['pmc','订单数量'],['customer','Glossy Black']]) {
  const data = XLSX.utils.sheet_to_json(readArchivedSheet(bilingual,kind),{header:1})
  assert.ok(data.flat().includes(expected))
}
const v2 = {...bilingual,order:{...bilingual.order,formatVersion:2},
  lines:[{...bilingual.lines[0],urgent:true,requestedDelivery:'2026-02-22'}]}
const archivedGlossary = {...baseGlossary,'deep green':'单绿'}
for (const [snapshot,expected] of [[bilingual,'Solid Green'],[v2,'Deep Green'],[bilingual,'Solid Green']]) {
  const mixed = {...snapshot,pColumns:['P10','P11'],lines:[{...snapshot.lines[0],pFields:{P10:'光黑',P11:'单绿'}}]}
  const translated = buildSalesOrderPreview(mixed,'customer',archivedGlossary)
  assert.ok(translated.rows[0].includes('Glossy Black') && translated.rows[0].includes(expected))
}
const v2Urgent = {...v2,order:{...v2.order,deliveryDate:'加急'},note:{text:'加急订单（2026-01-04）',images:[]}}
const v2Dated = {...v2,order:{...v2.order,urgent:true,deliveryDate:'2026-02-28'}}
const revised = {...v2,order:{...v2.order,reviewedAt:undefined}}
for (const [snapshot,due,customerNo] of [
  [legacyDraft,'2026-04-16','SYNTHETIC'],[bilingual,'2026-04-16','SYNTHETIC'],
  [v2,'2026-01-14','SYNTHETIC'],[v2Urgent,'2026-01-14','TEST-001'],
  [v2Dated,'2026-02-22','TEST-001'],[revised,'2026-02-22','TEST-001']
]) for (const account of ['doon','moni']) {
  const row = buildSalesOrderPreview(snapshot,'kingdee',baseGlossary,analyze(snapshot),account).rows[0]
  const sheet = readArchivedSheet(snapshot,'kingdee',account)
  assert.deepEqual(row.slice(13),[due,customerNo])
  assert.deepEqual([sheet.N4.v,sheet.O4.v],[due,customerNo])
}
const oldCustomer = XLSX.utils.sheet_to_json(readArchivedSheet(v2Urgent,'customer'),{header:1}).flat()
assert.ok(oldCustomer.includes('URGENT') && oldCustomer.includes(v2Urgent.note.text))
const oldUrgent = {...v2,lines:[{...v2.lines[0],requestedDelivery:'2025-12-31'}]}
assert.equal(readArchivedSheet(oldUrgent,'kingdee').N4.v,'2026-01-14')
assert.equal(analyze({...oldUrgent,order:revised.order}).issues[0].field,'requestedDelivery')
assert.equal(workbook('customer').sheet['!ref'].split(':')[0],'A1')
const textOnly=workbook('customer',{text:'标签'.repeat(1000),images:[]}).sheet
assert.equal(XLSX.utils.sheet_to_json(textOnly,{header:1}).slice(15).map(row=>row[0]).join(''),'标签'.repeat(1000))
console.log('销售开单合成测试通过，含词库、金额、损耗、交期、三单 XLSX 结构、整单备注、嵌图及逐格回读。')
