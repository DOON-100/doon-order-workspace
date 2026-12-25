export type SupplierIdentity={code:string;name:string;alias:string;active:boolean};

const key=(s:string)=>s.normalize('NFKC').toUpperCase().replace(/\s+/g,'');
type Index=Map<string,Set<SupplierIdentity>>;
function index(map:Index,value:string,row:SupplierIdentity){
 const k=key(value);
 if(!k)return;
 if(!map.has(k))map.set(k,new Set());
 map.get(k)!.add(row);
}

// 编号优先，名称和简称只在唯一命中时带出。未建档的供应商仍可按原流程手填。
export function supplierMatcher(suppliers:SupplierIdentity[]){
 const codes:Index=new Map(),names:Index=new Map(),aliases:Index=new Map();
 for(const row of suppliers){
  index(codes,row.code,row);index(names,row.name,row);index(aliases,row.alias,row);
 }
 return (name='',code=''):{match?:SupplierIdentity;issue?:string}=>{
  const full=names.get(key(name)),known=full??aliases.get(key(name));
  const rows=codes.get(key(code))??known;
  if(!rows)return {};
  if(rows.size!==1)return {issue:'供应商编号或简称不唯一，请核对供应商档案。'};
  const [match]=rows;
  if(!match.active)return {issue:'该供应商已停用，请核对供应商档案。'};
  if(name&&!known?.has(match)||code&&match.code&&key(code)!==key(match.code))
   return {issue:'供应商编号和名称与档案不一致。'};
  return {match};
 };
}
