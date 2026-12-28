import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function loadQuoteSchema(){
 const bundle=await build({
  stdin:{
   contents:"export {ieQuoteInput} from './ie-quote-input'; export {calculateIeQuote} from './ie-quote-calculation';",
   resolveDir:fileURLToPath(new URL('../../lib/',import.meta.url))
  },
  bundle:true,write:false,platform:'node',format:'esm'
 });
 return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
}
let schema;

// 在合成库中还原旧版已存草稿及其版本，后续修改、附件、复核仍必须走业务接口。
export async function historicalIeQuoteRecords({account,member,fields,id='ie_history_'+randomUUID(),policyVersion=1}){
 const {ieQuoteInput,calculateIeQuote}=await (schema??=loadQuoteSchema());
 const input=ieQuoteInput.parse(fields);
 assert(!input.id&&!input.version);
 assert.equal(input.customerAccountId,account.id);
 assert(member.id&&member.name);
 const at='2026-10-20T00:00:00.000Z';
 const quote={
  ...input,id,kind:'ie_quote',version:1,revision:1,status:'draft',
  customerName:account.customer,customerCode:account.customerCode,preparedByIds:[member.id],
  policyVersion,requiredReviewMemberId:'',costs:calculateIeQuote(input),attachmentRefs:[],
  createdAt:at,createdBy:member.name,createdById:member.id,updatedAt:at,updatedBy:member.name,updatedById:member.id
 };
 const revision={
  id:'revision_'+id,kind:'ie_quote_revision',quoteId:id,version:1,revision:1,
  action:'创建工程报价草稿',updatedAt:at,updatedBy:member.name,snapshot:structuredClone(quote)
 };
 return [quote,revision];
}

export function historicalIeQuotes({ok,rawRecords,rawInsert}){
 return async (fields,user)=>{
  const preview=await ok('ie-quote-preview',fields,user);
  const records=rawRecords();
  const account=records.find(row=>row.kind==='customer_account'&&row.id===fields.customerAccountId);
  const member=user?records.find(row=>row.kind==='member'&&row.userId===user.userId):(await ok('data?scope=navigation')).me;
  const policyVersion=records.find(row=>row.kind==='ie_quote_policy').version;
  const [quote,revision]=await historicalIeQuoteRecords({account,member,fields,policyVersion});
  assert.deepEqual(JSON.parse(JSON.stringify(quote.costs)),preview.costs);
  rawInsert(quote);
  rawInsert(revision);
  return (await ok('ie-quote?id='+quote.id,undefined,user)).quote;
 };
}
