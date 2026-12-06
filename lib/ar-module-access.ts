import {all,clean,personnelTypeOf,type Entity,type Member,type State} from './domain';

export type ArModuleAccess={allowed:boolean;admin:boolean;teamIds:string[];teamNames:string[];readOnly:boolean;scopeKey:string};
const ids=(value:unknown):string[]=>Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'):[];

/** Phase one uses live business rosters. Old overview grants cannot admit outsiders. */
export function arModuleAccess(s:State,m:Member):ArModuleAccess{
 const internal=m.active&&m.role!=='supplier'&&personnelTypeOf(m)==='internal';
 // username is supplied by authenticated local-account binding, never a display name.
 const username=clean(m.username).toLowerCase();
 const admin=!!internal&&(username==='ivy'||m.role==='admin'&&['admin','it_admin'].includes(username));
 const teams=internal?all(s,'customer_project_team').filter(t=>t.active===true&&['leaderIds','salesMemberIds','serviceMemberIds'].some(k=>ids(t[k]).includes(m.id))):[];
 const teamIds=teams.map(t=>t.id).sort(),allowed=admin||teamIds.length>0;
 const readOnly=all(s,'ar_access_grant').some(g=>g.active===true&&g.memberId===m.id&&g.readOnly===true);
 return {allowed,admin,teamIds,teamNames:teams.map(t=>clean(t.name)),readOnly,scopeKey:JSON.stringify([m.id,m.role,allowed,admin,teams.map(t=>[t.id,ids(t.customerIds).sort(),...['leaderIds','salesMemberIds','serviceMemberIds'].map(k=>ids(t[k]).includes(m.id))]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),readOnly])};
}
export const arModuleAdmin=(s:State,m:Member)=>arModuleAccess(s,m).admin;
/** A local actor copy for AR operations only; never change the member or other modules. */
export function arModuleActor(s:State,m:Member):Member{
 const scope=arModuleAccess(s,m);if(scope.admin)return {...m,role:'admin'};
 if(m.role!=='admin')return m;
 const sales=all(s,'customer_project_team').some(t=>scope.teamIds.includes(t.id)&&[...ids(t.leaderIds),...ids(t.salesMemberIds)].includes(m.id));
 return {...m,role:sales?'sales':'clerk'};
}
export function arModuleCustomerAllowed(s:State,m:Member,customerId:string,teamId=''){
 const access=arModuleAccess(s,m);if(!access.allowed)return false;if(access.admin)return true;
 return all(s,'customer_project_team').some(t=>access.teamIds.includes(t.id)&&(!teamId||t.id===teamId)&&ids(t.customerIds).includes(customerId));
}
/** Explicit project/source ownership takes precedence over shared customer membership. */
export function arModuleRecordAllowed(s:State,m:Member,row:Entity):boolean{
 const scope=arModuleAccess(s,m);if(!scope.allowed)return false;if(scope.admin)return true;
 const seen=new Set<string>(),teams=new Set<string>(),customers=new Set<string>();
 function visit(record:Entity,customerId:string):boolean{
  customerId=clean(record.customerId)||customerId;if(!arModuleCustomerAllowed(s,m,customerId))return false;customers.add(customerId);
  for(const key of ['attributionTeamIdSnapshot','attributionTeamId','teamId'])if(clean(record[key])){const id=clean(record[key]);if(!scope.teamIds.includes(id))return false;teams.add(id);}
  if(record.id){if(seen.has(record.id))return true;seen.add(record.id);}
  const references=[record.projectId,record.chargeId,record.sourceChargeId,record.targetChargeId,record.caseId,record.documentId,record.receiptId,record.orderId,...ids(record.chargeIds),...ids(record.adjustmentIds),...ids(record.noticeIds)].filter(Boolean);
  const linked=references.map(id=>s.records.find(r=>r.id===id)).filter((r):r is Entity=>!!r);
  if(record.kind==='project_receipt')linked.push(...all(s,'project_allocation').filter(a=>a.receiptId===record.id),...all(s,'project_payment_notice').filter(a=>a.receiptId===record.id));
  return linked.every(r=>visit(r,customerId))&&(!Array.isArray(record.lines)||record.lines.every((line:Entity)=>visit(line,customerId)));
 }
 if(!visit(row,clean(row.customerId)))return false;if(teams.size)return true;
 // No reliable source ownership: a shared customer's unassigned record stays with administrators.
 return [...customers].every(customerId=>{const groups=all(s,'customer_project_team').filter(t=>t.active===true&&ids(t.customerIds).includes(customerId));return groups.length>0&&groups.every(t=>scope.teamIds.includes(t.id));});
}
export const arPendingMessage='请联系管理员开通';
