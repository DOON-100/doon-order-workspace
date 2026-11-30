using System;
using System.IO;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
namespace DoonPanelPreview {
 public sealed class DeliveryChoice {public string Date="",Limit="",Requested="",Basis="",Error="";}
 public static class OrderDelivery {
  public const string Policy="delivery-earlier-of-request-and-bill-plus-105-current-year-v2";
  public const int Days=105;
  public static bool Bill(string value,out DateTime date){return DateTime.TryParseExact(value,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out date);}
  public static bool Requested(string value,DateTime today,out DateTime date,out bool inferred){
   date=DateTime.MinValue;inferred=false;string text=(value??"").Trim().Normalize(System.Text.NormalizationForm.FormKC);
   if(DateTime.TryParseExact(text,new[]{"yyyy-MM-dd","yyyy-M-d","yyyy/M/d","yyyy.MM.dd","yyyy.M.d","yyyy年M月d日","yyyyMMdd"},CultureInfo.InvariantCulture,DateTimeStyles.AllowWhiteSpaces,out date))return true;
   var shortYear=Regex.Match(text,@"^(\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日?$");
   if(shortYear.Success)return Make(2000+int.Parse(shortYear.Groups[1].Value),int.Parse(shortYear.Groups[2].Value),int.Parse(shortYear.Groups[3].Value),out date);
   var monthDay=Regex.Match(text,@"^(\d{1,2})(?:月|[/.-])\s*(\d{1,2})日?$");
   if(!monthDay.Success)return false;
   inferred=true;int month=int.Parse(monthDay.Groups[1].Value),day=int.Parse(monthDay.Groups[2].Value);
   if(Make(today.Year,month,day,out date)&&date>=today.Date)return true;
   return Make(today.Year+1,month,day,out date);
  }
  static bool Make(int year,int month,int day,out DateTime date){try{date=new DateTime(year,month,day);return true;}catch(ArgumentOutOfRangeException){date=DateTime.MinValue;return false;}}
  static OrderSourceField Field(OrderLine line){return line.Source==null||line.Source.Fields==null?null:line.Source.Fields.Values.FirstOrDefault(f=>f!=null&&f.Meaning=="RequestedDelivery");}
  // Old drafts lack format IDs. Read their archived originals without changing the draft or database.
  public static Dictionary<string,string> SourceFormats(OrderDraft draft,OrderContext context){
   var result=new Dictionary<string,string>();var books=new Dictionary<string,List<SourceSheet>>();
   foreach(var line in draft.Lines){var field=Field(line);if(field==null||field.Cell==null)continue;
    if(!string.IsNullOrEmpty(field.NumberFormatId)){result[line.Id]=field.NumberFormatId;continue;}
    if(string.IsNullOrEmpty(context.SourceDirectory)||PriceParser.Number(field.Cell.Value)==null)continue;
    string hash=string.IsNullOrEmpty(line.Source.Hash)?draft.SourceHash:line.Source.Hash;
    if(!Regex.IsMatch(hash??"",@"^[a-fA-F0-9]{64}$"))throw new IOException("订单原件标识无效");
    List<SourceSheet> sheets;if(!books.TryGetValue(hash,out sheets)){
     byte[] bytes=XlsxSource.ReadFile(Path.Combine(context.SourceDirectory,hash+".xlsx"));
     if(!string.Equals(PriceParser.Hash(bytes),hash,StringComparison.OrdinalIgnoreCase))throw new IOException("订单原件校验失败");
     try{sheets=XlsxSource.Read(bytes);}catch(Exception ex){if(!(ex is InvalidDataException)&&!(ex is System.Xml.XmlException))throw;throw new IOException("订单原件格式无法读取",ex);}books[hash]=sheets;
    }
    var sheet=sheets.FirstOrDefault(s=>s.Name==line.Source.Sheet);string id;
    if(sheet==null||!sheet.NumberFormats.TryGetValue(field.Cell.Address,out id))throw new IOException("找不到原件中的交期单元格");
    result[line.Id]=id;
   }return result;
  }
  static bool Yearless(OrderSourceField field,string fallback){
   if(field==null||field.Cell==null||PriceParser.Number(field.Cell.Value)==null)return false;
   string format=field.Cell.Format??"";
   if(format!=""){
    format=Regex.Replace(format,@"""[^""]*""|\[[^\]]*\]|\\.","").ToLowerInvariant();
    return format.Contains("m")&&format.Contains("d")&&!Regex.IsMatch(format,"[yeg]");
   }
   // Simplified-Chinese Excel built-ins; notably 58 displays m月d日, without the stored year.
   string id=string.IsNullOrEmpty(field.NumberFormatId)?fallback:field.NumberFormatId;
   return new[]{"16","28","29","51","53","54","58"}.Contains(id);
  }
  public static DeliveryChoice Resolve(OrderSettings settings,OrderLine line){return Resolve(settings,line,DateTime.Today);}
  public static DeliveryChoice Resolve(OrderSettings settings,OrderLine line,DateTime today){return Resolve(settings,line,today,null);}
  public static DeliveryChoice Resolve(OrderSettings settings,OrderLine line,DateTime today,string fallbackFormat){
   var result=new DeliveryChoice();DateTime bill;if(!Bill(settings.BillDate,out bill))return result;
   DateTime limit;try{limit=bill.AddDays(Days);}catch(ArgumentOutOfRangeException){result.Error="单据日期无法计算105天交期";return result;}
   result.Limit=limit.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);string source=line.Source==null?"":line.Source.RequestedDelivery??"";
   string raw=string.IsNullOrWhiteSpace(line.RequestedDelivery)?source:line.RequestedDelivery;result.Requested=raw??"";
   bool formula=line.Source!=null&&line.Source.Fields!=null&&line.Source.Fields.Values.Any(f=>f.Meaning=="RequestedDelivery"&&f.Cell!=null&&!string.IsNullOrEmpty(f.Cell.Formula));
   if(formula&&string.IsNullOrWhiteSpace(line.Note)&&(string.IsNullOrWhiteSpace(line.RequestedDelivery)||line.RequestedDelivery==source)){result.Error="要求交期含公式缓存，请核对交期或填写核对依据";return result;}
   if(string.IsNullOrWhiteSpace(raw)){result.Date=result.Limit;result.Basis="原单未填交期；单据日期 "+settings.BillDate+" + 105天 = "+result.Date;return result;}
   string requestedText=raw;DateTime stored;
   if((string.IsNullOrWhiteSpace(line.RequestedDelivery)||line.RequestedDelivery==source)&&Yearless(Field(line),fallbackFormat)&&Bill(source,out stored))requestedText=stored.Month+"月"+stored.Day+"日";
   DateTime request;bool inferred;if(!Requested(requestedText,today,out request,out inferred)){result.Error="无法识别要求交期，请核对月日或完整日期："+raw;return result;}
   string normalized=request.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);result.Date=(request<=limit?request:limit).ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
   result.Basis="要求交期 "+normalized+(inferred?"（未写年份，按当前日期 "+today.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture)+" 判断今年或明年）":"")+"；单据日期 "+settings.BillDate+" + 105天 = "+result.Limit+"；取较早日期 "+result.Date;
   if(request<bill)result.Error="要求交期 "+normalized+" 早于单据日期，请核对原单年份或日期";
   return result;
  }
 }
}
