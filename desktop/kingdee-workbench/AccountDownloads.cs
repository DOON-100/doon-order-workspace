using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public sealed class AccountDownloadSnapshot {
  public OrderDraft Draft;
  public OrderContext Context;
  public OrderPreview Sales;
  public ProductPreview Products;
  public bool Ready(string kind){return kind=="sales"?Sales.SalesReady:Products.Ready;}
  public string Fingerprint(string kind){return kind=="sales"?Sales.Fingerprint:Products.Fingerprint;}
  public TemplateInfo Template(string kind){return kind=="sales"?Context.SalesTemplate:Context.MaterialTemplate;}
  public List<object[]> Rows(string kind){
   if(kind=="material")return ProductFlow.Rows(Products,true);
   var rows=OrderExporter.SalesRows(Draft,Sales.Lines,true);
   for(int i=0;i<rows.Count;i++){
    var line=Sales.Lines[i];
    if(!PriceParser.Number(line.Input.Quantity).HasValue||line.LossIssues.Count>0)rows[i][9]=null;
    if(!PriceParser.Number(line.SourcePrice).HasValue)rows[i][10]=null;
   }
   return rows;
  }
  public IEnumerable<string> Issues(string kind){
   return (kind=="sales"?Sales.Errors.Concat(Sales.Lines.SelectMany(l=>l.SalesErrors)):Products.Issues.Concat(Products.Rows.SelectMany(r=>r.Issues))).Distinct();
  }
 }
 public sealed class PreparedOrderDownload {
  public OrderDraft Draft;
  public readonly Dictionary<string,byte[]> Files=new Dictionary<string,byte[]>();
  public readonly List<OrderDraft> Accounts=new List<OrderDraft>();
 }
 public static class AccountDownloads {
  public static byte[] SalesWorkbook(OrderDraft draft,OrderContext ctx,byte[] template){
   // Reuse the same review and validation contract as the original sales export.
   OrderExporter.BuildSales(draft,ctx,template);
   return KingdeeTemplate.Fill(template,ctx.SalesTemplate,OrderExporter.SalesRows(draft,OrderFlow.Preview(draft,ctx).Lines));
  }
  public static AccountDownloadSnapshot Snapshot(PriceStore store,OrderDraft order,string account,Dictionary<string,OrderContext> contexts=null){
   var draft=AccountFlow.For(order,account);
   bool loss=OrderLoss.NeedsStandard(draft);
   string key=account+(loss?":loss":"");
   OrderContext context;
   if(contexts==null||!contexts.TryGetValue(key,out context)){
    context=store.OrderContext(account,loss);
    if(contexts!=null)contexts.Add(key,context);
   }
   return new AccountDownloadSnapshot{Draft=draft,Context=context,Sales=OrderFlow.Preview(draft,context),Products=ProductFlow.Preview(draft,context)};
  }
  public static PreparedOrderDownload Prepare(PriceStore store,OrderDraft order,IEnumerable<AccountDownloadSnapshot> expected,string kind,Dictionary<string,OrderContext> contexts=null){
   VerifySource(store,order);
   var prepared=new PreparedOrderDownload{Draft=AccountFlow.For(order,order.Account)};
   string actor=PriceStore.Actor,now=DateTime.UtcNow.ToString("o");
   var kinds=kind=="both"?new[]{"sales","material"}:new[]{kind};
   foreach(var previous in expected){
    string account=previous.Draft.Account;
    var fresh=Snapshot(store,order,account,contexts);
    var draft=fresh.Draft;
    foreach(string exportKind in kinds){
     if(!fresh.Ready(exportKind)||fresh.Fingerprint(exportKind)!=previous.Fingerprint(exportKind))
      throw new InvalidOperationException("订单或模板已变化，请打开订单重新核对。");
     byte[] template=store.TemplateBytes(fresh.Template(exportKind));
     byte[] data;
     if(exportKind=="sales"){
      draft.ReviewHash=fresh.Sales.Fingerprint;draft.ReviewedBy=actor;draft.ReviewedAt=now;
      data=SalesWorkbook(draft,fresh.Context,template);
     }else{
      AccountFlow.SetProducts(draft,fresh.Products.Rows.Select(r=>r.Input));
      draft.ProductReviewHash=fresh.Products.Fingerprint;draft.ProductReviewedBy=actor;draft.ProductReviewedAt=now;
      data=ProductFlow.Build(draft,fresh.Context,template);
     }
     prepared.Files.Add(FileName(account,exportKind),data);
    }
    AccountFlow.Store(prepared.Draft,draft);
    prepared.Accounts.Add(draft);
   }
   return prepared;
  }
  static void RequireFour(IDictionary<string,byte[]> files){if(files.Count!=4)throw new InvalidDataException("应包含两个账套各两份表，共4个文件");
   foreach(string account in new[]{"moni","doon"})foreach(string kind in new[]{"sales","material"})if(!files.ContainsKey(FileName(account,kind)))throw new InvalidDataException("导出文件不完整");
  }
  public static byte[] Pack(IDictionary<string,byte[]> files){RequireFour(files);return ZipFiles(files);}
  public static byte[] PackBatch(IEnumerable<PreparedOrderDownload> orders){
   var entries=new Dictionary<string,byte[]>(StringComparer.OrdinalIgnoreCase);
   var folders=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
   foreach(var order in orders){
    RequireFour(order.Files);
    string folder=OrderBatch.Folder(order.Draft);
    if(folder==""||!folders.Add(folder))throw new InvalidDataException("订单文件夹缺少唯一单号。");
    foreach(var file in order.Files)entries.Add(folder+"/"+file.Key,file.Value);
   }
   if(entries.Count==0)throw new InvalidDataException("没有可下载的订单。");
   return ZipFiles(entries);
  }
  internal static byte[] ZipFiles(IDictionary<string,byte[]> files){
   using(var output=new MemoryStream()){using(var zip=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var pair in files)using(var stream=zip.CreateEntry(pair.Key,CompressionLevel.Optimal).Open())stream.Write(pair.Value,0,pair.Value.Length);var bytes=output.ToArray();
    using(var input=new MemoryStream(bytes))using(var zip=new ZipArchive(input,ZipArchiveMode.Read)){if(zip.Entries.Count!=files.Count)throw new IOException("压缩包文件数量校验失败");foreach(var entry in zip.Entries)using(var stream=entry.Open())using(var read=new MemoryStream()){stream.CopyTo(read);if(PriceParser.Hash(read.ToArray())!=PriceParser.Hash(files[entry.FullName]))throw new IOException("压缩包内容校验失败");}}return bytes;
   }
  }
  public static string FileName(string account,string kind){if(kind!="sales"&&kind!="material")throw new ArgumentException("未知文件类型");return AccountFlow.Name(account)+(kind=="sales"?"-销售订单导入表.xlsx":"-商品信息表.xlsx");}
  public static void VerifySource(PriceStore store,OrderDraft draft){if(!System.Text.RegularExpressions.Regex.IsMatch(draft.SourceHash??"","^[a-f0-9]{64}$")||PriceParser.Hash(File.ReadAllBytes(Path.Combine(store.DirectoryPath,"originals",draft.SourceHash+".xlsx")))!=draft.SourceHash)throw new IOException("订单原件校验失败");}
  public static string Write(string path,byte[] bytes){string hash=PriceParser.Hash(bytes);using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes,0,bytes.Length);stream.Flush(true);}if(PriceParser.Hash(File.ReadAllBytes(path))!=hash)throw new IOException("导出回读校验失败");return hash;}
  public static string WriteBatchFile(string path,byte[] bytes){
   string destination=Path.GetFullPath(path);
   string temporary=Path.Combine(Path.GetDirectoryName(destination),".doon-"+Guid.NewGuid().ToString("N")+".tmp");
   string hash=PriceParser.Hash(bytes);
   bool created=false;
   try{
    using(var stream=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)){created=true;stream.Write(bytes,0,bytes.Length);stream.Flush(true);}
    if(PriceParser.Hash(File.ReadAllBytes(temporary))!=hash)throw new IOException("导出回读校验失败");
    File.Move(temporary,destination);
   }finally{if(created&&File.Exists(temporary))File.Delete(temporary);}
   return hash;
  }
 }
}
