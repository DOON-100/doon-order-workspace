using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;

namespace DoonPanelPreview {
 public sealed partial class PriceStore {
  void ExportSchema(){
   Run("CREATE TABLE IF NOT EXISTS export_templates(seq INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,hash TEXT NOT NULL,filename TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(kind,hash))");
   Run("CREATE TABLE IF NOT EXISTS order_draft_versions(id TEXT NOT NULL,version INTEGER NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL,PRIMARY KEY(id,version))");
   Run("CREATE TABLE IF NOT EXISTS order_exports(id TEXT PRIMARY KEY,draft_id TEXT NOT NULL,review_hash TEXT NOT NULL,file_hash TEXT NOT NULL,filename TEXT NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL)");
   if(!Run("PRAGMA table_info(order_exports)").Any(r=>r[1]=="account"))Run("ALTER TABLE order_exports ADD COLUMN account TEXT NOT NULL DEFAULT 'doon'");
   if(Run("SELECT kind FROM export_templates WHERE kind='sales' LIMIT 1").Count==0)using(var stream=typeof(PriceStore).Assembly.GetManifestResourceStream("DoonWorkbench.BuiltinSalesTemplate.xlsx")){if(stream!=null)using(var bytes=new MemoryStream()){stream.CopyTo(bytes);InstallTemplateBytes(bytes.ToArray(),"sales","内置度昂销售订单模板.xlsx");}}
   if(Run("SELECT kind FROM export_templates WHERE kind='material' LIMIT 1").Count==0)using(var stream=typeof(PriceStore).Assembly.GetManifestResourceStream("DoonWorkbench.BuiltinMaterialTemplate.xlsx")){if(stream!=null)using(var bytes=new MemoryStream()){stream.CopyTo(bytes);InstallTemplateBytes(bytes.ToArray(),"material","内置度昂商品新建模板.xlsx");}}
   foreach(string kind in new[]{"sales","material"})if(Run("SELECT kind FROM export_templates WHERE kind=? LIMIT 1","moni:"+kind).Count==0)using(var stream=typeof(PriceStore).Assembly.GetManifestResourceStream(kind=="sales"?"DoonWorkbench.BuiltinMoniSalesTemplate.xlsx":"DoonWorkbench.BuiltinMoniMaterialTemplate.xlsx")){if(stream!=null)using(var bytes=new MemoryStream()){stream.CopyTo(bytes);InstallTemplateBytes(bytes.ToArray(),kind,kind=="sales"?"内置魔你销售订单模板.xlsx":"内置魔你商品新建模板.xlsx","moni");}}
  }
  public static string Actor {get{return System.Security.Principal.WindowsIdentity.GetCurrent().Name;}}
  public void ArchiveOrder(ParsedFile file){ArchiveBytes("originals",file.Hash,file.Bytes);}
  void ArchiveBytes(string folder,string hash,byte[] bytes){
   if(PriceParser.Hash(bytes)!=hash)throw new InvalidDataException("归档内容校验不符。");
   string dir=Path.Combine(DirectoryPath,folder);Directory.CreateDirectory(dir);string path=Path.Combine(dir,hash+".xlsx");
   if(!File.Exists(path))using(var f=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(bytes,0,bytes.Length);f.Flush(true);}
   if(PriceParser.Hash(File.ReadAllBytes(path))!=hash)throw new InvalidDataException("已存原件校验失败。");
  }
  public TemplateInfo InstallTemplate(string path,string kind,string account="doon"){return InstallTemplateBytes(XlsxSource.ReadFile(path),kind,Path.GetFileName(path),account);}
  public TemplateInfo InstallTemplateBytes(byte[] bytes,string kind,string filename,string account="doon"){AccountFlow.Key(account);var info=KingdeeTemplate.Inspect(bytes,kind,filename);info.Account=account;ArchiveBytes("templates",info.Hash,bytes);Run("INSERT OR IGNORE INTO export_templates(kind,hash,filename,created_at) VALUES(?,?,?,?)",account=="doon"?kind:"moni:"+kind,info.Hash,info.File,DateTime.UtcNow.ToString("o"));return info;}
  public TemplateInfo CurrentTemplate(string kind,string account="doon"){AccountFlow.Key(account);var rows=Run("SELECT hash,filename FROM export_templates WHERE kind=? ORDER BY seq DESC LIMIT 1",account=="doon"?kind:"moni:"+kind);if(rows.Count==0)return null;var bytes=File.ReadAllBytes(Path.Combine(DirectoryPath,"templates",rows[0][0]+".xlsx"));if(PriceParser.Hash(bytes)!=rows[0][0])throw new IOException("本地模板校验失败。");var info=KingdeeTemplate.Inspect(bytes,kind,rows[0][1]);info.Account=account;return info;}
  public byte[] TemplateBytes(TemplateInfo info){var bytes=File.ReadAllBytes(Path.Combine(DirectoryPath,"templates",info.Hash+".xlsx"));if(PriceParser.Hash(bytes)!=info.Hash)throw new IOException("模板已改变。");return bytes;}
  public OrderContext OrderContext(OrderDraft draft){return OrderContext(draft.Account,OrderLoss.NeedsStandard(draft));}
  public OrderContext OrderContext(string account="doon",bool addLoss=true){
   bool needsLoss=account=="doon"&&addLoss;
   var ctx=new OrderContext{SourceDirectory=Path.Combine(DirectoryPath,"originals"),Account=AccountFlow.Key(account),Prices=All(),Materials=Materials(),Rules=CodingRules(),Names=Names(),Lenses=LensRules(),RequireLoss=needsLoss,LossStandard=needsLoss?OrderLossStandard():null,SalesTemplate=CurrentTemplate("sales",account),MaterialTemplate=CurrentTemplate("material",account)};
   // Hash each row independently; the material catalogue can exceed the JSON document limit.
   var fingerprints=ctx.Prices.Cast<object>().Concat(ctx.Materials).Concat(ctx.Rules).Concat(ctx.Names).Concat(ctx.Lenses).Select(o=>PriceParser.Hash(Encoding.UTF8.GetBytes(StableJson.Serialize(o))));
   ctx.Fingerprint=PriceParser.Hash(Encoding.UTF8.GetBytes("order-export-v5\n"+OrderDelivery.Policy+"\n"+OrderMaterial.CodePolicy+"\n"+OrderLoss.Policy+"\n"+(ctx.LossStandard==null?"":ctx.LossStandard.Hash)+"\n"+account+"\n"+string.Join("\n",fingerprints)+"\n"+(ctx.SalesTemplate==null?"":ctx.SalesTemplate.Hash)+"\n"+(ctx.MaterialTemplate==null?"":ctx.MaterialTemplate.Hash)));ctx.MaterialCodes=ctx.Materials.Select(m=>new KeyValuePair<string,MaterialRow>(PriceParser.Key(m.Code),m)).ToList();return ctx;
  }
  void InsertDraftVersion(OrderDraft draft){
   int current=int.Parse(Run("SELECT COALESCE(MAX(version),0) FROM order_draft_versions WHERE id=?",draft.Id)[0][0]);
   if(current!=draft.Version)throw new InvalidOperationException("此草稿已被另一个窗口更新，请重新打开后核对。");
   var copy=PriceParser.Json.Deserialize<OrderDraft>(PriceParser.Json.Serialize(draft));
   copy.Version=current+1;
   Run("INSERT INTO order_draft_versions VALUES(?,?,?,?,?)",draft.Id,copy.Version.ToString(),PriceParser.Json.Serialize(copy),DateTime.UtcNow.ToString("o"),Actor);
  }
  public void SaveDraft(OrderDraft draft){Run("BEGIN IMMEDIATE");try{InsertDraftVersion(draft);Run("COMMIT");draft.Version++;}catch{Run("ROLLBACK");throw;}}
  public List<OrderDraft> Drafts(){return Run("SELECT v.payload FROM order_draft_versions v WHERE v.version=(SELECT MAX(x.version) FROM order_draft_versions x WHERE x.id=v.id) ORDER BY v.created_at DESC").Select(r=>PriceParser.Json.Deserialize<OrderDraft>(r[0])).ToList();}
  public void RecordExport(OrderDraft draft,string path,string hash){Run("INSERT INTO order_exports(id,draft_id,review_hash,file_hash,filename,created_at,actor,account) VALUES(?,?,?,?,?,?,?,?)",Guid.NewGuid().ToString("N"),draft.Id,draft.ReviewHash,hash,Path.GetFullPath(path),DateTime.UtcNow.ToString("o"),Actor,draft.Account);}
  public List<Dictionary<string,string>> ExportHistory(){return Run("SELECT draft_id,review_hash,file_hash,filename,created_at,actor,account FROM order_exports ORDER BY created_at DESC").Select(r=>new Dictionary<string,string>{{"文件",r[3]},{"账套",AccountFlow.Name(r[6])},{"时间",r[4]},{"操作者",r[5]},{"文件哈希",r[2]},{"核对指纹",r[1]},{"草稿",r[0]}}).ToList();}
  public void RecordProductExport(OrderDraft draft,string path,string hash){Run("INSERT INTO order_exports(id,draft_id,review_hash,file_hash,filename,created_at,actor,account) VALUES(?,?,?,?,?,?,?,?)",Guid.NewGuid().ToString("N"),draft.Id,draft.ProductReviewHash,hash,Path.GetFullPath(path),DateTime.UtcNow.ToString("o"),Actor,draft.Account);}
  public void SaveBatchExport(IList<PreparedOrderDownload> orders,string kind,string path,byte[] bytes){
   bool fileWritten=false;
   Run("BEGIN IMMEDIATE");
   try{
    foreach(var order in orders)InsertDraftVersion(order.Draft);
    string hash=AccountDownloads.WriteBatchFile(path,bytes);
    fileWritten=true;
    foreach(var draft in orders.SelectMany(o=>o.Accounts)){
     if(kind!="material")RecordExport(draft,path,hash);
     if(kind!="sales")RecordProductExport(draft,path,hash);
    }
    Run("COMMIT");
   }catch(Exception ex){
    Run("ROLLBACK");
    if(fileWritten)throw new IOException("文件已生成，但导出记录保存失败，请先检查目标文件。"+ex.Message,ex);
    throw;
   }
   foreach(var order in orders)order.Draft.Version++;
  }
 }
}
