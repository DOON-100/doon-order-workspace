using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace DoonPanelPreview {
 public sealed class OrderImportCandidate {
  public ParsedFile File;
  public string Sheet,Number,GroupKey;
  public List<string> RowIds;
 }
 public static class OrderBatch {
  public static decimal? TotalAmount(OrderPreview preview,string currency){
   if(currency!="人民币"&&currency!="美金"&&currency!="美元")return null;
   if(preview.Errors.Any(e=>new[]{"汇率","折算","币别","币种"}.Any(e.Contains)))return null;
   if(preview.Lines.Count==0||preview.Lines.Any(l=>l.OriginalQty<=0||l.LossIssues.Count>0||
    !PriceParser.Number(l.SourcePrice).HasValue||l.SalesErrors.Any(e=>new[]{"价格","单价","币种","计算范围","零价","赠品"}.Any(e.Contains))))return null;
   return preview.Lines.Sum(l=>l.Amount);
  }
  public static List<string> SalespersonOptions(TemplateInfo doon,TemplateInfo moni){
   if(doon==null||moni==null)return new List<string>();
   return doon.Options("empid.name").Where(n=>!string.IsNullOrWhiteSpace(n)).Intersect(moni.Options("empid.name")).ToList();
  }
  public static OrderDraft WithSalesperson(OrderDraft draft,string name,TemplateInfo doon,TemplateInfo moni){
   if(!SalespersonOptions(doon,moni).Contains(name))
    throw new InvalidDataException("业务员已不在两套销售模板的共同名单里，请重新选择。");
   var updated=AccountFlow.For(draft,draft.Account);
   updated.Settings.Salesperson=name;
   updated.ReviewHash=updated.ReviewedBy=updated.ReviewedAt="";
   foreach(var state in (updated.AccountStates??new Dictionary<string,AccountState>()).Values){
    state.Settings.Salesperson=name;
    state.ReviewHash=state.ReviewedBy=state.ReviewedAt="";
   }
   return updated;
  }
  static string[] Numbers(IEnumerable<string> numbers){return numbers.Where(v=>!string.IsNullOrWhiteSpace(v)).Select(v=>v.Trim()).GroupBy(PriceParser.Key).Select(g=>g.First()).ToArray();}
  public static IEnumerable<OrderImportCandidate> Candidates(ParsedFile file){
   foreach(var sheet in file.Rows.GroupBy(r=>r.Sheet)){
    var numbers=Numbers(sheet.Select(row=>row.Pi));
    foreach(var rows in sheet.GroupBy(r=>numbers.Length==1?PriceParser.Key(numbers[0]):PriceParser.Key(r.Pi))){
     string number=Numbers(rows.Select(r=>r.Pi)).FirstOrDefault()??"";
     yield return new OrderImportCandidate{File=file,Sheet=sheet.Key,Number=number,RowIds=rows.Select(row=>row.Id).ToList(),
      GroupKey=number==""?file.Hash+"\n"+sheet.Key:PriceParser.Key(number)};
    }
   }
  }
  public static OrderDraft Import(PriceStore store,OrderImportCandidate candidate,IEnumerable<OrderDraft> saved,IEnumerable<CodingRule> rules){
   var existing=saved.FirstOrDefault(d=>d.SourceHash==candidate.File.Hash&&d.Lines.Select(l=>l.Id).OrderBy(id=>id,StringComparer.Ordinal)
    .SequenceEqual(candidate.RowIds.OrderBy(id=>id,StringComparer.Ordinal)));
   if(existing!=null)return existing;
   var ids=new HashSet<string>(candidate.RowIds);
   var selection=new ParsedFile{Name=candidate.File.Name,Hash=candidate.File.Hash,Rows=candidate.File.Rows.Where(r=>ids.Contains(r.Id)).ToList()};
   var draft=OrderFlow.Create(selection,new[]{candidate.Sheet},rules);
   store.ArchiveOrder(candidate.File);
   store.SaveDraft(draft);
   return draft;
  }
  public static string Number(OrderDraft draft){
   var values=Numbers(draft.Lines.Select(l=>l.Source.Pi));
   if(values.Length==0)values=Numbers(draft.Lines.Select(l=>l.BillNo));
   return values.Length==1?values[0]:"";
  }
  public static string Folder(OrderDraft draft){
   string folder=Regex.Replace(Number(draft),@"[^\p{L}\p{N}_-]", "-").Trim('-');
   if(Regex.IsMatch(folder,@"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$",RegexOptions.IgnoreCase))folder="_"+folder;
   return folder;
  }
 }
}
