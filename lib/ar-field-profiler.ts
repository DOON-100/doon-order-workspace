import * as XLSX from 'xlsx';
import {openWorkbook,sha} from './workbooks';
import {arCanonicalOption,arHeaderKey,arOptionFieldOf,type ArFieldCandidate} from './ar-field-options';
type Header={hash:string;sheet:string;column:string;header:string;group:string;field:ReturnType<typeof arOptionFieldOf>|null;role:'choice'|'variable'|'reference'|'unmapped';format:string};
/** Bounded, deterministic extraction. It never evaluates formulas or opens external links. */
export async function profileArFieldWorkbooks(inputs:{filename:string;bytes:ArrayBuffer}[]){
 const sources:{filename:string;hash:string;sheets:string[]}[]=[],headers:Header[]=[],groups=new Map<string,ArFieldCandidate>();
 const add=(field:NonNullable<Header['field']>,raw:string,hash:string,sheet:string,column:string,row:number,dictionary=false)=>{
  const value=arCanonicalOption(field,raw);if(!value)return;const key=field+'|'+value.normalize('NFKC').toLowerCase();
  let c=groups.get(key);if(!c){c={field,value,aliases:[],count:0,dictionary:false,sourceRefs:[]};groups.set(key,c);}c.count++;c.dictionary||=dictionary;if(!c.aliases.includes(raw)&&raw!==value)c.aliases.push(raw);
  let ref=c.sourceRefs.find(r=>r.hash===hash&&r.sheet===sheet&&r.column===column);if(!ref){ref={hash,sheet,column,rows:[]};c.sourceRefs.push(ref);}ref.rows.push(row);
 };
 for(const input of inputs){
  const hash=await sha(input.bytes),book=openWorkbook(input.bytes,{maxBytes:20*1024*1024,cellNF:true});sources.push({filename:input.filename,hash,sheets:book.SheetNames});
  const technical=new Map<number,NonNullable<Header['field']>>();
  for(const name of book.SheetNames){
   const metadata=book.Workbook?.Sheets?.find(s=>s.name===name);if(metadata?.Hidden)continue;
   const sheet=book.Sheets[name],cells=Object.entries(sheet).filter(([a,c])=>/^[A-Z]+\d+$/.test(a)&&c&&(c.v!==undefined||c.f)),byRow=new Map<number,[string,XLSX.CellObject][]>();
   for(const [a,c] of cells){const p=XLSX.utils.decode_cell(a);if(p.r>=10000||p.c>=300)throw new Error('实际字段超出 10000 行或 300 列，未截断处理');const list=byRow.get(p.r)||[];list.push([a,c]);byRow.set(p.r,list);}
   let headerRow=0,best=-1;for(const [n,row] of byRow)if(n<20){const score=row.reduce((sum,[,c])=>sum+(arOptionFieldOf(String(c.v??''))?2:0),0);if(score>best||score===best&&score>0){best=score;headerRow=n;}}
   const columns=new Set(cells.map(([a])=>XLSX.utils.decode_cell(a).c));
   for(const col of [...columns].sort((a,b)=>a-b)){
    const letter=XLSX.utils.encode_col(col),cell=sheet[letter+(headerRow+1)],body=cells.filter(([a])=>{const p=XLSX.utils.decode_cell(a);return p.c===col&&p.r>headerRow;});
    const label=String(cell?.v??'').trim()||(body.some(([,c])=>/DISPIMG/i.test(c.f||''))?'未命名图片凭证列 '+letter:'未命名字段 '+letter),field=arOptionFieldOf(label)||null;
    const variable=/金额|余额|应收|已收|预收|核销|额度|占用|超额|比例|汇率|数量|天数|日期|时间|amount|debit|charges|date|exchangerate/i.test(label),role:Header['role']=field?'choice':variable?'variable':/invoice|单据编|交易号|票据号|订单|PO|PL/i.test(label)?'reference':'unmapped';
    const previous=String(sheet[letter+headerRow]?.v??'').trim(),format=body.find(([,c])=>c.z&&c.z!=='General')?.[1].z||cell?.z||'General';
    headers.push({hash,sheet:name,column:letter,header:label,group:headerRow>0&&previous!==label?previous:'',field,role,format:String(format)});
    if(field&&label.includes('#'))technical.set(col,field);
    if(field)for(const [a,c] of body)if(!c.f&&c.t!=='e'&&c.v!==undefined&&c.v!==null&&String(c.v).trim())add(field,c.t==='s'?String(c.v):c.w||String(c.v),hash,name,letter,XLSX.utils.decode_cell(a).r+1);
   }
  }
  for(const meta of book.Workbook?.Sheets||[])if(meta.Hidden){
   const name=meta.name;if(!name)continue;const sheet=book.Sheets[name];if(!sheet)continue;
   // Kingdee's named validation dictionaries use the same physical column as their technical main header.
   const named=(book.Workbook?.Names||[]).some(n=>n.Ref?.includes(name));if(!named)continue;
   for(const [a,c] of Object.entries(sheet) as [string,XLSX.CellObject][])if(/^[A-Z]+\d+$/.test(a)&&c?.v!==undefined&&!c.f&&c.t!=='e'){
    const pos=XLSX.utils.decode_cell(a),field=technical.get(pos.c);if(field)add(field,String(c.v),hash,name,XLSX.utils.encode_col(pos.c),pos.r+1,true);
   }
  }
 }
 if(headers.length>2000||groups.size>10000)throw new Error('原字段或候选数量超过可维护范围，未静默截断');
 const candidates=[...groups.values()].filter(c=>c.count>=2||c.dictionary);
 return {format:'doon-ar-field-catalog-v1' as const,sources,headers,candidates};
}
