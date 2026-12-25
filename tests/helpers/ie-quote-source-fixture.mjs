export function sourceFixture(account,overrides={}){
 return {
  id:'synthetic-source-1',kind:'ie_quote_source',version:1,
  customerAccountId:account.id,customerCode:account.customerCode,customerName:account.customer,
  model:'SYN-SOURCE',color:'C01',drawingNo:'D-01',drawingVersion:'R1',quantity:100,basisOnly:false,
  filename:'synthetic-source.xlsx',sourceFilename:'synthetic-source.xlsx',sheet:'SYN-SOURCE',sheetIndex:1,sha256:'a'.repeat(64),
  precision:2,lossPercent:10,
  materials:[
   {id:'m1',name:'合成材料甲',specification:'SYN-A',usage:1,basePrice:6,coefficient:1,unit:'件',candidateUnit:'',alternateUnit:'',unitStatus:'confirmed'},
   {id:'m2',name:'合成材料乙',specification:'SYN-B',usage:1,basePrice:4,coefficient:1,unit:'',candidateUnit:'个',alternateUnit:'副',unitStatus:'conflict'}
  ],
  plating:{mode:'net',first:3,yieldPercent:null,rework:null,extra:null,scrap:null},
  labor:3,outsourcing:1,fixed:2,rack:1,fx:7,marginPercent:20,
  original:{material:10,loss:1,plating:3,cost:20,cny:25,usd:25/7},
  ...overrides
 };
}
