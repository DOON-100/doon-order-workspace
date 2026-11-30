using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public sealed class ProductInput {
  public string Code="",Name="",ProductClass="",Unit="",Tax="",Warehouse="",Subpart="是",SelfMade="是",Sale="是",Purchase="是",NameBasis="";
  public string Account="doon";
  public bool AutoName;
  public static void CopyCommon(ProductInput from,ProductInput to){to.Name=from.Name;to.NameBasis=from.NameBasis;to.AutoName=from.AutoName;to.ProductClass=from.ProductClass;to.Unit=from.Unit;to.Warehouse=from.Warehouse;to.Subpart=from.Subpart;to.SelfMade=from.SelfMade;to.Sale=from.Sale;to.Purchase=from.Purchase;}
 }
 public sealed class ProductInfoRow {
  public decimal OriginalQty,LossQty,Quantity;public string LossEvidence="";
  public ProductInput Input;public string FrameReference="",Lens="",SourceLines="";public List<string> Issues=new List<string>();
 }
 public sealed class ProductPreview {
  public List<ProductInfoRow> Rows=new List<ProductInfoRow>();public List<string> Issues=new List<string>();public List<string> ExistingCodes=new List<string>();public string Fingerprint="";
  public bool Ready {get{return (Rows.Count>0||ExistingCodes.Count>0)&&Issues.Count==0&&Rows.All(r=>r.Issues.Count==0);}}
 }
 public static class ProductFlow {
  static T Copy<T>(T value){return PriceParser.Json.Deserialize<T>(PriceParser.Json.Serialize(value));}
  public static ProductPreview Preview(OrderDraft draft,OrderContext ctx){var result=new ProductPreview();var order=OrderFlow.Preview(draft,ctx);
   if(ctx.Account!=draft.Account)result.Issues.Add("商品模板账套与订单账套不一致");
   if(ctx.MaterialTemplate==null)result.Issues.Add("请先安装金蝶商品新建模板");
   else if(ctx.MaterialTemplate.Account!=draft.Account)result.Issues.Add("商品模板属于其他账套");
   if(order.Lines.Any(l=>string.IsNullOrWhiteSpace(l.Code)))result.Issues.Add("部分订单行尚未生成商品编码，请先返回订单补齐编码字段");
   result.Issues.AddRange(order.Lines.SelectMany(l=>l.LossIssues).Distinct());
   if(draft.ProductInputs==null)draft.ProductInputs=new List<ProductInput>();
   if(draft.ProductInputs.Where(p=>p.Account==draft.Account).GroupBy(p=>PriceParser.Key(p.Code)).Any(g=>g.Count()>1))result.Issues.Add("已保存商品资料包含重复编码，请核对");
   foreach(var group in order.Lines.Where(l=>l.Code!="").GroupBy(l=>PriceParser.Key(l.Code))){var first=group.First();
    if(ctx.Materials.Any(m=>PriceParser.Key(m.Code)==group.Key)){result.ExistingCodes.Add(first.Code);continue;}
    var saved=draft.ProductInputs.FirstOrDefault(p=>p.Account==draft.Account&&PriceParser.Key(p.Code)==group.Key)??draft.ProductInputs.FirstOrDefault(p=>PriceParser.Key(p.Code)==group.Key);string productClass=first.ProductClass;
    if(productClass==""&&ctx.MaterialTemplate!=null&&ctx.MaterialTemplate.Allowed("parent.number",first.Category))productClass=first.Category;
    var input=saved==null?new ProductInput{Code=first.Code,Name=first.Name,AutoName=true,ProductClass=productClass,Unit=first.Unit,Tax=draft.Settings.Tax,Warehouse=draft.Settings.Warehouse,NameBasis=first.Name==""?"":first.NameBasis}:Copy(saved);
    if(string.IsNullOrWhiteSpace(input.Name)||input.AutoName){input.Name=first.Name;input.NameBasis=first.Name==""?"":first.NameBasis;input.AutoName=true;}
    // Identity always comes from the current order code, not an editable product form.
    if(saved!=null&&saved.Account!=draft.Account)input.Tax=draft.Settings.Tax;
    input.Code=first.Code;input.Account=draft.Account;var row=new ProductInfoRow{Input=input,FrameReference=string.Join(" / ",ctx.Rules.Where(r=>PriceParser.Key(r.Category)==PriceParser.Key(first.Category)).Select(r=>r.Name).Distinct()),Lens=string.Join("\n",group.Select(l=>l.Input.Lens).Distinct()),SourceLines=string.Join("、",group.Select(l=>l.Input.Source.Sheet+":"+l.Input.Source.Row))};result.Rows.Add(row);
    row.OriginalQty=group.Sum(l=>l.OriginalQty);row.LossQty=group.Sum(l=>l.LossQty);row.Quantity=group.Sum(l=>l.Qty);row.LossEvidence=string.Join("\n",group.Select(l=>l.LossEvidence).Distinct());
    if(group.Select(l=>PriceParser.Key(l.Unit)).Distinct().Count()!=1)row.Issues.Add("同编码来源单位冲突");
    if(group.Select(l=>PriceParser.Key(l.Input.Lens)).Distinct().Count()!=1)row.Issues.Add("同编码来源镜片要求不同，请先核对订单编码");
    if(string.IsNullOrWhiteSpace(input.Name))row.Issues.Add("请填写商品名称（与报关名称一致）");
    if(string.IsNullOrWhiteSpace(input.NameBasis))row.Issues.Add("请填写商品名称核对依据");
    if(PriceParser.Key(input.Unit)!=PriceParser.Key(first.Unit))row.Issues.Add("商品单位须与销售订单单位一致");
    decimal? tax=PriceParser.Number(input.Tax);if(!tax.HasValue||tax<0||tax>100)row.Issues.Add("税率应在0–100之间");
    if(ctx.MaterialTemplate!=null){if(!ctx.MaterialTemplate.Allowed("parent.number",input.ProductClass))row.Issues.Add("商品类别不在模板字典中");if(!ctx.MaterialTemplate.Allowed("baseunitid.name",input.Unit))row.Issues.Add("单位不在商品模板字典中");if(!ctx.MaterialTemplate.Allowed("stockid.name",input.Warehouse))row.Issues.Add("默认仓库不在商品模板字典中");}
    if(new[]{input.Subpart,input.SelfMade,input.Sale,input.Purchase}.Any(v=>v!="是"&&v!="否"))row.Issues.Add("四项商品属性须为是或否");
   }
   result.Fingerprint=PriceParser.Hash(Encoding.UTF8.GetBytes(StableJson.Serialize(new{draft=draft.Id,account=draft.Account,source=draft.SourceHash,inputs=result.Rows.Select(r=>r.Input),sources=order.Lines.Select(l=>new{l.Code,l.Unit,l.Input.Frame,l.Input.Lens,l.Input.Id,l.OriginalQty,l.LossQty,l.Qty,l.LossEvidence}),context=ctx.Fingerprint,issues=result.Issues,rows=result.Rows.Select(r=>r.Issues)})));return result;
  }
  public static List<object[]> Rows(ProductPreview preview,bool allowIncomplete=false){return preview.Rows.Select(r=>r.Input).Select(p=>new object[]{p.Code,p.Name,p.ProductClass,p.Unit,allowIncomplete?PriceParser.Number(p.Tax):PriceParser.Number(p.Tax).Value,p.Warehouse,p.Subpart,p.SelfMade,p.Sale,p.Purchase}).ToList();}
  public static byte[] Build(OrderDraft draft,OrderContext ctx,byte[] template){var preview=Preview(draft,ctx);if(!preview.Ready)throw new InvalidOperationException("商品资料尚未补齐："+string.Join("；",preview.Issues.Concat(preview.Rows.SelectMany(r=>r.Issues)).Distinct()));
   if(draft.ProductReviewHash!=preview.Fingerprint||string.IsNullOrWhiteSpace(draft.ProductReviewedAt)||string.IsNullOrWhiteSpace(draft.ProductReviewedBy))throw new InvalidOperationException("请先核对本次商品信息；订单、模板或资料变化后须重新核对");
   return KingdeeTemplate.Fill(template,ctx.MaterialTemplate,Rows(preview));
  }
  public static string Save(PriceStore store,OrderDraft draft,string path){if(!string.Equals(Path.GetExtension(path),".xlsx",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请保存为.xlsx");if(!System.Text.RegularExpressions.Regex.IsMatch(draft.SourceHash??"", "^[a-f0-9]{64}$")||PriceParser.Hash(File.ReadAllBytes(Path.Combine(store.DirectoryPath,"originals",draft.SourceHash+".xlsx")))!=draft.SourceHash)throw new IOException("订单原件校验失败");
   var ctx=store.OrderContext(draft);if(ctx.MaterialTemplate==null)throw new InvalidOperationException("缺少商品新建模板");byte[] bytes=Build(draft,ctx,store.TemplateBytes(ctx.MaterialTemplate));string hash=PriceParser.Hash(bytes);using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes,0,bytes.Length);stream.Flush(true);}if(PriceParser.Hash(File.ReadAllBytes(path))!=hash)throw new IOException("商品表回读校验失败");
   try{store.RecordProductExport(draft,path,hash);}catch(Exception ex){throw new IOException("商品表已生成，但记录保存失败，请先检查文件。"+ex.Message);}return hash;
  }
 }
}
