import {z} from 'zod';
import {businessTeamData,ungroupedBusinessTeam} from './business-team-scope';
import {all,clean,newId,now,recordOfKind,type Entity,type Member,type State} from './domain';
import type {DeskCustomer} from './ie-desk-management';
import {AppError,audit} from './store';

export const prospectName=z.string().max(120).regex(/^[^\p{Cc}\p{Cf}]*$/u)
 .transform(value=>clean(value).replace(/\s+/g,' ')).pipe(z.string().min(1).max(120));
const key=(value:unknown)=>clean(value).replace(/\s+/g,'').toUpperCase();
const codeFor=(id:string)=>'LS-'+id.slice(-10).toUpperCase();
const conflict=()=>new AppError('请在授权客户中按名称或编号选择。若无可选项，请核对工作组、客户状态及编号是否缺失或重复。',409);

// 临客归报价工作台单独管理。没有选择具体工作组时，新建的临客归入未分组。
export function visibleProspects(s:State,m:Member,teamId:string){
 const records=all(s,'ie_quote_prospect');
 const visible=new Map<string,DeskCustomer>();
 if(!records.length)return visible;
 const allowed=new Set(teamId?[teamId]:[
  ungroupedBusinessTeam,...businessTeamData(s,m,true).teams.filter(team=>team.active).map(team=>team.id)
 ]);
 for(const row of records){
  if(!allowed.has(row.teamId)||row.version!==1||row.customerCode!==codeFor(row.id)||!prospectName.safeParse(row.customer).success)continue;
  if(row.teamId!==ungroupedBusinessTeam&&recordOfKind(s,'customer_project_team',row.teamId)?.active!==true)continue;
  visible.set(row.id,{id:row.id,customer:row.customer,customerCode:row.customerCode,prospect:true});
 }
 return visible;
}

export function resolveProspect(s:State,m:Member,teamId:string,visible:Map<string,DeskCustomer>,customer:string,batch:Entity[]){
 const name=key(customer);
 const accounts=all(s,'customer_account'),prospects=all(s,'ie_quote_prospect');
 // 在完整目录中查重，不能通过切换工作组绕开正式主档或复用别组的身份。
 if(accounts.some(row=>key(row.customer)===name||key(row.customerCode)===name)||
    prospects.some(row=>key(row.customerCode)===name))throw conflict();
 const matches=prospects.filter(row=>key(row.customer)===name);
 if(matches.length){
  const existing=visible.get(matches[0].id);
  if(matches.length!==1||!existing?.prospect)throw conflict();
  return existing;
 }
 if(teamId&&teamId!==ungroupedBusinessTeam&&recordOfKind(s,'customer_project_team',teamId)?.active!==true)
  throw new AppError('请切换到启用的工作组后再新建客户。',403);
 const id=newId('ie_prospect'),customerCode=codeFor(id);
 if([...accounts,...prospects].some(row=>key(row.customerCode)===customerCode||key(row.customer)===customerCode))throw conflict();
 const record={id,kind:'ie_quote_prospect',customerCode,customer,version:1,teamId:teamId||ungroupedBusinessTeam,
  createdAt:now(),createdById:m.id};
 batch.push(record,audit(m,record,null,'新建报价临时客户','报价工作台',{kind:record.kind,version:record.version}));
 return {id,customer,customerCode,prospect:true};
}
