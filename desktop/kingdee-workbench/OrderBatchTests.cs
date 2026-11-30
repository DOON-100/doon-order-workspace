using System;
using System.IO;
using System.IO.Compression;
using System.Linq;

namespace DoonPanelPreview {
 public static class OrderBatchTests {
  static int count;
  static void Check(bool ok,string label){
   count++;
   if(!ok)throw new Exception("Batch order test failed: "+label);
  }
  public static int Run(){
   count=0;
   var salesContext=ExportTests.Context();
   var salesDraft=ExportTests.Draft(salesContext);
   salesDraft.Settings.Salesperson="";
   var sales=OrderFlow.Preview(salesDraft,salesContext);
   Check(!sales.SalesReady&&OrderBatch.TotalAmount(sales,salesDraft.Settings.Currency)==778.75m,"missing salesperson blocks export but not a calculated total");
   salesDraft.Settings.Rate="";
   Check(OrderBatch.TotalAmount(OrderFlow.Preview(salesDraft,salesContext),salesDraft.Settings.Currency)==null,"missing conversion rate hides the total");
   salesDraft.Settings.Rate="7";
   salesDraft.Lines[0].Source.UnitPrice="";
   Check(OrderBatch.TotalAmount(OrderFlow.Preview(salesDraft,salesContext),salesDraft.Settings.Currency)==null,"missing source price hides the total");
   var source=PriceParser.Parse(SelfTests.Workbook(),"synthetic-batch.xlsx");
   source.Rows[0].Pi="SYNTH-001";
   source.Rows[1].Pi="SYNTH-002";
   var candidates=OrderBatch.Candidates(source).ToList();
   Check(candidates.Count==2&&candidates.All(c=>c.RowIds.Count==1),"distinct production orders on the same sheet stay separate");
   var root=Path.Combine(Path.GetTempPath(),"doon-batch-test-"+Guid.NewGuid().ToString("N"));
   try{
    using(var store=new PriceStore(root)){
     var rules=store.CodingRules();
     var drafts=candidates.Select(c=>OrderBatch.Import(store,c,store.Drafts(),rules)).ToArray();
     Check(drafts.Select(OrderBatch.Number).SequenceEqual(new[]{"SYNTH-001","SYNTH-002"}),"each draft uses its production order");
     Check(drafts.All(d=>d.Lines.Count==1&&d.Version==1),"each draft has one corresponding source row");
     var again=OrderBatch.Import(store,candidates[0],store.Drafts(),rules);
     Check(again.Id==drafts[0].Id&&again.Version==1&&store.Drafts().Count==2,"repeat import keeps the same version");
     var pending=AccountDownloads.Snapshot(store,drafts[0],"doon");
     Check(!pending.Ready("sales")&&pending.Rows("sales").Count==1,"pending orders can still be previewed");
     var doon=store.CurrentTemplate("sales","doon");
     var moni=store.CurrentTemplate("sales","moni");
     var builtinNames=OrderBatch.SalespersonOptions(doon,moni);
     Check(builtinNames.Contains("Jennifer")&&builtinNames.Contains("Alice"),"both quick choices are valid in the bundled account templates");
     doon.Choices["empid.name"]=new System.Collections.Generic.List<string>{"Shared","Doon only"};
     moni.Choices["empid.name"]=new System.Collections.Generic.List<string>{"Moni only","Shared"};
     Check(OrderBatch.SalespersonOptions(doon,moni).SequenceEqual(new[]{"Shared"}),"picker lists only exact shared names");
     var candidate=AccountFlow.For(drafts[0],"moni");
     candidate.ReviewHash="moni-sales";
     candidate.ProductReviewHash="moni-products";
     candidate.AccountStates["doon"].ReviewHash="doon-sales";
     var changed=OrderBatch.WithSalesperson(candidate,"Shared",doon,moni);
     Check(candidate.Settings.Salesperson!="Shared"&&store.Drafts().All(d=>d.Version==1),"preparing a selection leaves saved orders unchanged");
     Check(changed.Settings.Salesperson=="Shared"&&changed.AccountStates["doon"].Settings.Salesperson=="Shared","one selection applies to both account snapshots");
     Check(changed.ReviewHash==""&&changed.AccountStates["doon"].ReviewHash==""&&changed.ProductReviewHash=="moni-products"&&changed.Settings.Currency==candidate.Settings.Currency,"only salesperson and sales review change");
     bool notShared=false;
     try{OrderBatch.WithSalesperson(candidate,"Doon only",doon,moni);}catch(InvalidDataException){notShared=true;}
     Check(notShared,"salesperson valid in only one account is rejected");
     foreach(var draft in drafts)draft.Settings.Tax="";
     pending=AccountDownloads.Snapshot(store,drafts[0],"doon");
     Check(pending.Rows("sales")[0][11]==null,"unknown tax remains blank in preview");
     var orders=drafts.Select(d=>new PreparedOrderDownload{Draft=d}).ToList();
     foreach(var order in orders)foreach(string account in new[]{"doon","moni"})foreach(string kind in new[]{"sales","material"})
      order.Files.Add(AccountDownloads.FileName(account,kind),ExportTests.Template(kind));
     byte[] pack=AccountDownloads.PackBatch(orders);
     using(var input=new MemoryStream(pack))using(var zip=new ZipArchive(input,ZipArchiveMode.Read)){
      Check(zip.Entries.Count==8,"two orders yield eight files");
      Check(zip.Entries.GroupBy(e=>e.FullName.Split('/')[0]).All(g=>g.Count()==4),"four sheets per order folder");
     }
     string path=Path.Combine(root,"batch.zip");
     store.SaveDraft(drafts[1]);
     var stale=PriceParser.Json.Deserialize<OrderDraft>(PriceParser.Json.Serialize(drafts[1]));
     stale.Version=1;
     orders[1].Draft=stale;
     bool staleRejected=false;
     try{store.SaveBatchExport(orders,"both",path,pack);}catch(InvalidOperationException){staleRejected=true;}
     Check(staleRejected&&!File.Exists(path)&&store.Drafts().Single(d=>d.Id==drafts[0].Id).Version==1,"stale draft rolls back entire batch before writing");
     orders[1].Draft=drafts[1];
     store.SaveBatchExport(orders,"both",path,pack);
     Check(File.ReadAllBytes(path).SequenceEqual(pack)&&drafts[0].Version==2&&drafts[1].Version==3,"batch commit writes one complete file");
     bool overwriteRejected=false;
     try{store.SaveBatchExport(orders,"both",path,new byte[]{0});}catch(IOException){overwriteRejected=true;}
     Check(overwriteRejected&&File.ReadAllBytes(path).SequenceEqual(pack)&&store.Drafts().Sum(d=>d.Version)==5,"existing output is preserved and failed save rolls back");
    }
   }finally{
    string full=Path.GetFullPath(root);
    if(full.StartsWith(Path.GetFullPath(Path.GetTempPath()),StringComparison.OrdinalIgnoreCase)&&Path.GetFileName(full).StartsWith("doon-batch-test-")&&Directory.Exists(full))Directory.Delete(full,true);
   }
   return count;
  }
 }
}
