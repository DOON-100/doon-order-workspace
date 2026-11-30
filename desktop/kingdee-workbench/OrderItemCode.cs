using System;
using System.Linq;
using System.Text.RegularExpressions;
namespace DoonPanelPreview {
 public static class OrderItemCode {
  public static bool CustomerTemplate(PriceRow source){
   if(source==null)return false;
   if(source.CustomerFields!=null&&source.CustomerFields.Count>0)return true;
   return source.Fields!=null&&source.Fields.Values.Any(f=>f.Meaning=="BaseMaterial")&&source.Fields.Values.Any(f=>
    f.Meaning=="Drawing"&&CustomerTemplateFields.BasicHeader(f.EnglishHeader)=="DRAWING"&&PriceParser.Key(f.EnglishHeader)!="DRAWING");
  }
  public static bool OptionalModel(PriceRow source){
   return CustomerTemplate(source)||(source!=null&&source.Fields!=null&&source.Fields.Values.Any(f=>f.Meaning=="Model"&&SourceFieldAudit.NonTextModel(f.Cell)));
  }
  public static string Model(string value){return SourceFieldAudit.ImageModelText(value)?"":value??"";}
  public static string FrontText(OrderLine row){string value;if(row.CustomerFields!=null&&row.CustomerFields.TryGetValue("P10",out value))return value??"";return row.Source!=null&&row.Source.CustomerFields!=null&&row.Source.CustomerFields.TryGetValue("P10",out value)?value??"":"";}
  public static string[] BoardCandidates(string text){return Regex.Matches((text??"").ToUpperInvariant(),@"[A-Z0-9]+(?:-[A-Z0-9]+)*").Cast<Match>().Select(m=>m.Value).Where(v=>v.Count(char.IsDigit)>=3).Distinct().ToArray();}
  public static string Board(string text){var values=BoardCandidates(text);return values.Length==1?values[0]:"";}
  public static string Plating(PriceRow source){string value;return source!=null&&source.CustomerFields!=null&&source.CustomerFields.TryGetValue("P1",out value)?CustomerTemplateFields.CodingPlatingValue(value):"";}
  public static string Plating(OrderLine row){string value;if(row.CustomerFields!=null&&row.CustomerFields.TryGetValue("P1",out value))return CustomerTemplateFields.CodingPlatingValue(value);return Plating(row.Source);}
  public static bool HasFormula(PriceRow source,string field){
   return source!=null&&source.Fields!=null&&source.Fields.Values.Any(f=>f.Meaning==field&&f.Cell!=null&&!string.IsNullOrEmpty(f.Cell.Formula));
  }
  public static string InitialBoard(PriceRow source){
   if(!CustomerTemplate(source))return source.BoardIsCode?CodingEngine.Clean(source.Board):Board(source.Board);
   string value;
   return source.CustomerFields!=null&&source.CustomerFields.TryGetValue("P10",out value)&&!HasFormula(source,"P10")?Board(value):"";
  }
  public static bool UnconfirmedPlating(OrderLine row){
   return CustomerTemplate(row.Source)&&string.IsNullOrWhiteSpace(row.Note)&&HasFormula(row.Source,"P1");
  }
  public static string Middle(OrderLine row,CodingRule rule){
   if(!CustomerTemplate(row.Source))return rule.MiddleField=="板料编码"?row.Board:row.Plating;
   string fromSource=Board(FrontText(row)),saved=CodingEngine.Clean(row.Board);
   if(HasFormula(row.Source,"P10")){
    // Older drafts may have stored the formula's cached value as an automatic board ID.
    return string.IsNullOrWhiteSpace(row.Note)&&PriceParser.Key(saved)==PriceParser.Key(fromSource)?"":saved;
   }
   return saved==""?fromSource:saved;
  }
  public static string Expected(OrderLine row,CodingRule rule){string middle=Middle(row,rule),p1=CustomerTemplate(row.Source)?Plating(row):"";return string.Join("-",new[]{CustomerTemplate(row.Source)?OrderMaterial.Category(row):rule.Category,row.Customer,row.Drawing,Model(row.Model)}.Concat(p1==""?new string[0]:new[]{p1}).Concat(middle==""?new string[0]:new[]{middle}).Concat(new[]{row.Color}).Select(CodingEngine.Clean).Where(v=>v!=""));}
 }
}
