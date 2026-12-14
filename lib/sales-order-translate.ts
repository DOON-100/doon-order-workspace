import {baseGlossary} from './sales-order-glossary'

const groups = ['金属电镀与整架', '板料、拼料与牛角', '挂架架体', '镜片', '螺丝、丝通与铰链', '角花与饰件', '印刷与表面工艺', '包材与其他']
const fields: [number,string,string,string][] = [
  [0,'P1','电镀色-金属整圈','Front Plating Color'],
  [0,'P2','电镀色-金属外圈','Outer Rim plating Color'],
  [0,'P3','电镀色-金属内圈','Inner Rim Plating Color'],
  [0,'P4','电镀色-中梁','Bridge Plating Color'],
  [0,'P5','电镀色-上梁(眉)','Top Bar Plating Color'],
  [0,'P6','电镀色-庄头','End Piece Plating Color'],
  [0,'P7','电镀色-烟斗','Pad Arm Plating Color'],
  [0,'P8','电镀色-托叶','Nose Pad Color'],
  [0,'P9','电镀色-金脾','Temple Plating Color'],
  [1,'P10','板料色-前圈','Front Acetate Color'],
  [1,'P11','板料色-圈拼料','Front Lamination Color'],
  [1,'P12','板料色-胶叶子','Acetate Nose Pad Color'],
  [0,'P13','电镀色-铰链','Hinge Color'],
  [0,'P14','电镀色-铜针','Wire Core Color'],
  [1,'P15','板料色-胶脾(套)','Temple(tips) Acetate Color'],
  [1,'P16','板料色-脾(套)拼料','Temple(tips) Lamination Color'],
  [0,'P17','电镀色-钉仔(铆钉)','Rivet Color'],
  [0,'P18','电镀色-LOGO','LOGO Color'],
  [2,'P19','整个挂架色-金属(含夹口螺丝)','Clip On Plating Color'],
  [2,'P20','挂架色-胶架','Clip On Acetate Color'],
  [0,'P59','金属配件电镀颜色','Metal Component Plating Colour'],
  [5,'P21','角花色-庄头外','EndPiece outside insert'],
  [5,'P22','角花色-庄头内','Endpiece inside insert'],
  [5,'P23','角花色-脾尾外','Tip Outside Decor Color'],
  [5,'P24','角花色-脾尾内','Tip Inner Decor Color'],
  [5,'P25','角花色-脾身外','Temple Outside Decor Color'],
  [5,'P26','角花色-脾身内','Temple Inner Decor color'],
  [5,'P27','角花色-圈面','Front Decor Colour'],
  [5,'P28','角花色-脾头','Temple Front Decor Color'],
  [4,'P29','螺丝色-叶子','Pad Arm Screws Color'],
  [4,'P30','螺丝色-上梁','Top Bar Screw Color'],
  [4,'P31','螺丝色-夹口','Rim lock screw'],
  [4,'P32','螺丝色-铰链','Hinge Screw Color'],
  [4,'P33','螺丝色-烟斗杆','Pad Arm Screw'],
  [4,'P34','螺丝色-脾尾角花','End Tip Insert Screw'],
  [4,'P35','螺丝色-脾身角花','Temple Insert Screw'],
  [4,'P36','螺丝色-庄头角花','End Piece Insert Screw'],
  [4,'P37','螺丝色-胶脾(套)','Temple screw'],
  [3,'P38','镜片色-主架光学片','Demo Lenses Color'],
  [3,'P39','镜片色-主架太阳片','Sun Lenses Color'],
  [3,'P40','镜片色-挂架','Clip On Lens Color'],
  [3,'P41','主架镜片色-客供','Lens Customer Supplied'],
  [3,'P58','挂架镜片色-客供','Clip on Lens Customer Supplied'],
  [3,'P42','镜片色号#','Filter category'],
  [4,'P43','丝通色1','Nut Color 1'],
  [4,'P44','丝通色2','Nut Color 2'],
  [4,'P45','螺母色1','Screw thread 1'],
  [4,'P46','螺母色2','Screw thread 2'],
  [4,'P47','螺帽色','Screw head'],
  [6,'P48','UP贴色','UP sticker Color'],
  [6,'P49','镭射抹油色','Engraving with Oil Color'],
  [6,'P57','移印颜色','Pad printing colour'],
  [6,'P50','烫印色','Stamp Foil Color'],
  [6,'P51','滴油色','Epoxy Color'],
  [4,'P52','螺丝-配套','Fake Screw'],
  [7,'P53','其他','Others'],
  [5,'P54','眼睛颜色','Diamond Eyes'],
  [5,'P55','吊坠宝石颜色','Pendant Jewellery'],
  [0,'P56','金属整架','Full Metal frame'],
  [4,'P60','前铰链','Front-hinge'],
  [4,'P61','后铰链','Rear Hinge'],
  [6,'P62','漆宝(滴油)','Enamael'],
  [7,'P63','P63','P63'],
  [7,'P64','P64','P64'],
  [7,'P65','包材颜色','Packing colour'],
  [3,'P66','士啤镜片','Additional lenses'],
  [1,'P67','牛角色','Horn color'],
]

