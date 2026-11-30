using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace DoonPanelPreview {
 internal sealed class DoonImportTables {
  public readonly List<object[]> SalesRows=new List<object[]>();
  public readonly List<object[]> ProductRows=new List<object[]>();
  public TemplateInfo SalesTemplate,ProductTemplate;
  public string Fingerprint;
  public int DraftCount,BillCount,ExistingProductCount;

  public static DoonImportTables Prepare(PriceStore store,IList<OrderDraft> selected){
   var saved=store.Drafts().ToDictionary(d=>d.Id);
   var contexts=new Dictionary<string,OrderContext>();
   var snapshots=new List<AccountDownloadSnapshot>();
   foreach(var order in selected){
    OrderDraft latest;
    if(!saved.TryGetValue(order.Id,out latest)||latest.Version!=order.Version)
     throw new InvalidOperationException("草稿已经变化，请重新打开订单核对。");
    AccountDownloads.VerifySource(store,latest);
    snapshots.Add(AccountDownloads.Snapshot(store,latest,"doon",contexts));
   }
   return Merge(snapshots);
  }

  internal static DoonImportTables Merge(IList<AccountDownloadSnapshot> orders){
   if(orders.Count==0)throw new InvalidDataException("请先选择订单。");
   var batch=new DoonImportTables{DraftCount=orders.Count,SalesTemplate=orders[0].Context.SalesTemplate,ProductTemplate=orders[0].Context.MaterialTemplate};
   var drafts=new HashSet<string>();
   var sourceRows=new HashSet<string>();
   var bills=new HashSet<string>();
   var existing=new HashSet<string>();
   var newProducts=new Dictionary<string,object[]>();
   foreach(var order in orders){
    var draft=order.Draft;
    if(draft.Account!="doon"||order.Context.Account!="doon")throw new InvalidDataException("导入资料仅支持度昂账套。");
    if(!order.Ready("sales")||!order.Ready("material")){
     string number=OrderBatch.Number(draft);
     var issues=order.Issues("sales").Concat(order.Issues("material")).Distinct().Take(5);
     throw new InvalidDataException((number==""?draft.File:number)+" · "+string.Join("；",issues));
    }
    if(!SameTemplate(batch.SalesTemplate,order.Context.SalesTemplate,"sales")||!SameTemplate(batch.ProductTemplate,order.Context.MaterialTemplate,"material"))
     throw new InvalidDataException("度昂模板已变化，请重新打开批次核对。");
    if(!drafts.Add(draft.Id))throw new InvalidDataException("同一订单草稿被重复选择。");
    foreach(var l in order.Sales.Lines){
     var source=l.Input.Source;
     if(!sourceRows.Add(draft.SourceHash+"\n"+source.Sheet+"\n"+source.Row))
      throw new InvalidDataException("同一订单原件行被重复选择，请核查重复草稿。");
    }
    foreach(var group in OrderExporter.SalesRows(draft,order.Sales.Lines).GroupBy(row=>PriceParser.Key((string)row[0]))){
     var first=group.First();
     if(group.Key==""||!bills.Add(group.Key))throw new InvalidDataException("不同订单的金蝶单据编号重复或为空："+first[0]);
     if(group.Any(row=>!row.Take(7).SequenceEqual(first.Take(7))))
      throw new InvalidDataException("同一单据编号的表头信息不一致："+first[0]);
     batch.SalesRows.AddRange(group);
    }
    existing.UnionWith(order.Products.ExistingCodes.Select(PriceParser.Key));
    foreach(var row in ProductFlow.Rows(order.Products)){
     string code=PriceParser.Key((string)row[0]);
     object[] known;
     if(newProducts.TryGetValue(code,out known)){
      if(!known.SequenceEqual(row))throw new InvalidDataException("同一商品编码的导入资料不一致："+row[0]);
      continue;
     }
     newProducts.Add(code,row);
     batch.ProductRows.Add(row);
    }
   }
   if(existing.Overlaps(newProducts.Keys))throw new InvalidDataException("同一商品的在库与待新建状态冲突，请核对物料库。");
   foreach(var row in batch.SalesRows){
    string code=(string)row[7],key=PriceParser.Key(code);
    object[] product;
    if(newProducts.TryGetValue(key,out product)){
     if(!Equals(product[0],code)||!Equals(product[3],row[8]))throw new InvalidDataException("商品表与销售表的编码或单位不一致："+code);
    }else if(!existing.Contains(key))throw new InvalidDataException("销售订单缺少对应商品资料："+code);
   }
   if(batch.SalesRows.Count>KingdeeTemplate.MaxImportRows||batch.ProductRows.Count>KingdeeTemplate.MaxImportRows)
    throw new InvalidDataException("本批明细超过工作台单表 "+KingdeeTemplate.MaxImportRows+" 行上限，请分批准备。");
   batch.BillCount=bills.Count;
   batch.ExistingProductCount=existing.Count;
   batch.Fingerprint=PriceParser.Hash(Encoding.UTF8.GetBytes(StableJson.Serialize(orders.Select(o=>new{
    o.Draft.Id,o.Draft.Version,Sales=o.Sales.Fingerprint,Products=o.Products.Fingerprint
   }).ToList())));
   return batch;
  }

  static bool SameTemplate(TemplateInfo first,TemplateInfo current,string kind){
   return first!=null&&current!=null&&first.Kind==kind&&current.Kind==kind&&first.Account=="doon"&&current.Account=="doon"&&first.Hash==current.Hash;
  }
  internal Dictionary<string,byte[]> BuildWorkbooks(Func<TemplateInfo,byte[]> readTemplate){
   return new Dictionary<string,byte[]>{
    {AccountDownloads.FileName("doon","sales"),KingdeeTemplate.Fill(readTemplate(SalesTemplate),SalesTemplate,SalesRows)},
    {AccountDownloads.FileName("doon","material"),KingdeeTemplate.Fill(readTemplate(ProductTemplate),ProductTemplate,ProductRows)}
   };
  }
  public byte[] Pack(Func<TemplateInfo,byte[]> readTemplate){
   return AccountDownloads.ZipFiles(BuildWorkbooks(readTemplate));
  }
 }
}
