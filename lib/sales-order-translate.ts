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
const clean = (text:string) => text.trim().replace(/\s+/g,' ')
export const glossaryKey = (source:string) => clean(source).toLowerCase()

const protectedTerms = /\b(?=[\w.-]*\d)[\w.-]*\w\b|\b(?:IP|UV|AR|TAC|TI|AC|SS|CP|POL|ip|uv|ar|tac|ti|ac|ss|cp|pol)\b|\b(?!SEMI-MATT\b)[A-Z]{1,4}(?:-[A-Z]{1,4})+\b/g
const protectedParts = new RegExp('(' + protectedTerms.source + ')','g')
const terms = (value:string) => (value.match(protectedTerms) || []).sort().join(' ')

export const preservesCodes = (source:string, translated:string) => terms(source) === terms(translated)
export const hasChinese = (value:string) => /[\u3400-\u9fff]/.test(value)
export const hasTranslatableEnglish = (value:string) => /[a-zA-Z]{2,}/.test(value.replace(protectedTerms,' '))
export function validZhTranslation(source:string,value:string) {
  if (!hasChinese(value) || !preservesCodes(source,value)) return false
  // 人工确认的中文可以沿用原文里的工艺词（如 PVD），自动翻译仍将未命中项标黄。
  const words = (text:string) => text.replace(protectedTerms,' ').toLowerCase().match(/[a-z]{2,}/g) ?? []
  const kept = words(value)
  if (!kept.length) return true
  const original = new Set(words(source))
  return kept.every(word=>original.has(word))
}
export const validEnTranslation = (source:string,value:string) =>
  /[a-zA-Z]/.test(value) && !hasChinese(value) && preservesCodes(source,value)

type Glossary = Record<string,string>
type Phrase = {next:Map<string,Phrase>;value?:string}
type Index = {exact:Map<string,string>;root:Phrase}
const forward = new WeakMap<Glossary,Index>(), reverse = new WeakMap<Glossary,Index>(), legacy = new WeakMap<Glossary,Index>()
const upperAcronyms = new Set(['ip','uv','ar','tac','ti','ac','ss','cp','pol','tbc','tbd','logo','up'])
const capitalizeWord = (word:string) =>
  upperAcronyms.has(word.toLowerCase()) ? word.toUpperCase() : word[0].toUpperCase()+word.slice(1)
export const glossaryLabel = (key:string) => key.replace(/\b[a-z][a-z0-9']*/gi,capitalizeWord)

function dictionary(dict:Glossary,english:boolean,original:boolean) {
  const cache = !english ? forward : original ? legacy : reverse
  const existing = cache.get(dict)
  if (existing) return existing
  const exact = new Map<string,string>(), root:Phrase = {next:new Map()}
  // 首版双语按词库原序取词。新版自定义译文覆盖内置译文。
  const entries = Object.entries(dict)
  // 旧快照含内置 tbd。新词库只保留 tbc，输入别名不改变中文转英文的首选词。
  if (!english && dict.tbc && !dict.tbd) entries.unshift(['tbd',dict.tbc])
  const custom = (en:string,zh:string) => (en==='tbd'?'待复':baseGlossary[en])!==zh
  if (english && !original) entries.sort((a,b)=>Number(custom(...a))-Number(custom(...b)))
  for (const [en,zh] of entries) {
    const key = english ? clean(zh) : glossaryKey(en)
    // 历史订单重导仍按原来的空格和连字符分词。
    const value = english ? clean(en).replace(/[^ -]+/g,capitalizeWord) : zh
    if (!key || !value || (english && !original && (hasChinese(en) || !hasChinese(zh)))) continue
    const replace = (prev?:string) => !english || !prev || (!original && custom(en,zh)) ||
      (prev.includes('.') && !value.includes('.'))
    if (english && replace(exact.get(key))) exact.set(key,value)
    if (terms(en)) continue
    let node = root
    for (const letter of key) {
      if (!node.next.has(letter)) node.next.set(letter,{next:new Map()})
      node = node.next.get(letter)!
    }
    if (replace(node.value)) node.value = value
  }
  const index = {exact,root}
  cache.set(dict,index)
  return index
}

function translatePart(text:string,dict:Glossary,english:boolean,original=false) {
  const input = clean(text), lookup = english ? input : input.toLowerCase()
  if (isTbc(input)) return {value:english?'TBC':'待复',unknown:false}
  if (lookup===(english?'白片':'demo lens')) return {value:english?'Demo Lens':'白片',unknown:false}
  if (lookup===(english?'太阳片':'sun lens')) return {value:english?'Sun Lens':'太阳片',unknown:false}
  if (english && !hasChinese(input)) return {value:input,unknown:false}
  const {exact,root} = dictionary(dict,english,original)
  const direct = english ? exact.get(lookup) : Object.hasOwn(dict,lookup) && dict[lookup]
  if (direct && preservesCodes(input,direct)) return {value:direct,unknown:false}
  let unknown = false
  const result = input.split(protectedParts).map((part,i) => {
    if (i%2) return english ? ' '+part+' ' : part
    const key = english ? part : part.toLowerCase()
    const letter = (pos:number) => /[a-z]/.test(key[pos] || '')
    let value = ''
    for (let pos=0;pos<part.length;) {
      let cursor:Phrase|undefined = root, match = '', end = pos
      // 两个方向共用最长匹配，英文原文还须匹配完整单词。
      if (english || !letter(pos-1)) for (let j=pos;j<part.length;j++) {
        cursor = cursor.next.get(key[j])
        if (!cursor) break
        if (cursor.value && (english || !letter(j+1))) {
          match = cursor.value
          end = j+1
        }
      }
      if (match) {
        value += english ? ' '+match+' ' : match
        pos = end
      } else {
        if (english ? hasChinese(part[pos]) : letter(pos) && letter(pos+1)) unknown = true
        value += part[pos++]
      }
    }
    return value
  }).join('')
  return {value:english ? clean(result) : result.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'$1'),unknown}
}

export const translate = (text:string,glossary=baseGlossary) => translatePart(text,glossary,false)
export const translateToEnglish = (text:string,glossary=baseGlossary,mode:'current'|'v1'='current') =>
  translatePart(text,glossary,true,mode==='v1')

function csvValue(value:string) {
  const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"','""') + '"'
}

export function glossaryCsv(dict:Glossary) {
  const rows = Object.entries(dict).map(([en,zh]) => [glossaryLabel(en),zh,baseGlossary[en] === zh ? '内置':'自定义'])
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
