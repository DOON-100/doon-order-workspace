using System;
using System.Linq;
using System.Text.RegularExpressions;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public sealed class OrderSourceField {
  public string NumberFormatId="";
  public string Column="",EnglishHeader="",ChineseHeader="",Guide="",Meaning="";
  public SourceCell Cell;
 }
 public static class SourceFieldAudit {
  public static string Meaning(string title){string p=CustomerTemplateFields.PField(title);if(p!="")return p;
   string key=CustomerTemplateFields.BasicHeader(title);switch(key){
    case "ITEM":case "ITEM#":case "NO":case "序号":return "Item";
    case "DRAWING":return "Drawing";case "MODEL":return "Model";
    case "COLOURCODE":case "COLOURWAY":case "COLORWAY":case "COLOURNAME":case "COLORNAME":return "Color";
    case "BASEMATERIAL":return "BaseMaterial";case "TOTALORDERQTY":case "ORDERQTY":case "QUANTITY":case "数量":return "Quantity";
    case "SAMPLEQTY":return "SampleQty";case "UNIT":case "单位":return "Unit";
    case "UNITPRICE":case "FRAMEPRICE":return "UnitPrice";case "TOTALUNITPRICE":return "TotalUnitPrice";
    case "DEMOLENSPRICE":return "DemoLensPrice";case "SUNLENSPRICE":return "SunLensPrice";case "ITEMNET":return "ItemNet";
    case "SALESSAMPLEOPTICALFRAMEQTY":return "SalesSampleOpticalQty";case "SALESSAMPLESUNFRAMEQTY":return "SalesSampleSunQty";
    case "MASSPRODUCTIONOPTICALFRAMEQTY":return "MassOpticalQty";case "MASSPRODUCTIONSUNFRAMEQTY":return "MassSunQty";
    case "REQUESTEDDELIVERY":return "RequestedDelivery";case "LOT#":return "LotNo";case "SERIALNUMBERMARKING":return "SerialNumber";case "BARCODE/LOT":return "Barcode";case "REMARK":case "备注":return "Remark";
    case "MODELNAME":return "ModelName";case "SIZE":case "尺寸":return "Size";case "MOULDFEE":return "MouldFee";case "SAMPLEFEE":return "SampleFee";
    case "SKU":return "Sku";case "镜片":case "镜片描述":case "镜片颜色":case "LENS":return "Lens";
    case "物料编码":case "MATERIALCODE":return "MaterialCode";case "板料编码":return "BoardCode";case "电镀色":return "PlatingColor";
    case "SALESPERSON":return "Salesperson";case "BRCODE":return "BrCode";
    default:return "未映射（原值保留）";
   }
  }
  public static string Lens(Dictionary<string,string> fields){return string.Join("\n",new[]{"P38","P39","P41"}.Where(k=>fields.ContainsKey(k)&&!string.IsNullOrWhiteSpace(fields[k])).Select(k=>fields[k]).Distinct());}
  public static string SunLensHint(OrderLine row){
   var fields=row.CustomerFields;
   if(fields==null)return "";
   string sun,other;
   if(!fields.TryGetValue("P39",out sun)||string.IsNullOrWhiteSpace(sun)||row.Lens!=sun)return "";
   if(new[]{"P38","P40","P41"}.Any(k=>fields.TryGetValue(k,out other)&&!string.IsNullOrWhiteSpace(other)))return "";
   if(Regex.IsMatch(sun.Trim(),@"^(?:[-–—/]+|0|N/?A|NONE|NO|无|不需要|待定|TBD|取消)$|不配|不装|不含|不要|不是|\b(?:no|not|without)\b",RegexOptions.IgnoreCase))return "";
   if(row.Source!=null&&row.Source.Fields!=null&&row.Source.Fields.Values.Any(f=>f.Meaning=="P39"&&f.Cell!=null&&f.Cell.Formula!=""))return "";
   return "太阳";
  }
  public static bool NonTextModel(SourceCell cell){
   if(cell==null)return false;
   return cell.Type=="e"||cell.Type=="b"||cell.Type=="d"||
    Regex.IsMatch(cell.Formula??"", @"^\s*=?\s*(?:(?:_xlfn|_xlws)\.)*(?:DISPIMG|IMAGE)\s*\(",RegexOptions.IgnoreCase)||
    ImageModelText(cell.Value)||
    ((string.IsNullOrEmpty(cell.Type)||cell.Type=="n")&&PriceParser.Number(cell.Value).HasValue);
  }
  public static bool ImageModelText(string value){
   return Regex.IsMatch(value??"", @"^\s*=\s*(?:(?:_xlfn|_xlws)\.)*(?:DISPIMG|IMAGE)\s*\(",RegexOptions.IgnoreCase);
  }
  public static string DateText(string value,bool date1904){decimal number=PriceParser.Number(value)??-1;if(number>0&&number<2957000){try{return DateTime.FromOADate((double)number+(date1904?1462:0)).ToString("yyyy-MM-dd");}catch(ArgumentException){}}return value;}
 }
}