export const pOptions = fields.map(([group,code,zh,en]) => ({code,zh,en,group:groups[group]}))
export const unitNames: Record<string,string> = {
  副:'PCS', 对:'PRS', 套:'SETS', 个:'PCS', 件:'PCS', 支:'PCS', 片:'PCS', 盒:'BOX',
  箱:'CTN', 包:'PKG', 张:'SHT', 条:'STR', 粒:'PCS'
}
export const orderTypeNames: Record<string,string> = {
  样板单:'Sample Order', '样板单-翻单':'Sample Re-order', 大货单:'Mass Production Order', '大货单-翻单':'Mass Production Re-order'
}
export const zhKey = (sourceRow:number,code:string) => sourceRow + ':' + code
export const isTbc = (value:string) => /^(?:TBC|TBD|待复|待确认|待定)$/i.test(value.trim())
export const glossaryKey = (source:string) => source.trim().replace(/\s+/g,' ').toLowerCase()

const protectedTerms = /\b(?=[\w.-]*\d)[\w.-]*\w\b|\b(?:IP|UV|AR|TAC|TI|AC|SS|CP|POL|ip|uv|ar|tac|ti|ac|ss|cp|pol)\b|\b(?!SEMI-MATT\b)[A-Z]{1,4}(?:-[A-Z]{1,4})+\b/g
const protectedParts = new RegExp('(' + protectedTerms.source + ')','g')
const terms = (value:string) => (value.match(protectedTerms) || []).sort().join(' ')

export function preservesCodes(source:string, translated:string) {
  return terms(source) === terms(translated)
}

export const hasChinese = (value:string) => /[\u3400-\u9fff]/.test(value)
export const hasTranslatableEnglish = (value:string) => /[a-zA-Z]{2,}/.test(value.replace(protectedTerms,' '))
export function validZhTranslation(source:string, translated:string) {
  const value = translated.trim()
  return !!value && hasChinese(value) && preservesCodes(source,value) && !hasTranslatableEnglish(value)
}
export function validEnTranslation(source:string, translated:string) {
  const value = translated.trim()
  return !!value && /[a-zA-Z]/.test(value) && !hasChinese(value) && preservesCodes(source,value)
}

type Glossary = Record<string,string>
type Phrase = {next:Map<string,Phrase>;value?:string}
const dictionaries = new WeakMap<Glossary,Phrase>()
const reverseDictionaries = new WeakMap<Glossary,{exact:Map<string,string>;root:Phrase}>()
const originalReverseDictionaries:typeof reverseDictionaries = new WeakMap()
const upperAcronyms = new Set(['ip','uv','ar','tac','ti','ac','ss','cp','pol','tbc','tbd','logo','up'])

function formatEnglish(source:string) {
  return source.trim().replace(/\s+/g,' ').split(' ').map(word =>
    word.split('-').map(part =>
      upperAcronyms.has(part.toLowerCase()) ? part.toUpperCase() : part ? part[0].toUpperCase() + part.slice(1) : part
    ).join('-')
  ).join(' ')
}

function phraseIndex(dict:Glossary) {
  const existing = dictionaries.get(dict)
  if (existing) return existing
  const root:Phrase = {next:new Map()}
  for (const [source,value] of Object.entries(dict)) {
    if (!value || terms(source)) continue
    let node = root
    for (const letter of glossaryKey(source)) {
      if (!node.next.has(letter)) node.next.set(letter,{next:new Map()})
      node = node.next.get(letter)!
    }
    node.value = value
  }
  dictionaries.set(dict,root)
  return root
}

function reverseIndex(dict:Glossary,original:boolean) {
  const cache = original ? originalReverseDictionaries : reverseDictionaries
  const existing = cache.get(dict)
  if (existing) return existing
  const exact = new Map<string,string>()
  const preferred = new Map<string,string>()
  const entries = Object.entries(dict)
  function insert(en:string, zh:string, custom:boolean) {
    const cleanZh = zh.trim().replace(/\s+/g,' ')
    const cleanEn = en.trim().replace(/\s+/g,' ')
    if (!cleanZh || !cleanEn || (!original && (hasChinese(cleanEn) || !hasChinese(cleanZh)))) return
    const formatted = formatEnglish(cleanEn)
    const prev = exact.get(cleanZh)
    if (custom || !prev || (prev.includes('.') && !formatted.includes('.'))) exact.set(cleanZh,formatted)
    if (terms(cleanEn)) return
    const prevWord = preferred.get(cleanZh)
    if (custom || !prevWord || (prevWord.includes('.') && !formatted.includes('.'))) preferred.set(cleanZh,formatted)
  }
  // 首版双语快照按词库原顺序取词；后续格式中的自定义词条优先。
  for (const [en,zh] of entries) if (original || baseGlossary[en] === zh) insert(en,zh,false)
  if (!original) for (const [en,zh] of entries) if (baseGlossary[en] !== zh) insert(en,zh,true)
  const root:Phrase = {next:new Map()}
  for (const [zh,en] of preferred.entries()) {
    let node = root
    for (const ch of zh) {
      if (!node.next.has(ch)) node.next.set(ch,{next:new Map()})
      node = node.next.get(ch)!
    }
    node.value = en
  }
  const built = {exact,root}
  cache.set(dict,built)
  return built
}

