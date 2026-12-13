export function inventoryJson(data) {
 const fields=Object.entries(data).map(([key,value])=>{
  const rows=Array.isArray(value)&&value.length&&['sourceFiles','endpoints','processContracts','dynamicClientPrefixes'].includes(key);
  const text=rows?'[\n'+value.map(row=>'    '+JSON.stringify(row)).join(',\n')+'\n  ]':JSON.stringify(value);
  return '  '+JSON.stringify(key)+': '+text;
 });
 return '{\n'+fields.join(',\n')+'\n}\n';
}
