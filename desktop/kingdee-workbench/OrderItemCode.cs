using System;
using System.Linq;
using System.Text.RegularExpressions;
namespace DoonPanelPreview {
 public static class OrderItemCode {
  public static bool CustomerTemplate(PriceRow source){return source!=null&&((source.CustomerFields!=null&&source.CustomerFields.Count>0)||(source.Fields!=null&&source.Fields.Values.Any(f=>f.Meaning=="BaseMaterial")&&source.Fields.Values.Any(f=>Regex.IsMatch(f.EnglishHeader??"",@"DRAWING\s*NO(?:\.|\b)",RegexOptions.IgnoreCase))));}
  public static bool OptionalModel(PriceRow source){
   return CustomerTemplate(source)||(source!=null&&source.Fields!=null&&source.Fields.Values.Any(f=>f.Meaning=="Model"&&SourceFieldAudit.NonTextModel(f.Cell)));
  }
  public static string Model(string value){return SourceFieldAudit.ImageModelText(value)?"":value??"";}
  public static string FrontText(OrderLine row){string value;if(row.CustomerFields!=null&&row.CustomerFields.TryGetValue("P10",out value))return value??"";return row.Source!=null&&row.Source.CustomerFields!=null&&row.Source.CustomerFields.TryGetValue("P10",out value)?value??"":"";}
  public static string[] BoardCandidates(string text){return Regex.Matches((text??"").ToUpperInvariant(),@"[A-Z0-9]+(?:-[A-Z0-9]+)*").Cast<Match>().Select(m=>m.Value).Where(v=>v.Count(char.IsDigit)>=3).Distinct().ToArray();}
  public static string Board(string text){var values=BoardCandidates(text);return values.Length==1?values[0]:"";}
  public static string Plating(PriceRow source){string value;return source!=null&&source.CustomerFields!=null&&source.CustomerFields.TryGetValue("P1",out value)?CustomerTemplateFields.CodingPlatingValue(value):"";}
  public static string Plating(OrderLine row){string value;if(row.CustomerFields!=null&&row.CustomerFields.TryGetValue("P1",out value))return CustomerTemplateFields.CodingPlatingValue(value);return Plating(row.Source);}
  public static bool Ambiguous(OrderLine row){return CustomerTemplate(row.Source)&&string.IsNullOrWhiteSpace(row.Board)&&BoardCandidates(FrontText(row)).Length>1;}
  public static bool UnconfirmedFormula(OrderLine row){return CustomerTemplate(row.Source)&&string.IsNullOrWhiteSpace(row.Note)&&row.Source.Fields!=null&&row.Source.Fields.Values.Any(f=>(f.Meaning=="P10"||f.Meaning=="P1")&&f.Cell!=null&&!string.IsNullOrEmpty(f.Cell.Formula));}
  public static string Middle(OrderLine row,CodingRule rule){if(CustomerTemplate(row.Source))return string.IsNullOrWhiteSpace(row.Board)?Board(FrontText(row)):CodingEngine.Clean(row.Board);return rule.MiddleField=="板料编码"?row.Board:row.Plating;}
  public static string Expected(OrderLine row,CodingRule rule){string middle=Middle(row,rule),p1=CustomerTemplate(row.Source)?Plating(row):"";return string.Join("-",new[]{CustomerTemplate(row.Source)?OrderMaterial.Category(row):rule.Category,row.Customer,row.Drawing,Model(row.Model)}.Concat(p1==""?new string[0]:new[]{p1}).Concat(middle==""?new string[0]:new[]{middle}).Concat(new[]{row.Color}).Select(CodingEngine.Clean).Where(v=>v!=""));}
 }
}
