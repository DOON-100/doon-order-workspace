import {z} from 'zod';
import {clean,now,type Member,type State,type Entity} from './domain';
import {hasIeCostPrecision} from './ie-quote-calculation';
import {sha256Json} from './sha256';
import {AppError,audit,commit,json} from './store';
import {eligibleSupplier,externalInvitation,ownInvitation,publications,quoteFor,type QuoteRecord} from './srm-records';
import type {SrmData,SrmQuoteInput} from './srm-contract';

export function supplierData(s:State,m:Member){
 const supplier=eligibleSupplier(s,m);
 const invitations=supplier?publications(s).flatMap(publication=>publication.invitations
  .filter(invitation=>invitation.supplierId===supplier.id)
  .map(invitation=>externalInvitation(publication,invitation,quoteFor(s,invitation)))):[];
 return json({userId:m.userId,company:clean(supplier?.name),canQuote:!!supplier,invitations} satisfies SrmData);
}

const id=z.string().min(1).max(120);
const positive=z.number().finite().positive().max(1e8).refine(hasIeCostPrecision);
const quoteInput=z.object({
 id,version:z.number().int().positive().safe(),quoteVersion:z.number().int().nonnegative().safe(),
 expectedUserId:z.string().min(1).max(200).optional(),token:z.string().uuid(),prices:z.array(z.object({
  id,unitPrice:positive.nullable(),moldFee:z.number().finite().nonnegative().max(1e8).refine(hasIeCostPrecision).nullable(),
  moq:positive.nullable(),leadDays:z.number().int().positive().safe().nullable(),note:z.string().trim().max(1000)
 }).strict()).min(1).max(1000)
}).strict();

export async function saveQuote(s:State,m:Member,body:unknown,submit:boolean){
 if(!eligibleSupplier(s,m))throw new AppError('此账号尚未获得企业报价权限。',403);
 const parsed=quoteInput.safeParse(body);
 if(!parsed.success)throw new AppError('请核对报价行、价格和交期。数量与金额最多六位小数，交期为正整数天。');
 const input:SrmQuoteInput=parsed.data;
 if(input.expectedUserId&&input.expectedUserId!==m.userId)throw new AppError('当前账号已更换，请重新载入工作台。',409);
 const {publication,invitation}=ownInvitation(s,m,input.id);
 const previous=quoteFor(s,invitation);
 const fingerprint=await sha256Json({submit,memberId:m.id,input});
 if(previous?.token===input.token){
  if(previous.fingerprint!==fingerprint)throw new AppError('同一请求编号的内容已变化，请刷新核对。',409);
  return json(externalInvitation(publication,invitation,previous));
 }
 if(previous?.receipt)throw new AppError('报价已提交，请查看原回执。',409);
 if(publication.version!==input.version||(previous?.version??0)!==input.quoteVersion)
  throw new AppError('询价或报价版本已变化，请刷新后核对。',409);
 const rows=new Map(input.prices.map(row=>[row.id,row]));
 if(rows.size!==input.prices.length||rows.size!==invitation.items.length)throw new AppError('请核对全部受邀物料，不能漏报或重复填报。');
 const prices=invitation.items.map(item=>{
  const price=rows.get(item.id);
  if(!price)throw new AppError('报价行不在本次邀请范围内。',403);
  if(submit){
   const missing=price.unitPrice===null?'单价':price.moldFee===null?'模具费':price.moq===null?'起订量':price.leadDays===null?'交期':'';
   if(missing)throw new AppError('第 '+item.lineNo+' 行「'+item.name+'」缺少'+missing+'。');
  }
  return price;
 });
 const at=now();
 if(Date.parse(at)>=Date.parse(publication.deadline))throw new AppError('询价已截止，不能保存或提交。',409);
 const receipt=submit?{receiptNo:'RCP-'+crypto.randomUUID().toUpperCase(),submittedAt:at,submittedBy:m.name}:null;
 const next:QuoteRecord={
  id:'srm_quote_'+invitation.id,kind:'srm_quote',invitationId:invitation.id,supplierId:invitation.supplierId,
  version:input.quoteVersion+1,savedAt:at,savedBy:m.id,prices,receipt,token:input.token,fingerprint
 };
 // Keep supplier draft contents out of employee-visible audit history and notifications.
 const records:Entity[]=[next];
 if(receipt){
  records.push({
   id:'srm_notice_'+invitation.id,kind:'srm_notice',recipientId:publication.publishedBy,publicationId:publication.id,
   rfqNo:publication.rfqNo,company:invitation.company,submittedAt:at,receiptNo:receipt.receiptNo
  },audit(m,next,null,'正式提交 SRM 报价','SRM',{kind:next.kind,id:next.id,version:next.version,receiptNo:receipt.receiptNo}));
 }
 await commit(s.revision,records);
 return json(externalInvitation(publication,invitation,next));
}
