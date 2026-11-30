using System;
using System.Linq;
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
    case "DRAWING":return "Drawing";case "MODEL":return "Model";case "COLOURCODE":case "COLOURWAY":return "Color";
    case "BASEMATERIAL":return "BaseMaterial";case "TOTALORDERQTY":case "QUANTITY":return "Quantity";case "UNIT":case "单位":return "Unit";
    case "UNITPRICE":case "FRAMEPRICE":case "单价":return "UnitPrice";case "DEMOLENSPRICE":return "DemoLensPrice";case "SUNLENSPRICE":return "SunLensPrice";case "ITEMNET":return "ItemNet";
    case "SALESSAMPLEOPTICALFRAMEQTY":return "SalesSampleOpticalQty";case "SALESSAMPLESUNFRAMEQTY":return "SalesSampleSunQty";
    case "MASSPRODUCTIONOPTICALFRAMEQTY":return "MassOpticalQty";case "MASSPRODUCTIONSUNFRAMEQTY":return "MassSunQty";
    case "REQUESTEDDELIVERY":return "RequestedDelivery";case "LOT#":return "LotNo";case "SERIALNUMBERMARKING":return "SerialNumber";case "BARCODE/LOT":return "Barcode";case "REMARK":case "备注":return "Remark";
    case "MODELNAME":return "ModelName";case "SIZE":return "Size";case "MOULDFEE":return "MouldFee";case "SAMPLEFEE":return "SampleFee";
    case "SALESPERSON":return "Salesperson";case "BRCODE":return "BrCode";
    default:return "未映射（原值保留）";
   }
  }
  public static string Lens(Dictionary<string,string> fields){return string.Join("\n",new[]{"P38","P39","P41"}.Where(k=>fields.ContainsKey(k)&&!string.IsNullOrWhiteSpace(fields[k])).Select(k=>fields[k]).Distinct());}
  public static string DateText(string value,bool date1904){decimal number=PriceParser.Number(value)??-1;if(number>0&&number<2957000){try{return DateTime.FromOADate((double)number+(date1904?1462:0)).ToString("yyyy-MM-dd");}catch(ArgumentException){}}return value;}
 }
}
