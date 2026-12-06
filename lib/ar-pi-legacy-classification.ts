/** Deterministic source classification. Receipt-document codes and payment approval are not PI types. */
export const legacyPiRuleVersion='hsbc-pi-classification-v1';
export type LegacyPiType='prepayment'|'receivable'|'mixed'|'unclassified';
type Row=Record<string,any>;
const normalize=(v:unknown)=>String(v??'').normalize('NFKC').trim();
export function legacyOrderKeys(value:unknown):string[]{
 const text=normalize(value).toUpperCase().replace(/[‐‑–—]/g,'-');
 const codes=text.match(/20\d{2}\s*-\s*C[A-Z0-9]+\s*-\s*(?:YB\s*-\s*)?\d{1,6}(?!\d)/g);
 if(codes?.length)return [...new Set(codes.map(v=>'order:'+v.replace(/\s/g,'')))];
 const raw=text.replace(/^(?:PO|PL|PI)\s*[#：:]\s*/,'').replace(/\s+/g,' ');
 return raw.length>=4&&raw.length<=240&&/\d/.test(raw)&&!/[\n,，;；&]/.test(raw)&&!/(?:样品|费用|退|模具|sample|fee|credit|return|^0+$|#N\/A)/i.test(raw)?['reference:'+raw]:[];
}
export function classifyLegacyNote(value:unknown):{type:LegacyPiType;reason:string;percent:number|null;extraCharges:boolean}{
 const note=normalize(value),deposit=/\b(?:deposit|depoist|down[\s-]*payment|pre[\s-]*payment|advance(?:\s+payment)?|up[\s-]*front)\b|预收|预付|订金|定金/i.test(note),balance=/\bbalance(?=\b|\d)|尾款|余款/i.test(note),before=/\b(?:pay(?:ment)?\s+)?before\s+shipp?[;\s-]*ing\b|发货前.*(?:付|款)|出货前.*(?:付|款)/i.test(note);
 const extraCharges=/shipping\s+cost|freight|mou?ld|tooling|credit|deduct|discount|客诉|运费|模具|折让|冲减/i.test(note);
 if(deposit&&!balance&&((note.match(/\d+(?:\.\d+)?\s*%/g)||[]).length>1||/deposit\s*[,;，；]\s*(?:the\s+)?(?:rest|remainder)/i.test(note)))return {type:'mixed',reason:'同一说明列出订金及后续付款阶段，不把全部金额当作订金',percent:null,extraCharges};
 if(deposit&&balance){const balanceFirst=note.search(/balance|尾款|余款/i)<note.search(/deposit|预付|预收|订金|定金/i);if(balanceFirst&&/paid\s+deposit|deduct\w*.*deposit|已付.*(?:订金|定金)/i.test(note))return {type:'receivable',reason:'本次明确为尾款，定金仅为既往付款说明',percent:null,extraCharges};return {type:'mixed',reason:'同一说明包含预收与尾款阶段，不拆造重复PI',percent:null,extraCharges};}
 const type:LegacyPiType=deposit?'prepayment':balance?'receivable':before?'prepayment':'unclassified';
 const percent=note.match(type==='prepayment'?/(\d+(?:\.\d+)?)\s*%\s*(?:as\s+)?(?:deposit|depoist|down[\s-]*payment|pre[\s-]*payment|pay\s+(?:in\s+advance|before\s+shipping))|(?:订金|定金|预付)\s*(\d+(?:\.\d+)?)\s*%/i:/(\d+(?:\.\d+)?)\s*%\s*(?:balance|尾款)|(?:尾款|余款)\s*(\d+(?:\.\d+)?)\s*%/i);
 const p=percent?Number(percent[1]||percent[2]):null;
 return {type,reason:type==='prepayment'?'明确的订金、预付或出货前付款说明':type==='receivable'?'明确的尾款或余款说明':'原表未明确付款阶段，保留待分类',percent:p!==null&&p>0&&p<=100?p:null,extraCharges};
}
export function classifyLegacyPi(rows:Row[]){
 const evidence=rows.filter(r=>normalize(r.cells?.K?.value)).map(r=>({sheet:r.sheet,cell:r.cells.K.address,value:String(r.cells.K.value),...classifyLegacyNote(r.cells.K.value)}));
 const kinds=new Set(evidence.map(e=>e.type).filter(t=>t!=='unclassified'));
 const type:LegacyPiType=kinds.has('mixed')||kinds.has('prepayment')&&kinds.has('receivable')?'mixed':kinds.has('prepayment')?'prepayment':kinds.has('receivable')?'receivable':'unclassified';
 const keys=[...new Set(rows.flatMap(r=>legacyOrderKeys(r.cells?.C?.value)))];
 const percentages=[...new Set(evidence.filter(e=>e.type===type).map(e=>e.percent).filter((v):v is number=>v!==null))];
 const receiptReferences=rows.flatMap(r=>['O','P'].flatMap(col=>{const c=r.cells?.[col],value=normalize(c?.value);return /^YSKD-\d{6}-\d+$/i.test(value)||/^SKD-\d{6}-\d+$/i.test(value)?[{number:value,kind:value.toUpperCase().startsWith('YSKD')?'advance_receipt':'receipt',cell:c.address}]:[];}));
 return {type,ruleVersion:legacyPiRuleVersion,evidence,orderKeys:keys,percent:percentages.length===1?percentages[0]:null,extraCharges:evidence.some(e=>e.extraCharges),receiptReferences,issues:type==='unclassified'?['缺少明确付款阶段，未默认当作出货PI']:type==='mixed'?['同号PI包含多个付款阶段，保持单一票据及原金额']:[]};
}
/** Historical tail invoices are already net stage amounts. These links never subtract them again. */
export function planLegacyPrepaymentLinks(pis:Row[]){
 const deposits=pis.filter(p=>p.piType==='prepayment'),shipments=pis.filter(p=>p.piType==='receivable'),links:Row[]=[],issues:Row[]=[];
 for(const p of deposits){
  if(!p.customerId||!p.currency||!p.teamId||!p.legacyClassification?.orderKeys.length){issues.push({piId:p.id,reason:'客户、组别、币种或明确订单依据不足，未自动关联'});continue;}
  const keys=p.legacyClassification.orderKeys as string[];
  const peers=shipments.filter(r=>r.customerId===p.customerId&&r.teamId===p.teamId&&r.currency===p.currency&&r.seller===p.seller&&r.receivingEntity===p.receivingEntity&&r.legacyClassification?.orderKeys.some((k:string)=>keys.includes(k)));
  const sameOrderDeposits=deposits.filter(r=>r.customerId===p.customerId&&r.teamId===p.teamId&&r.currency===p.currency&&r.seller===p.seller&&r.receivingEntity===p.receivingEntity&&r.legacyClassification?.orderKeys.some((k:string)=>keys.includes(k)));
  const pct=p.legacyClassification.percent,parts=peers.map(r=>({pi:r,amount:null as number|null}));
  const unambiguous=keys.length===1&&sameOrderDeposits.length===1&&Number.isInteger(pct)&&pct>0&&pct<100&&!p.legacyClassification.extraCharges&&Number.isSafeInteger(p.faceAmountCents)&&p.faceAmountCents>0&&peers.length>0&&peers.every(r=>r.legacyClassification.orderKeys.length===1&&r.legacyClassification.percent===100-pct&&!r.legacyClassification.extraCharges&&Number.isSafeInteger(r.faceAmountCents)&&r.faceAmountCents>0);
  if(unambiguous){let sum=0;for(const part of parts){const n=BigInt(part.pi.faceAmountCents)*BigInt(pct),d=BigInt(100-pct);if(n%d!==BigInt(0)){sum=Infinity;break;}part.amount=Number(n/d);sum+=part.amount;}if(sum>p.faceAmountCents)for(const part of parts)part.amount=null;}
  for(const part of parts)links.push({prepaymentPiId:p.id,receivablePiId:part.pi.id,customerId:p.customerId,teamId:p.teamId,currency:p.currency,receivingEntity:p.receivingEntity,orderKeys:keys.filter(k=>part.pi.legacyClassification.orderKeys.includes(k)),mode:'historical_net_stage_reference',status:part.amount===null?'linked_pending_amount':'linked',reservedPrepaymentCents:part.amount,additionalDeductionCents:0,reason:part.amount===null?'同客户同订单已有明确关联，分摊金额不足以确定；保留原尾款金额，不二次扣减':'按原表明确的预收／尾款比例关联；原尾款已经是分期净额，不二次扣减'});
  if(!peers.length)issues.push({piId:p.id,reason:'尚未找到同客户同订单的出货／尾款PI，保留预收记录'});
 }
 return {links,issues};
}
