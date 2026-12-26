import type {IncomingMaterial} from './ie-desk-bom-io';
import {certainUnit,type DeskStandard} from './ie-desk-catalog';
import {bomKey} from './ie-production-bom';
import {hasIeCostPrecision} from './ie-quote-calculation';

function decode(bytes:Uint8Array){
 if(!bytes.length||bytes.length>40*1024*1024)throw Error('请选择不超过 40 MB 的文本 DXF 图纸。');
 if(bytes.includes(0))throw Error('二进制图纸无法读取，请另存为 ASCII DXF。');
 const header=new TextDecoder('ascii').decode(bytes.subarray(0,8192));
 if(/^(?:AC10\d\d|AutoCAD Binary DXF)/i.test(header))throw Error('请先将 DWG 或二进制图纸另存为 ASCII DXF。');
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{
  const encoding=/ANSI_950/i.test(header)?'big5':/ANSI_932/i.test(header)?'shift_jis':'gb18030';
  return new TextDecoder(encoding).decode(bytes);
 }
}

function plain(raw:string){
 return raw.replace(/\\U\+([a-f\d]{4})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
  .replace(/\\[fFcChHaAwWtTqQp][^;\\]{0,256};|\\[lLoOkK]|[{}]/g,'').replace(/\\[P~]/g,' ')
  .normalize('NFKC').replace(/[‐‑–—−]/g,'-').replace(/∕/g,'/').replace(/\s+/g,' ').trim();
}

// 分组码和内容各占一行。按需扫描，避免大图的坐标及线段拆成数百万个字符串。
function* annotations(bytes:Uint8Array){
 const text=decode(bytes),end=/\r\n?|\n/g;
 let cursor=0;
 function next(){
  const start=cursor;
  const m=end.exec(text);
  cursor=m?end.lastIndex:text.length;
  return text.slice(start,m?.index);
 }
 let section='',kind='',label='',blocks=false,count=0;
 while(cursor<text.length){
  const key=next().trim();
  if(!key)continue;
  const value=next();
  if(key==='0'){
   if(label){
    if(++count>12000)throw Error('图纸文字太多，请分图导入。');
    yield plain(label);
    label='';
   }
   kind=value.trim().toUpperCase();
   if(kind==='EOF')break;
   if(kind==='ENDSEC')section='';
  }else if(kind==='SECTION'&&key==='2')section=value.trim().toUpperCase();
  else if((key==='1'&&['TEXT','MTEXT','ATTRIB'].includes(kind))||(key==='3'&&kind==='MTEXT')){
   if(section==='BLOCKS')blocks=true;
   if(section&&section!=='ENTITIES')continue;
   if(label.length+value.length>32000)throw Error('DXF 单条文字过长，请拆分后读取。');
   label+=value;
  }
 }
 if(label)yield plain(label);
 else if(!count&&blocks)throw Error('DXF 只有未展开的块标注，请先展开块后再读取。');
}

const modelCode=/(?<![a-z0-9])DN[- ]?(\d{4,6}[a-z]{0,4})(?![a-z0-9])/gi;
const modelKey=(s:string)=>bomKey(s).replace(/^DN[- ](?=\d)/,'DN');
const partCode=/(?<![a-z0-9])(?:([a-z]{2})\s*-?\s*(\d{6})([a-z]?)|([a-z]{1,8}-?\d{3,}))(?:\s*-\s*([lr])(?:\s*[/+&、]\s*-?\s*([lr]))?)?(?![a-z0-9]|-\d)/gi;
export const codeKey=(s:string)=>bomKey(s).replace(/^([A-Z]{2})-?(\d{6}[A-Z]?)(?=-[LR]$|$)/,'$1-$2');
const knownUnit=/^(?:毫米|厘米|公斤|千克|[粒个付副片支条件套对双颗张块只枚根米克]|pcs?|pairs?|sets?|pieces?|ea|kg|mm|cm|m|g)$/i;
const quantity=/((?:各[需用]?\s*)?(?:[×✕*]|(?<![a-z0-9])x|数量|用量|qty\.?|quantity|各[需用]?)\s*[:=]?\s*(?:各[需用]?\s*)?)?([+-]?\d+(?:[./]\d+)*)\s*([a-z\p{Script=Han}]+)?/giu;
const cleanName=(s:string)=>s.replace(/^[\s,;、|:()[\]/]+|[\s,;、|:()[\]/]+$/g,'').trim();
const unique=<T>(values:Set<T>)=>values.size===1?[...values][0]:undefined;

function mark(text:string,both:boolean,uncoded:boolean){
 const units=new Set<string>(),amounts=new Set<number>(),issues=new Set<string>();
 let unclearAmount=false;
 const label=text.replace(/单位\s*[:=]?\s*([a-z\p{Script=Han}]+)/giu,(_,u)=>{units.add(u);return ' ';})
  .replace(quantity,(raw:string,marker:string|undefined,n:string,u:string|undefined,offset:number,source:string)=>{
   if(!marker&&!u&&!(uncoded&&offset>0&&/\s/.test(source[offset-1])))return raw;
   if(!marker&&offset>0&&/[a-z0-9]/i.test(source[offset-1]))return raw;
   if(u)units.add(u);
   if(both&&!raw.includes('各')){issues.add('左右件未注明每侧用量');unclearAmount=true;}
   const amount=Number(n);
   if(!(amount>0&&amount<=1e9&&hasIeCostPrecision(amount))){issues.add('用量无效');unclearAmount=true;}
   else amounts.add(amount);
   return ' ';
  });
 let name=cleanName(label.replace(/(?:物料编码|料号|图号|编号|编码|part\s*(?:no\.?|number))\s*[:=]?\s*$/i,'')
  .replace(/^\s*(?:物料名称|品名|名称)\s*[:=]?\s*/,''));
 const trailing=name.match(/(?:^|[\s,:(\[])([a-z]+|[\p{Script=Han}]{1,2})[)\]]?$/iu);
 if(trailing&&knownUnit.test(trailing[1])){units.add(trailing[1]);name=cleanName(name.slice(0,trailing.index));}
 if(/^[\d\s.+-]+$/.test(name))name='';
 if(name.length>500){issues.add('标注名称过长');name='';}
 return {name,units,amounts,issues,unclearUnit:false,unclearAmount};
}

type Item=ReturnType<typeof mark>&{code:string;source:string;standard?:DeskStandard};
function append(items:Map<string,Item>,incoming:Item){
 const key=incoming.code?'code:'+incoming.code:'name:'+bomKey(incoming.name);
 const item=items.get(key);
 if(!item){
  if(items.size>=1000)throw Error('DXF 配件超过 1000 行，请拆分后导入。');
  items.set(key,incoming);
  return;
 }
 item.issues.add('重复标注已合并，未累加用量');
 for(const issue of incoming.issues)item.issues.add(issue);
 for(const n of incoming.amounts)item.amounts.add(n);
 for(const u of incoming.units)item.units.add(u);
 if(item.name&&incoming.name&&bomKey(item.name)!==bomKey(incoming.name))item.issues.add('同编码名称冲突');
 if(!item.name)item.name=incoming.name;
 item.unclearAmount||=incoming.unclearAmount;
 item.unclearUnit||=incoming.unclearUnit;
 item.source=(item.source+'；'+incoming.source).slice(0,380);
}

function material(item:Item,index:number):IncomingMaterial{
 const {code,issues,standard,amounts,units}=item;
 const name=issues.has('同编码名称冲突')?'':item.name;
 if(amounts.size>1)issues.add('用量冲突');
 if(units.size>1){item.unclearUnit=true;issues.add('单位冲突');}
 const unit=item.unclearUnit?'':unique(units)??'';
 const usage=item.unclearAmount||item.unclearUnit?null:unique(amounts)??null;
 if(!name)issues.add('待补名称');
 if(!unit)issues.add('待补单位');
 if(usage===null)issues.add('待补用量');
 const warning=[...issues].join('，');
 return {row:{id:'import-'+index,name,materialCode:code,unit,unitStatus:unit?'confirmed':'unknown',candidateUnit:'',alternateUnit:'',
  usage,coefficient:1,specification:'',abbr:standard?.abbr??'',basePrice:null,tool:null,bidA:null,bidB:null,
  note:('图纸标注 '+item.source+(warning?'。'+warning:'')).slice(0,500)},position:'',supply:'',slot:standard?.slot??'',launch:standard?.launch??'',
  ...(warning?{warning}:{})};
}

export function readDxfMaterials(filename:string,bytes:Uint8Array,model:string,standards:DeskStandard[]):IncomingMaterial[]{
 const byCode=new Map<string,DeskStandard[]>(),byName=new Map<string,DeskStandard[]>();
 for(const entry of standards){
  const name=bomKey(entry.name);
  byName.set(name,[...byName.get(name)??[],entry]);
  if(entry.code){
   const code=codeKey(entry.code);
   byCode.set(code,[...byCode.get(code)??[],entry]);
  }
 }
 const items=new Map<string,Item>();
 function add(label:string,fragment:string,code='',both=false){
  const fields=mark(fragment,both,!code);
  const named=byName.get(bomKey(fields.name))??[];
  const base=code.replace(/-[LR]$/,'');
  const coded=code?byCode.get(code)??byCode.get(base)??[]:[];
  if(!code&&!named.length)return;
  const matches=coded.length?coded:named.filter(s=>!code||!s.code||codeKey(s.code)===code);
  const standard=matches.length===1?matches[0]:undefined;
  if(matches.length>1||!standard&&named.length){
   fields.issues.add('配件清单匹配不唯一或编码不符');
   fields.unclearUnit=true;
  }
  if(standard){
   if(fields.name&&bomKey(fields.name)!==bomKey(standard.name))fields.issues.add('标注名称与清单不一致');
   fields.name=standard.name;
   if(!code&&standard.code)code=codeKey(standard.code);
  }
  const reference=certainUnit(standard?.unit??'');
  const units=[...fields.units];
  fields.units.clear();
  for(const u of units){
   if(reference&&bomKey(reference)===bomKey(u))fields.units.add(reference);
   else if(!knownUnit.test(u)){fields.issues.add('标注单位不明');fields.unclearUnit=true;}
   else fields.units.add(/^[a-z]+$/i.test(u)?u.toUpperCase():u);
  }
  if(reference)fields.units.add(reference);
  append(items,{...fields,code,standard,source:label.slice(0,380)});
 }
 let hasModel=false;
 function checkModel(value:string){
  if(modelKey(value)!==modelKey(model))throw Error('DXF 款号与当前报价不一致。');
  hasModel=true;
  return '';
 }
 for(const label of annotations(bytes)){
  const body=label.replace(/(?:款号|\bMODEL)\s*[:=]\s*(DN[- ]?\d{4,6}[a-z]{0,4}|[a-z0-9_-]+)/gi,(_,m)=>checkModel(m))
   .replace(modelCode,(_,m)=>checkModel('DN'+m)).trim();
  if(!body)continue;
  const codes=[...body.matchAll(partCode)].filter(m=>!/^DN[-\s]?\d/i.test(m[0]));
  if(!codes.length){add(label,body);continue;}
  let prefix=body.slice(0,codes[0].index);
  for(const [i,m] of codes.entries()){
   const next=codes[i+1];
   const between=body.slice(m.index+m[0].length,next?.index);
   // 同一标注里可能连续写了多种配件，数量只属于当前料号。
   let cut=between.length;
   if(next){
    const first=between.matchAll(quantity).next().value;
    const sep=between.search(/[,;、|]/);
    if(first&&/^[\s(,;:]*$/.test(between.slice(0,first.index))){
     cut=first.index+first[0].length;
     if(between[cut]===')')cut++;
    }else cut=sep>=0?sep:0;
   }
   const fragment=prefix+' '+between.slice(0,cut);
   const base=codeKey(m[4]||m[1]+'-'+m[2]+m[3]);
   const sides=new Set([m[5]||'',m[6]||m[5]||''].map(s=>s.toUpperCase()));
   for(const side of sides)add(label,fragment,base+(side?'-'+side:''),sides.size>1);
   prefix=between.slice(cut);
  }
 }
 if(!hasModel)for(const m of plain(filename).matchAll(modelCode))checkModel('DN'+m[1]);
 if(!items.size)throw Error('DXF 未识别到配件编码或清单中的名称。请使用带文字标注的图纸，轮廓和扫描图可手工补录。');
 return Array.from(items.values(),material);
}
