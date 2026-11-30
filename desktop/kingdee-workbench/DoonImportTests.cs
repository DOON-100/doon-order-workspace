using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;

namespace DoonPanelPreview {
 internal static class DoonImportTests {
  static int count;
  static void Check(bool ok,string name){count++;if(!ok)throw new Exception("Doon import test failed: "+name);}
  static void Reject(string message,Action action){
   try{action();}
   catch(InvalidDataException ex){Check(ex.Message.Contains(message),ex.Message);return;}
   throw new Exception("Doon import should reject: "+message);
  }
  static OrderDraft Draft(OrderContext ctx,int order,int items,int bill=0){
   var draft=ExportTests.Draft(ctx);
   draft.SourceHash="synthetic-"+order;
   draft.AddLoss=false;
   var item=draft.Lines.Single();
   draft.Lines.Clear();
   for(int i=1;i<=5;i++){
    var line=PriceParser.Json.Deserialize<OrderLine>(PriceParser.Json.Serialize(item));
    line.BillNo=line.Source.Pi="TEST-"+(bill==0?order:bill);
    line.Po=line.Source.Po="CUSTOMER-"+order;
    line.Source.Hash=draft.SourceHash;
    line.Source.Row=i+8;
    line.Drawing=line.Source.Drawing=line.Source.RawDrawing="DN"+(9000+items*10+i);
    line.Color=line.Source.Color="C"+i;
    line.Id=line.Source.Id="ROW-"+order+"-"+i;
    line.Quantity=line.Source.Quantity=i.ToString();
    line.UseManualPrice=true;line.ManualPrice="12.50";line.ManualCurrency="USD";line.Note="合成单价核对";
    draft.Lines.Add(line);
   }
   return draft;
  }
  static AccountDownloadSnapshot Snapshot(OrderContext ctx,OrderDraft draft){
   return new AccountDownloadSnapshot{Draft=draft,Context=ctx,Sales=OrderFlow.Preview(draft,ctx),Products=ProductFlow.Preview(draft,ctx)};
  }
  static SourceSheet Read(ZipArchive pack,string name){
   using(var mem=new MemoryStream()){
    using(var source=pack.GetEntry(name).Open())source.CopyTo(mem);
    return XlsxSource.Read(mem.ToArray())[0];
   }
  }
  public static int Run(){
   count=0;
   var ctx=ExportTests.Context();
   var orders=Enumerable.Range(1,4).Select(i=>Snapshot(ctx,Draft(ctx,i,i))).ToArray();
   var single=DoonImportTables.Merge(new[]{orders[0]});
   Check(single.BillCount==1&&single.SalesRows.Count==5&&single.ProductRows.Count==5,"single source produces both templates");
   var batch=DoonImportTables.Merge(orders);
   Check(batch.BillCount==4&&batch.SalesRows.Count==20&&batch.ProductRows.Count==20,"four five-line orders produce two twenty-line workbooks");
   var bytes=batch.Pack(template=>ExportTests.Template(template.Kind));
   using(var input=new MemoryStream(bytes))using(var zip=new ZipArchive(input,ZipArchiveMode.Read)){
    Check(zip.Entries.Count==2,"bundle contains two Doon workbook files");
    var sales=Read(zip,AccountDownloads.FileName("doon","sales"));
    var products=Read(zip,AccountDownloads.FileName("doon","material"));
    Check(sales.LastRow==23&&products.LastRow==23,"both workbooks contain 20 data rows");
    foreach(var pair in new[]{new{Kind="sales",Sheet=sales,Width=15},new{Kind="material",Sheet=products,Width=10}}){
     var original=XlsxSource.Read(ExportTests.Template(pair.Kind))[0];
     Check(Enumerable.Range(1,3).All(row=>Enumerable.Range(1,pair.Width).All(col=>pair.Sheet.Get(row,col).Value==original.Get(row,col).Value)),"all template header cells preserved "+pair.Kind);
    }
    for(int i=0;i<20;i++){
     int row=i+4;
     Check(sales.Get(row,1).Value=="TEST-"+(i/5+1)&&sales.Get(row,11).Format=="0.0000"&&sales.Get(row,11).Type=="n","keeps distinct bill numbers and numeric price precision");
     Check(sales.Get(row,8).Value==products.Get(row,1).Value,"sales detail refers to the matching product");
    }
   }
   var sameItems=Snapshot(ctx,Draft(ctx,5,1));
   Check(DoonImportTables.Merge(new[]{orders[0],sameItems}).ProductRows.Count==5,"consistent repeated items are emitted once");
   sameItems.Products.Rows[0].Input.Warehouse="另一个商品仓";
   Reject("导入资料不一致",()=>DoonImportTables.Merge(new[]{orders[0],sameItems}));
   var duplicate=Snapshot(ctx,Draft(ctx,6,6,1));
   Reject("单据编号重复",()=>DoonImportTables.Merge(new[]{orders[0],duplicate}));
   var wrongHeader=Snapshot(ctx,Draft(ctx,8,8));
   wrongHeader.Sales.Lines[1].BillNo=wrongHeader.Sales.Lines[0].BillNo.ToLowerInvariant();
   Reject("表头信息不一致",()=>DoonImportTables.Merge(new[]{wrongHeader}));
   Reject("重复选择",()=>DoonImportTables.Merge(new[]{orders[0],orders[0]}));
   var pending=Draft(ctx,7,7);pending.Settings.Salesperson="";
   Reject("业务员",()=>DoonImportTables.Merge(new[]{orders[0],Snapshot(ctx,pending)}));
   var existing=orders[0].Products.Rows.First().Input;
   ctx.Materials.Add(new MaterialRow{Code=existing.Code,Values=new Dictionary<string,string>{{"物料名称",existing.Name},{"基本单位",existing.Unit},{"物料分类",existing.ProductClass}}});
   var known=DoonImportTables.Merge(new[]{Snapshot(ctx,orders[0].Draft)});
   Check(known.ExistingProductCount==1&&known.SalesRows.Count==5&&known.ProductRows.Count==4,"existing material is reused in sales and omitted from product creation");
   return count;
  }
 }
}
