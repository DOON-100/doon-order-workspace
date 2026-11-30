using System;
using System.Linq;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
namespace DoonPanelPreview {
 // Object member and dictionary enumeration order are not a business change.
 // Normalize them before comparing persisted rules or stamping export reviews.
 public static class StableJson {
  public static string Serialize(object value){return Text(PriceParser.Json.Serialize(value));}
  public static string Text(string json){return Value(PriceParser.Json.DeserializeObject(json));}
  static string Value(object value){
   var dictionary=value as IDictionary<string,object>;
   if(dictionary!=null)return "{"+string.Join(",",dictionary.OrderBy(p=>p.Key,StringComparer.Ordinal).Select(p=>PriceParser.Json.Serialize(p.Key)+":"+Value(p.Value)))+"}";
   if(value is decimal)return ((decimal)value).ToString("G29",CultureInfo.InvariantCulture);
   if(value is double)return ((double)value).ToString("R",CultureInfo.InvariantCulture);
   if(value is float)return ((float)value).ToString("R",CultureInfo.InvariantCulture);
   var sequence=value as IEnumerable;if(sequence!=null&&!(value is string))return "["+string.Join(",",sequence.Cast<object>().Select(Value))+"]";
   return PriceParser.Json.Serialize(value);
  }
 }
}
