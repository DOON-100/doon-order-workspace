using System;
using System.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public static class OrderMaterial {
  public const string CodePolicy="customer-base-material-optional-model-p1-unique-p10-v4";
  // Name/loss recognition is separate from the full code prefix.
  static readonly string[] Frames={"AC","TI","SS","CP","NJ","MU+SS"};
  public static string Frame(string raw){string key=PriceParser.Key(raw);if(!key.EndsWith("/SUN",StringComparison.Ordinal))return key;string root=key.Substring(0,key.Length-4);return Frames.Contains(root)?root:key;}
  public static string FrameForDefaults(string raw){
   string frame=Frame(raw);
   // 钛配胶太阳架 uses a complete titanium frame with acetate parts.
   return frame=="TI+AC/SUN"?"TI":frame;
  }
  public static string SourceCategory(PriceRow source){return OrderItemCode.CustomerTemplate(source)?CodingEngine.Clean(string.IsNullOrWhiteSpace(source.BaseMaterial)?source.Category:source.BaseMaterial):PriceParser.Key(source.Category);}
  public static string Category(OrderLine line){return OrderItemCode.CustomerTemplate(line.Source)?CodingEngine.Clean(line.Category):PriceParser.Key(line.Category);}
 }
}
