import type {SalesOrderSourceLine} from './sales-order-sources';

export function colorEntries(line:SalesOrderSourceLine){
 const occurrences=new Map<string,number>();
 return line.colorFields.map(field=>{
  const identity=JSON.stringify([field.sourceColumn,field.sourceLabel,field.standardZh,field.standardEn,field.qualifier,field.status]);
  const occurrence=occurrences.get(identity)||0;occurrences.set(identity,occurrence+1);
  return {key:identity+':'+occurrence,field};
 });
}