export function translate(text:string, glossary:Glossary = baseGlossary) {
  const input = text.trim().replace(/\s+/g,' ')
  if (isTbc(input)) return {value:'待复',unknown:false}
  const lookup = input.toLowerCase()
  if (lookup==='demo lens' || lookup==='sun lens') return {value:lookup==='demo lens'?'白片':'太阳片',unknown:false}
  const direct = Object.hasOwn(glossary,lookup) ? glossary[lookup] : ''
  if (direct && preservesCodes(input,direct)) return {value:direct,unknown:false}
  const index = phraseIndex(glossary)
  let unknown = false
  const value = input.split(protectedParts).map((part,i) => {
    if (i % 2) return part
    const lower = part.toLowerCase()
    let result = ''
    for (let pos=0; pos<part.length;) {
      let cursor:Phrase|undefined = index, match = '', end = pos
      if (!pos || !/[a-z]/.test(lower[pos-1])) {
        for (let j=pos;j<part.length;j++) {
          cursor = cursor.next.get(lower[j])
          if (!cursor) break
          if (cursor.value && !/[a-z]/.test(lower[j+1] || '')) {
            match = cursor.value
            end = j+1
          }
        }
      }
      if (match) {
        result += match
        pos = end
      } else {
        if (/[a-z]/.test(lower[pos]) && /[a-z]/.test(lower[pos+1] || '')) unknown = true
        result += part[pos++]
      }
    }
    return result
  }).join('').replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'$1')
  return {value,unknown}
}

export function translateToEnglish(text:string, glossary:Glossary = baseGlossary,mode:'current'|'v1'='current') {
  const input = text.trim().replace(/\s+/g,' ')
  if (isTbc(input)) return {value:'TBC',unknown:false}
  if (input==='白片') return {value:'Demo Lens',unknown:false}
  if (input==='太阳片') return {value:'Sun Lens',unknown:false}
  if (!/[\u3400-\u9fff]/.test(input)) return {value:input,unknown:false}
  const {exact,root} = reverseIndex(glossary,mode==='v1')
  const direct = exact.get(input)
  if (direct && preservesCodes(input,direct)) return {value:direct,unknown:false}
  let unknown = false
  const value = input.split(protectedParts).map((part,i) => {
    if (i % 2) return ' ' + part + ' '
    let result = ''
    for (let pos=0; pos<part.length;) {
      let cursor:Phrase|undefined = root, match = '', end = pos
      for (let j=pos;j<part.length;j++) {
        cursor = cursor.next.get(part[j])
        if (!cursor) break
        if (cursor.value) {
          match = cursor.value
          end = j+1
        }
      }
      if (match) {
        result += (result && !result.endsWith(' ') ? ' ' : '') + match + ' '
        pos = end
      } else {
        const ch = part[pos++]
        if (/[\u3400-\u9fff]/.test(ch)) unknown = true
        result += ch
      }
    }
    return result
  }).join('').replace(/\s+/g,' ').trim()
  return {value,unknown}
}

function csvValue(value:string) {
  const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"','""') + '"'
}

export function glossaryCsv(dict:Glossary) {
  const rows = Object.entries(dict).map(([en,zh]) => [en,zh,baseGlossary[en] === zh ? '内置':'自定义'])
  return '\uFEFF英文原文,中文译文,来源\r\n' + rows.map(row=>row.map(csvValue).join(',')).join('\r\n')
}

export function parseGlossaryCsv(text:string):Glossary {
  const input = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n') + '\n'
  const delimiter = input.split('\n',1)[0].includes('\t') ? '\t' : ','
  const rows:[string,string][] = []
  let row:string[] = [], field = '', quoted = false
  for (let i=0;i<input.length;i++) {
    const ch = input[i]
    if (ch === '"') {
      if (quoted && input[i+1] === '"') {field += '"'; i++}
      else quoted = !quoted
    } else if (!quoted && (ch === delimiter || ch === '\n')) {
      row.push(field.trim().replace(/^'(?=[=+\-@])/,''))
      field = ''
      if (ch === '\n') {
        const [en,zh] = row
        if (en && zh && (rows.length || !/^(英文原文|英文|english|en|source)$/i.test(en))) rows.push([glossaryKey(en),zh])
        row = []
      }
    } else field += ch
  }
  if (quoted) throw new Error('CSV 的双引号不成对，请检查词库文件')
  return Object.fromEntries(rows)
}
