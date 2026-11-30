using System;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;
namespace DoonPanelPreview {
 public static class CustomerTemplateFields {
  // Semantic IDs, independent of the column letter and optional P-number guide row.
  static readonly string[] Names={
   "Front Plating Color","Outer Rim plating Color","Inner Rim Plating Color","Bridge Plating Color","Top Bar Plating Color","End Piece Plating Color","Pad Arm Plating Color","Nose Pad Color","Temple Plating Color",
   "Front Acetate Color","Front Lamination Color","Acetate Nose Pad Color","Hinge Color","Wire Core Color","Temple(tips) Acetate Color","Temple(tips) Lamination Color","Rivet Color","LOGO Color","Clip On Plating Color","Clip On Acetate Color",
   "EndPiece outside insert","Endpiece inside insert","Tip Outside Decor Color","Tip Inner Decor Color","Temple Outside Decor Color","Temple Inner Decor color","Front Decor Colour","Temple Front Decor Color","Pad Arm Screws Color","Top Bar Screw Color","Rim lock screw","Hinge Screw Color","Pad Arm Screw","End Tip Insert Screw","Temple Insert Screw","End Piece Insert Screw","Temple screw",
   "Demo Lenses Color","Sun Lenses Color","Clip On Lens Color","Customer Provide Lens","Filter category","Nut Color 1","Nut Color 2","Screw thread 1","Screw thread 2","Screw head","UP sticker Color","Engraving with Oil Color","Stamp Foil Color","Epoxy Color","Fake Screw","Others","Diamond Eyes","Pendant Jewellery"
  };
  static readonly string[] Chinese={"电镀色-正面前圈","电镀色-正面外圈","电镀色-正面内圈","电镀色-中梁","电镀色-横梁(眉梁)","电镀色-庄头","电镀色-托臂","电镀色-鼻叶","电镀色-镜脾","板料色-前圈","板料色-圈拼料","板料色-鼻叶粒","电镀色-铰链","电镀色-铜芯","板料色-镜脾(脾套)","板料色-脾(套)拼料","电镀色-钉(铆钉)","电镀色-LOGO","挂架色-金属","挂架色-板料","装饰色-庄头外","装饰色-庄头内","装饰色-脾尾外","装饰色-脾尾内","装饰色-脾身外","装饰色-脾身内","装饰色-圈身","装饰色-脾头","螺丝色-叶子","螺丝色-横梁","螺丝色-夹口","螺丝色-铰链","螺丝色-托臂粒","螺丝色-脾尾装饰","螺丝色-脾身装饰","螺丝色-庄头装饰","螺丝色-镜脾(套)","镜片色-塑胶光学片","镜片色-塑胶太阳片","镜片色-挂架","镜片色-客供","镜片色类#","丝通色1","丝通色2","螺母色1","螺母色2","螺帽色","UP贴色","镭射抹油色","烫印色","滴胶色","假丝-装饰","其他","眼睛石色","吊坠宝石颜色"};
  static string Key(string text){return Regex.Replace(PriceParser.Key(text).Replace("COLOUR","COLOR"),@"[^\p{L}\p{N}]","");}
  static readonly Dictionary<string,string> Catalog=Build();
  static Dictionary<string,string> Build(){var map=new Dictionary<string,string>();for(int i=0;i<Names.Length;i++){map[Key(Names[i])]="P"+(i+1);map[Key(Chinese[i])]="P"+(i+1);}
   // Source spelling variants retained by the supplied templates.
   map[Key("Temple��tips) Acetate Color")]="P15";map[Key("Temple��tips) Lamination Color")]="P16";
   map[Key("Gemstones on Front Frame")]="P54";map[Key("Diamonds on Temples")]="P55";return map;
  }
  public static string PField(string title){string value;foreach(var line in (title??"").Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries))if(Catalog.TryGetValue(Key(line),out value))return value;
   string code=PriceParser.Key(title);return Regex.IsMatch(code,@"^P(?:[1-9]|[1-4][0-9]|5[0-5])$")?code:"";
  }
  public static string BasicHeader(string title){var lines=(title??"").Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries);string first=lines.FirstOrDefault()??"";
   string key=PriceParser.Key(first).Replace(":","");switch(Key(first)){
    case "图纸号":case "图纸编号":case "图号":case "DRAWINGNO":case "DRAWINGNUMBER":return "DRAWING";
    case "MODELCODE":case "MODELNO":case "MODELNUMBER":case "客款号":case "款号":case "客款编号":return "MODEL";
    case "色号":case "COLORCODE":case "COLORNO":case "COLORNUMBER":return "COLOURCODE";
    case "BASEMATERIAL":case "基础材质":case "基材":return "BASEMATERIAL";
    case "订单总数量":case "订单总量":case "TOTALORDERQTY":case "TOTALORDERQUANTITY":return "TOTALORDERQTY";
    case "ORDERQUANTITY":case "ORDERQTY":case "订单数量":return "ORDERQTY";
    case "SAMPLEQTY":case "SAMPLEQUANTITY":case "样办数量":case "樣辦數量":case "样品数量":return "SAMPLEQTY";
    case "UNITPRICE":case "PRICE":case "单价":case "价格":case "销售单价":return "UNITPRICE";
    case "TOTALUNITPRICE":case "总单价":case "合计单价":return "TOTALUNITPRICE";
    case "SUNLENSPRICE":case "SUNLENSESPRICE":case "太阳镜片价格":case "太阳镜片单价":return "SUNLENSPRICE";
    case "DEMOLENSPRICE":case "DEMOLENSESPRICE":case "光学镜片价格":case "光学镜片单价":return "DEMOLENSPRICE";
    case "MOULDFEE":case "MOLDFEE":case "模具费":return "MOULDFEE";
    case "SAMPLEFEE":case "样办费":case "样品费":return "SAMPLEFEE";
    case "销售办光学架数量":case "销售样品光学框数量":case "SALESSAMPLEOPTICALFRAMEQTY":case "SALESSAMPLEOPTICALFRAMEQUANTITY":return "SALESSAMPLEOPTICALFRAMEQTY";
    case "销售办太阳架数量":case "销售样品太阳框数量":case "SALESSAMPLESUNFRAMEQTY":case "SALESSAMPLESUNFRAMEQUANTITY":return "SALESSAMPLESUNFRAMEQTY";
    case "大货光学架数量":case "量产光学框数量":case "MASSPRODUCTIONOPTICALFRAMEQTY":case "MASSPRODUCTIONOPTICALFRAMEQUANTITY":return "MASSPRODUCTIONOPTICALFRAMEQTY";
    case "大货太阳架数量":case "量产太阳框数量":case "MASSPRODUCTIONSUNFRAMEQTY":case "MASSPRODUCTIONSUNFRAMEQUANTITY":return "MASSPRODUCTIONSUNFRAMEQTY";
    case "REQUESTEDDELIVERY":case "REQUESTEDDELIVERYDATE":case "DELIVERYDATE":case "交货期":case "交期":case "交货日期":case "要求交期":case "要求交货期":case "要求交货日期":case "要求交货日":return "REQUESTEDDELIVERY";
    case "SALES":case "SALESPERSON":case "SALESREP":case "SALESREPRESENTATIVE":case "业务员":case "销售员":return "SALESPERSON";
    case "BRCODE":case "度昂二维码":return "BRCODE";
    default:return key;
   }
  }
  public static string CodingPlatingValue(string original){
   var lines=(original??"").Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Select(s=>s.Trim()).Where(s=>s!="").Distinct().ToList();
   // Use the Chinese value actually written in a bilingual cell, never translate it.
   var chinese=lines.Where(s=>Regex.IsMatch(s,@"[\u3400-\u9FFF]")).ToList();
   return chinese.Count==1?chinese[0]:lines.Count==1?lines[0]:original??"";
  }
  public static Dictionary<int,string> MapPFields(Dictionary<int,string> headers){var map=new Dictionary<int,string>();foreach(var entry in headers){string p=PField(entry.Value);if(p=="")continue;
    if(map.Values.Contains(p))throw new System.IO.InvalidDataException("表头重复对应 "+p+"，请核对栏目名称，避免覆盖原值。");map.Add(entry.Key,p);
   }return map;
  }
 }
}
