using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

namespace DoonPanelPreview {
 public sealed class SourceCell {
  public string Address="", Value="", Formula="", Format="", Type="";
 }
 internal sealed class SharedFormulaAnchor {
  internal string Address,Range,Formula;
 }
 public sealed class SourceSheet {
  public Dictionary<string,string> NumberFormats=new Dictionary<string,string>();
  internal Dictionary<string,string> SharedFormulaIds=new Dictionary<string,string>();
  internal Dictionary<string,SharedFormulaAnchor> SharedFormulaAnchors=new Dictionary<string,SharedFormulaAnchor>();
  public string NumberFormat(int row,int col){string value;return NumberFormats.TryGetValue(Get(row,col).Address,out value)?value:"";}
  public string Name=""; public bool Hidden,Date1904;
  public Dictionary<string,SourceCell> Cells=new Dictionary<string,SourceCell>();
  public Dictionary<string,string> Merges=new Dictionary<string,string>();
  public int LastRow;
  public SourceCell Get(int row,int col) {string a=XlsxSource.Address(row,col),anchor;SourceCell c;if(Merges.TryGetValue(a,out anchor))a=anchor;return Cells.TryGetValue(a,out c)?c:new SourceCell{Address=a};}
 }
 public static class XlsxSource {
  static byte[] ReadOnce(string file){using(var input=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))using(var output=new MemoryStream()){if(input.Length>32*1024*1024)throw new InvalidDataException("文件超过 32 MiB 限制。");var buffer=new byte[65536];int n;while((n=input.Read(buffer,0,buffer.Length))>0){if(output.Length+n>32*1024*1024)throw new InvalidDataException("文件超过读取限制。");output.Write(buffer,0,n);}return output.ToArray();}}
  public static byte[] ReadFile(string file){var first=ReadOnce(file);var second=ReadOnce(file);if(PriceParser.Hash(first)!=PriceParser.Hash(second))throw new IOException("文件正在变化，请完成保存后重试。");return first;}
  static readonly XNamespace S="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  static string Attr(XElement e,string name){return (string)e.Attribute(name)??"";}
  public static string Address(int row,int col){string s="";while(col>0){col--;s=(char)('A'+col%26)+s;col/=26;}return s+row;}
  public static int Col(string a){int n=0;foreach(char c in a.ToUpperInvariant()){if(c<'A'||c>'Z')break;n=n*26+c-'A'+1;}return n;}
  static int Row(string a){return int.Parse(Regex.Match(a,@"\d+$").Value,CultureInfo.InvariantCulture);}
  static XDocument Xml(ZipArchive z,string p){var e=z.GetEntry(p);if(e==null)throw new InvalidDataException("工作簿缺少必要结构："+p);using(var stream=e.Open())using(var reader=XmlReader.Create(stream,new XmlReaderSettings {DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=64000000})){return XDocument.Load(reader);}}
  public static List<SourceSheet> Read(byte[] bytes) {
   if(bytes.Length>32*1024*1024)throw new InvalidDataException("文件超过 32 MiB 限制。");
   using(var mem=new MemoryStream(bytes))using(var zip=new ZipArchive(mem,ZipArchiveMode.Read)){
    if(zip.Entries.Count>10000||zip.Entries.Sum(x=>x.Length)>128*1024*1024)throw new InvalidDataException("工作簿解压内容超过限制。");
    var shared=zip.GetEntry("xl/sharedStrings.xml")==null?new List<string>():Xml(zip,"xl/sharedStrings.xml").Root.Elements(S+"si").Select(x=>string.Concat(x.Descendants(S+"t").Select(t=>t.Value))).ToList();
    var styleIds=new List<string>();var styles=new List<string>();if(zip.GetEntry("xl/styles.xml")!=null){var st=Xml(zip,"xl/styles.xml");var formats=st.Descendants(S+"numFmt").ToDictionary(x=>Attr(x,"numFmtId"),x=>Attr(x,"formatCode"));var xf=st.Root.Element(S+"cellXfs");if(xf!=null)foreach(var x in xf.Elements()){string fmt;styleIds.Add(Attr(x,"numFmtId"));styles.Add(formats.TryGetValue(Attr(x,"numFmtId"),out fmt)?fmt:"");}}
    var rels=Xml(zip,"xl/_rels/workbook.xml.rels").Root.Elements().Where(x=>Attr(x,"TargetMode")!="External").ToDictionary(x=>Attr(x,"Id"),x=>Attr(x,"Target"));
    var workbook=Xml(zip,"xl/workbook.xml");var properties=workbook.Root.Element(S+"workbookPr");bool date1904=properties!=null&&(Attr(properties,"date1904")=="1"||Attr(properties,"date1904")=="true");
    var result=new List<SourceSheet>();foreach(var meta in workbook.Descendants(S+"sheet")){
     string rel=(string)meta.Attribute(XName.Get("id","http://schemas.openxmlformats.org/officeDocument/2006/relationships"));string target;if(!rels.TryGetValue(rel,out target))throw new InvalidDataException("工作表链接不可用。");
     var uri=new Uri(new Uri("https://local.invalid/xl/workbook.xml"),target);if(uri.Host!="local.invalid"||!uri.AbsolutePath.StartsWith("/xl/worksheets/",StringComparison.Ordinal))throw new InvalidDataException("工作表路径无效。");
     var xml=Xml(zip,Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')));var sheet=new SourceSheet{Name=Attr(meta,"name"),Hidden=Attr(meta,"state")=="hidden"||Attr(meta,"state")=="veryHidden",Date1904=date1904};
     foreach(var cell in xml.Descendants(S+"sheetData").Descendants(S+"c")){
      string a=Attr(cell,"r");if(!Regex.IsMatch(a,@"^[A-Z]{1,3}[1-9][0-9]*$"))continue;int row=Row(a);if(row>50000||Col(a)>1000)throw new InvalidDataException("工作表行列超过支持范围。");
      var formulaNode=cell.Element(S+"f");
      string type=Attr(cell,"t"),v=(string)cell.Element(S+"v")??"",formula=formulaNode==null?"":(formulaNode.Value==""?"[共享公式，原件保留]":formulaNode.Value);int index;
      if(formulaNode!=null&&Attr(formulaNode,"t")=="shared"){
       string id=Attr(formulaNode,"si");
       if(id!=""){
        if(formulaNode.Value=="")sheet.SharedFormulaIds[a]=id;
        else sheet.SharedFormulaAnchors[id]=sheet.SharedFormulaAnchors.ContainsKey(id)?null:new SharedFormulaAnchor{Address=a,Range=Attr(formulaNode,"ref"),Formula=formulaNode.Value};
       }
      }
      if(type=="s"){if(v=="")v="";else if(!int.TryParse(v,out index)||index<0||index>=shared.Count)throw new InvalidDataException("共享文本索引无效。");else v=shared[index];}else if(type=="inlineStr")v=string.Concat(cell.Descendants(S+"t").Select(t=>t.Value));
      string fmt=int.TryParse(Attr(cell,"s"),out index)&&index>=0&&index<styles.Count?styles[index]:"";sheet.NumberFormats[a]=index>=0&&index<styleIds.Count?styleIds[index]:"0";sheet.Cells[a]=new SourceCell{Address=a,Value=v,Formula=formula,Format=fmt,Type=type};sheet.LastRow=Math.Max(row,sheet.LastRow);
     }
     foreach(var merge in xml.Descendants(S+"mergeCell")){var ends=Attr(merge,"ref").Split(':');if(ends.Length!=2)continue;int r1=Row(ends[0]),r2=Row(ends[1]),c1=Col(ends[0]),c2=Col(ends[1]);if(r2>50000||c2>1000||(long)(r2-r1+1)*(c2-c1+1)>100000)throw new InvalidDataException("合并范围超过限制。");for(int r=r1;r<=r2;r++)for(int c=c1;c<=c2;c++)sheet.Merges[Address(r,c)]=ends[0];}
     result.Add(sheet);
    }return result;
   }
  }
 }
 public sealed class PriceRow {
  public string Category="",BaseMaterial="",Board="",PlatingColor="",MaterialCode="";public bool BoardIsCode;
  public string Salesperson{get;set;} public string SalespersonIssue{get;set;} public string BrCode{get;set;}
  public string Lens{get;set;} public string RawPrice{get;set;} public string Id{get;set;} public string Customer{get;set;} public string Drawing{get;set;} public string Model{get;set;} public string Sku{get;set;} public string Color{get;set;} public string Kind{get;set;} public string Unit{get;set;} public string Currency{get;set;} public string BasePrice{get;set;} public string Plating{get;set;} public string Moq{get;set;} public string UnitPrice{get;set;} public string Quantity{get;set;} public string Pi{get;set;} public string Po{get;set;} public string Sheet{get;set;} public int Row{get;set;} public string File{get;set;} public string Hash{get;set;} public string Status{get;set;} public string Notes{get;set;} public string Evidence{get;set;} public string PriceCell{get;set;} public string RawDrawing{get;set;} public string RawModel{get;set;} public string Formula{get;set;}
  // Customer-template-only data. These values are retained for customer/PMC views and
  // deliberately never participate in the Kingdee export row or coding rule.
  public Dictionary<string,string> CustomerFields{get;set;}
  public Dictionary<string,string> SourceFields{get;set;}
  public Dictionary<string,string> FieldSources{get;set;}
  public int HeaderRow{get;set;}
  public Dictionary<string,OrderSourceField> Fields{get;set;}
  public Dictionary<string,SourceCell> DocumentCells{get;set;}
  public Dictionary<string,SourceCell> FooterCells{get;set;}
  public string ModelName{get;set;} public string Size{get;set;} public string RequestedDelivery{get;set;} public string LotNo{get;set;} public string SerialNumber{get;set;} public string Barcode{get;set;}
  public string SalesSampleOpticalQty{get;set;} public string SalesSampleSunQty{get;set;} public string MassOpticalQty{get;set;} public string MassSunQty{get;set;}
 }
 public sealed class ParsedFile {public List<PriceRow> Rows=new List<PriceRow>();public List<string> Skipped=new List<string>(); public string Hash="";public byte[] Bytes;public string Name="";}
 public static class PriceParser {
  public const string Version="invoice-prices-v1";
  public static readonly JavaScriptSerializer Json=new JavaScriptSerializer {MaxJsonLength=64*1024*1024};
  public static string Hash(byte[] data){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();}
  public static string Key(string s){return Regex.Replace((s??"").Normalize(NormalizationForm.FormKC),@"[\s\u200B\uFEFF]+","").ToUpperInvariant();}
  public static string DrawingKey(string s){var lines=(s??"").Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Select(x=>x.Trim()).Where(x=>x!="").ToList();var display=string.Join(" / ",lines);return Regex.Replace(Key(display),@"-(?:AC\+TI|TI\+AC|AC|TI|SS|SUN)$","");}
  public static decimal? Number(string s){decimal n;return decimal.TryParse(s,NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out n)?(decimal?)n:null;}
  public static string Num(decimal? d){return d.HasValue?d.Value.ToString("0.############################",CultureInfo.InvariantCulture):"";}
  static string Head(string s){return Key(s).Replace(":","");}
  static int CellRow(SourceCell cell){return int.Parse(Regex.Match(cell.Address,@"\d+$").Value,CultureInfo.InvariantCulture);}
  static int Find(Dictionary<int,string> h,Func<string,bool> test){var cols=h.Where(x=>test(x.Value)).Select(x=>x.Key).ToList();if(cols.Count>1)throw new InvalidDataException("表头存在多个同类字段，须先明确字段映射。");return cols.FirstOrDefault();}
  static bool ColorHeader(string title){return new[]{"COLOURWAY","COLORWAY","COLOURNAME","COLORNAME","COLOURCODE","COLORCODE","色号","COLORNO."}.Contains(title);}
  static Dictionary<int,string> HeaderTitles(SourceSheet sheet,int row,int lastColumn){
   var titles=new Dictionary<int,string>();
   for(int col=1;col<=lastColumn;col++){
    var cell=sheet.Get(row,col);
    if(!string.IsNullOrWhiteSpace(cell.Value)&&col==XlsxSource.Col(cell.Address))titles[col]=cell.Value;
   }
   return titles;
  }
  static bool BilingualHeader(SourceSheet sheet,int row,Dictionary<int,string> primary,Dictionary<int,string> secondary){
   return primary.Any(p=>CustomerTemplateFields.BasicHeader(p.Value)=="DRAWING"&&secondary.ContainsKey(p.Key)
    &&CustomerTemplateFields.BasicHeader(secondary[p.Key])=="DRAWING"
    &&sheet.Get(row,p.Key).Address!=sheet.Get(row+1,p.Key).Address);
  }
  static bool IdentityHeader(string title){return title=="DRAWING"||title=="MODEL"||ColorHeader(title);}
  static void ReadSupplementalHeaders(SourceSheet sheet,int firstRow,Dictionary<int,string> titles,Dictionary<int,string> headers,ILookup<int,SourceCell> occupiedRows){
   // Use the identity columns already found to stop at the first detail row.
   // Only recognized heading labels can attach a new field to an unused column.
   foreach(var row in occupiedRows.Where(r=>r.Key>=firstRow).OrderBy(r=>r.Key)){
    if(row.Any(cell=>CustomerTemplateFields.BasicHeader(cell.Value)=="DRAWING"))break;
    bool detail=headers.Where(p=>IdentityHeader(p.Value)).Any(p=>{
     string value=sheet.Get(row.Key,p.Key).Value;
     return !string.IsNullOrWhiteSpace(value)&&!IdentityHeader(CustomerTemplateFields.BasicHeader(value));
    });
    if(detail)break;
    foreach(var cell in row){
     if(cell.Formula!=""||Regex.IsMatch(Key(cell.Value),@"^P[0-9]+$")||SourceFieldAudit.Meaning(cell.Value)=="未映射（原值保留）")continue;
     int column=XlsxSource.Col(cell.Address);
     if(headers.ContainsKey(column))continue;
     titles.Add(column,cell.Value);
     headers.Add(column,CustomerTemplateFields.BasicHeader(cell.Value));
    }
   }
  }
  static SourceCell SelectQuantity(SourceSheet sheet,int row,int quantity,int[] detailColumns){
   var total=quantity>0?sheet.Get(row,quantity):new SourceCell();
   if(!string.IsNullOrWhiteSpace(total.Value)||!string.IsNullOrEmpty(total.Formula))return total;
   var details=detailColumns.Where(c=>c>0).Select(c=>sheet.Get(row,c))
    .Where(c=>!string.IsNullOrWhiteSpace(c.Value)||!string.IsNullOrEmpty(c.Formula)).GroupBy(c=>c.Address).Select(g=>g.First()).ToList();
   if(details.Count==0)return total;
   if(details.Count==1)return details[0];
   var combined=new SourceCell{Address=string.Join(" + ",details.Select(c=>c.Address)),Formula=details.Any(c=>c.Formula!="")?"[分项含公式]":""};
   var numbers=details.Select(c=>c.Type=="e"||c.Type=="b"?null:Number(c.Value.Trim())).ToList();
   if(numbers.Any(n=>!n.HasValue||n<0))return combined;
   try{combined.Value=Num(numbers.Sum());}catch(OverflowException){}
   return combined;
  }
  static SourceCell SelectPrice(SourceSheet sheet,int row,List<int> columns){var filled=columns.Select(c=>sheet.Get(row,c)).Where(c=>!string.IsNullOrWhiteSpace(c.Value)||c.Formula!="").ToList();
   if(filled.Select(c=>c.Value+"|"+c.Format).Distinct().Count()>1)throw new InvalidDataException("单价栏存在多个不同的非空值："+string.Join("、",filled.Select(c=>c.Address))+"，请核对价格来源。");
   return filled.FirstOrDefault()??(columns.Count>0?sheet.Get(row,columns[0]):new SourceCell());
  }
  static bool VerifiedLiteralPrice(SourceCell cell){if(cell.Formula=="")return false;string expression=Key(cell.Formula).TrimStart('=');
   if(!Regex.IsMatch(expression,@"^[+-]?\d+(?:\.\d+)?(?:[+-]\d+(?:\.\d+)?)+$"))return false;
   try{decimal sum=0;foreach(Match term in Regex.Matches(expression,@"[+-]?\d+(?:\.\d+)?"))sum=checked(sum+decimal.Parse(term.Value,CultureInfo.InvariantCulture));return Number(cell.Value)==sum;}catch(OverflowException){return false;}
  }
  static string PriceCurrency(string format){
   string value=(format??"").ToUpperInvariant();
   return Regex.IsMatch(value,@"US\$|USD")?"USD":Regex.IsMatch(value,@"CNY|RMB|￥|¥")?"CNY":Regex.IsMatch(value,@"EUR|€")?"EUR":"";
  }
  static List<string> RowPriceReferences(SourceSheet sheet,SourceCell total){
   string expression=total.Formula,id;
   int offset=0;
   if(sheet.SharedFormulaIds.TryGetValue(total.Address,out id)){
    SharedFormulaAnchor anchor;
    if(!sheet.SharedFormulaAnchors.TryGetValue(id,out anchor)||anchor==null)return null;
    var range=Regex.Match(anchor.Range,@"^(?<col>[A-Z]{1,3})(?<first>[1-9]\d*):\k<col>(?<last>[1-9]\d*)$");
    int first,last,row=CellRow(total);
    if(!range.Success||!int.TryParse(range.Groups["first"].Value,out first)||!int.TryParse(range.Groups["last"].Value,out last)||
      anchor.Address!=range.Groups["col"].Value+first||XlsxSource.Col(anchor.Address)!=XlsxSource.Col(total.Address)||row<first||row>last)return null;
    expression=anchor.Formula;offset=row-first;
   }
   expression=Key(expression).TrimStart('=');
   if(!Regex.IsMatch(expression,@"^\$?[A-Z]{1,3}\$?[1-9]\d*(?:\+\$?[A-Z]{1,3}\$?[1-9]\d*)+$"))return null;
   var refs=new List<string>();
   foreach(string text in expression.Split('+')){
    var term=Regex.Match(text,@"^(?<col>\$?[A-Z]+)(?<fixed>\$?)(?<row>\d+)$");
    int row;
    if(!int.TryParse(term.Groups["row"].Value,out row)||row>50000)return null;
    if(term.Groups["fixed"].Value=="")row+=offset;
    refs.Add(term.Groups["col"].Value.TrimStart('$')+row.ToString(CultureInfo.InvariantCulture));
   }
   return refs;
  }
  static bool VerifiedRowPrice(SourceSheet sheet,SourceCell total,IEnumerable<SourceCell> components,ref string currency,out decimal sum){
   sum=0;
   var refs=RowPriceReferences(sheet,total);
   if(refs==null||refs.Distinct().Count()!=refs.Count)return false;
   var expected=components.GroupBy(c=>c.Address).ToDictionary(g=>g.Key,g=>g.First());
   var currencies=new HashSet<string>();
   if(currency!="")currencies.Add(currency);
   try{
    foreach(string reference in refs){
     SourceCell part;
     if(!expected.TryGetValue(reference,out part)||part.Type=="e"||part.Type=="b"||(part.Formula!=""&&!VerifiedLiteralPrice(part)))return false;
     decimal? amount=Number(part.Value);
     if(!amount.HasValue||amount<0)return false;
     string code=PriceCurrency(part.Format);
     if(code!="")currencies.Add(code);
     sum=checked(sum+amount.Value);
    }
   }catch(OverflowException){return false;}
   // Excel stores approximate floating-point caches. Accept only rounding noise
   // and pass the exact, independently calculated currency amount to export.
   decimal? cached=Number(total.Value);
   if(currencies.Count>1||!cached.HasValue||cached<0||Math.Abs(cached.Value-sum)>Math.Max(1m,sum)*0.000000000000001m)return false;
   currency=currencies.FirstOrDefault()??"";
   return true;
  }
  const string CustomerLabel=@"^CUSTOMER(CODE|NO\.?|NUMBER|NAME)$|^客户(名称|编码|编号|代码)$";
  static readonly Regex ProductionId=new Regex(@"^\d{4}-C[A-Z0-9]+-(?:[A-Z0-9]+-)*\d+$");
  static SourceCell ProductionNumber(SourceSheet sheet,int header){
   var labels=sheet.Cells.Values.Where(c=>Regex.IsMatch(Head(c.Value),@"^(生产单号|生產單號|内部订单号|內部訂單號)$")).Where(c=>CellRow(c)<header);
   foreach(var label in labels.OrderByDescending(CellRow)){
    int row=CellRow(label),column=XlsxSource.Col(label.Address);
    var value=sheet.Cells.Values.Where(c=>!string.IsNullOrWhiteSpace(c.Value)&&CellRow(c)==row&&XlsxSource.Col(c.Address)>column)
     .OrderBy(c=>XlsxSource.Col(c.Address)).FirstOrDefault();
    if(value!=null&&ProductionId.IsMatch(Key(value.Value)))return value;
   }
   return null;
  }
  static string HeaderValue(SourceSheet s,int before,string pattern,int onlyRow=0){foreach(var c in s.Cells.Values){int row=CellRow(c);if(row>=before||(onlyRow>0&&row!=onlyRow)||!Regex.IsMatch(Head(c.Value),pattern,RegexOptions.IgnoreCase))continue;int col=XlsxSource.Col(c.Address);for(int cc=col+1;cc<=Math.Min(col+18,120);cc++){var next=s.Get(row,cc);if(next.Address==c.Address||next.Value.Trim()=="")continue;return next.Value.Trim();}}return "";}
  static string OrderKind(string orderType,string sheetName,string pi,string po){
   string type=Key(orderType);
   if(Regex.IsMatch(type,@"^(?:(?:正式|大货|大貨|量产|量產)(?:订单|訂單|单|單)?|(?:BULK|MASSPRODUCTION|PRODUCTION)(?:ORDER)?)$"))return "正式";
   const string sample=@"样[办板版品]|樣[辦板版品]|SAMPLE";
   if(Regex.IsMatch(type,sample))return "样办";
   string numbers=Key(pi)+"-"+Key(po);
   return Regex.IsMatch(numbers,@"(?:^|[-_/])YB(?=$|[-_/0-9])")||Regex.IsMatch(numbers+" "+Key(sheetName),sample)?"样办":"正式";
  }
  public static ParsedFile Parse(string file){return Parse(XlsxSource.ReadFile(file),Path.GetFileName(file));}
  public static ParsedFile Parse(byte[] bytes,string filename){
   var parsed=new ParsedFile{Bytes=bytes,Name=filename,Hash=Hash(bytes)};
   foreach(var sheet in XlsxSource.Read(bytes)){
    Dictionary<int,string> sourceHeaders=null,headers=null;int header=0;bool bilingual=false;
    int lastColumn=sheet.Cells.Keys.Select(XlsxSource.Col).DefaultIfEmpty(0).Max();
    var occupiedRows=sheet.Cells.Values.Where(c=>!string.IsNullOrWhiteSpace(c.Value)).ToLookup(CellRow);
    int[] anchorRows=sheet.Cells.Values.Where(c=>CustomerTemplateFields.BasicHeader(c.Value)=="DRAWING")
     .Select(c=>int.Parse(Regex.Match(c.Address,@"\d+$").Value)).Distinct().OrderBy(r=>r).ToArray();
    foreach(int candidate in anchorRows){
     var titles=HeaderTitles(sheet,candidate,lastColumn);
     var secondary=HeaderTitles(sheet,candidate+1,lastColumn);
     bool paired=BilingualHeader(sheet,candidate,titles,secondary);
     if(paired)foreach(var pair in secondary){
      string primary;
      if(!titles.TryGetValue(pair.Key,out primary)||(SourceFieldAudit.Meaning(primary)=="未映射（原值保留）"&&SourceFieldAudit.Meaning(pair.Value)!="未映射（原值保留）"))titles[pair.Key]=pair.Value;
     }
     var semantic=titles.ToDictionary(p=>p.Key,p=>CustomerTemplateFields.BasicHeader(p.Value));
     ReadSupplementalHeaders(sheet,candidate+(paired?2:1),titles,semantic,occupiedRows);
     if(!semantic.Values.Any(ColorHeader))continue;
     header=candidate;sourceHeaders=titles;headers=semantic;bilingual=paired;break;
    }
    if(headers==null){parsed.Skipped.Add(sheet.Name+(anchorRows.Length==0?"：未找到 Drawing No.（图纸号）表头，未读取为订单明细":"：缺少明确色号列"));continue;}
    var pColumns=CustomerTemplateFields.MapPFields(sourceHeaders);
    var salesColumns=headers.Where(p=>p.Value=="SALESPERSON").Select(p=>p.Key).ToList();int brCode=Find(headers,t=>t=="BRCODE");
    int drawing=Find(headers,t=>t.StartsWith("DRAWING")||t.Contains("图纸编号")),model=Find(headers,t=>t=="MODEL"||t.StartsWith("MODELCODE")||t.StartsWith("MODEL款号")||t=="款号"),color=Find(headers,ColorHeader),sku=Find(headers,t=>t=="SKU"),plating=Find(headers,t=>t.StartsWith("EXTRAPLATINGCOST")),moq=Find(headers,t=>t.StartsWith("PRICEFORNOTREACHMOQ")),qty=Find(headers,t=>t.StartsWith("ORDERQTY")||t=="TOTALORDERQTY"||t=="QUANTITY"||t=="数量"),sampleQty=Find(headers,t=>t.StartsWith("SAMPLEQTY")||t=="样办数量"),unit=Find(headers,t=>t=="UNIT"||t=="单位"),remark=Find(headers,t=>t.StartsWith("REMARK")||t=="备注"),total=Find(headers,t=>t=="ITEMNET"||t=="TOTAL");
    var priceColumns=headers.Where(p=>p.Value=="UNITPRICE"||p.Value=="FRAMEPRICE").Select(p=>p.Key).ToList();
    var totalPriceColumns=headers.Where(p=>p.Value=="TOTALUNITPRICE").Select(p=>p.Key).ToList();
    var componentColumns=priceColumns.Concat(headers.Where(p=>p.Value=="DEMOLENSPRICE"||p.Value=="SUNLENSPRICE").Select(p=>p.Key)).Concat(new[]{plating,moq}.Where(c=>c>0)).ToArray();
    int modelName=Find(headers,t=>t=="MODELNAME"||t=="型号名称"),size=Find(headers,t=>t=="SIZE"||t=="尺寸"),delivery=Find(headers,t=>t.StartsWith("REQUESTEDDELIVERY")||t=="要求交货日"),lot=Find(headers,t=>t.StartsWith("LOT#")||t=="批次号"),serial=Find(headers,t=>t.StartsWith("SERIALNUMBER")||t=="序列号标识"),barcode=Find(headers,t=>t.StartsWith("BARCODE")||t=="条码");
    int sampleOptical=Find(headers,t=>t.StartsWith("SALESSAMPLEOPTICALFRAMEQTY")||t=="销售样品光学框数量"),sampleSun=Find(headers,t=>t.StartsWith("SALESSAMPLESUNFRAMEQTY")||t=="销售样品太阳框数量"),massOptical=Find(headers,t=>t.StartsWith("MASSPRODUCTIONOPTICALFRAMEQTY")||t=="量产光学框数量"),massSun=Find(headers,t=>t.StartsWith("MASSPRODUCTIONSUNFRAMEQTY")||t=="量产太阳框数量");
    int lens=Find(headers,t=>t.StartsWith("LENS")||t=="镜片"||t=="镜片描述"||t=="镜片颜色");
    int category=Find(headers,t=>t=="TYPE"||t=="TYPE材质"||t=="镜架材质"||t=="成品类别"),board=Find(headers,t=>t.StartsWith("ACETATEFRONT/RIM")||t=="板料编码"),platingColor=Find(headers,t=>t.StartsWith("PLATINGCOLOUR")||t.StartsWith("PLATINGCOLOR")||t=="电镀色"),materialCode=Find(headers,t=>t=="物料编码"||t=="MATERIALCODE");
    int baseMaterialColumn=Find(headers,t=>t=="BASEMATERIAL"||t=="基础材质");if(category==0)category=baseMaterialColumn;
    int itemColumn=Find(headers,t=>t=="ITEM"||t=="ITEM#"||t=="NO"||t=="序号");
    if(color==0){parsed.Skipped.Add(sheet.Name+"：缺少明确色号列");continue;}
    var production=ProductionNumber(sheet,header);
    string pi,po,explicitCustomer;
    if(production!=null){
     pi=po=production.Value.Trim();
     explicitCustomer=HeaderValue(sheet,header,CustomerLabel,CellRow(production));
    }else{
     pi=HeaderValue(sheet,header,@"^PI/ORDERCONFIRMATIONNO\.?$|^PI(NO|NUMBER)\.?$|^INVOICENO\.?$|^单据编号$|^生产单号$|^内部订单号$");
     if(pi=="")pi=sheet.Cells.Values.Where(c=>ProductionId.IsMatch(Key(c.Value))&&CellRow(c)<header).Select(c=>c.Value.Trim()).FirstOrDefault()??"";
     po=HeaderValue(sheet,header,@"^CUSTOMERPONO\.?$|^客户订单号$");
     if(po=="")po=pi;
     explicitCustomer=HeaderValue(sheet,header,CustomerLabel);
    }
    var customers=new HashSet<string>();
    foreach(string text in new[]{pi,po})foreach(Match m in Regex.Matches(Key(text),@"(?<![A-Z0-9])\d{4}-(C[A-Z0-9]+)(?=-)"))customers.Add(m.Groups[1].Value);
    string customerFromHeader=Key(explicitCustomer);
    if(Regex.IsMatch(customerFromHeader,@"^C[A-Z0-9]+$")){
     // A production number can add one letter to the customer code written in its header.
     if(production!=null&&Regex.IsMatch(customerFromHeader,@"^C[0-9]+$"))
      customers.RemoveWhere(code=>code.Length==customerFromHeader.Length+1&&code.StartsWith(customerFromHeader,StringComparison.Ordinal)&&code[code.Length-1]>='A'&&code[code.Length-1]<='Z');
     customers.Add(customerFromHeader);
    }
    string customer=customers.Count==1?customers.First():"";
    string orderType=HeaderValue(sheet,header,@"^订[单單](类别|類別|类型|類型)$|^訂[单單](类别|類別|类型|類型)$|^ORDERTYPE$");
    string kind=OrderKind(orderType,sheet.Name,pi,po);
    var detailColumns=new[]{sampleOptical,sampleSun,massOptical,massSun};
    for(int r=header+1;r<=sheet.LastRow;r++){
     string first=Key(sheet.Get(r,itemColumn>0?itemColumn:drawing).Value);if(Regex.IsMatch(first,@"^(TOTALQUANTITY|TOTALAMOUNT|TOTAL:|合计|总计|DEPOSIT|BALANCE|REMARKS:?)"))break;
     var dc=sheet.Get(r,drawing);var mc=sheet.Get(r,model);var cc=sheet.Get(r,color);
     if(cc.Value.Trim()==""||Regex.IsMatch(Head(cc.Value),@"^(COLOURWAY|COLORWAY|COLOURNAME|色号)$"))continue;
     if(dc.Value.Trim()==""&&mc.Value.Trim()=="")continue;
     var basePriceCell=SelectPrice(sheet,r,priceColumns);
     var totalPriceCell=SelectPrice(sheet,r,totalPriceColumns);
     bool hasTotalPrice=!string.IsNullOrWhiteSpace(totalPriceCell.Value)||totalPriceCell.Formula!="";
     var pc=hasTotalPrice?totalPriceCell:basePriceCell;
     var qc=kind=="样办"&&sampleQty>0?sheet.Get(r,sampleQty):new SourceCell();
     if(string.IsNullOrWhiteSpace(qc.Value)&&string.IsNullOrEmpty(qc.Formula))qc=SelectQuantity(sheet,r,qty,detailColumns);
     var ec=plating>0?sheet.Get(r,plating):new SourceCell();var ac=moq>0?sheet.Get(r,moq):new SourceCell();var tc=total>0?sheet.Get(r,total):new SourceCell();
     var issues=new List<string>();if(sheet.Cells.Values.Any(c=>c.Formula!=""&&int.Parse(Regex.Match(c.Address,@"\d+$").Value)<header))issues.Add("识别字段含公式待核对");if(customer=="")issues.Add(customers.Count>1?"客户编号冲突":"缺客户编号依据");if(sheet.Hidden)issues.Add("隐藏工作表");
     decimal? bp=pc.Type=="e"||pc.Type=="b"?null:Number(pc.Value),ex=Number(ec.Value),mq=Number(ac.Value);
     string currency=PriceCurrency(pc.Format);
     bool validPriceFormula=pc.Formula==""||VerifiedLiteralPrice(pc);
     decimal verifiedPrice;
     if(!validPriceFormula&&hasTotalPrice&&bp.HasValue&&VerifiedRowPrice(sheet,pc,componentColumns.Select(c=>sheet.Get(r,c)),ref currency,out verifiedPrice)){
      validPriceFormula=true;bp=verifiedPrice;
     }
     if(!bp.HasValue)issues.Add("缺有效单价");if(bp<0)issues.Add("负单价");if(bp==0)issues.Add("零价需确认");
     if(!validPriceFormula||ec.Formula!=""||ac.Formula!="")issues.Add("单价含公式，仅保留缓存待核对");
     if(ec.Value!=""&&!ex.HasValue)issues.Add("电镀加价非数值");if(ac.Value!=""&&!mq.HasValue)issues.Add("起订量加价非数值");if(ex<0||mq<0)issues.Add("负附加费");
     if(currency=="")issues.Add("币种待核对");
     bool nonTextModel=SourceFieldAudit.NonTextModel(mc);
     string d=DrawingKey(dc.Value),mkey=nonTextModel?"":Key(mc.Value),ckey=Key(cc.Value);
     if(d=="")issues.Add("缺图纸号");
     if(mkey==""&&!nonTextModel&&baseMaterialColumn==0&&pColumns.Count==0)issues.Add("缺客款号");
     if(dc.Formula!=""||(!nonTextModel&&mc.Formula!="")||cc.Formula!=""||qc.Formula!=""||(unit>0&&sheet.Get(r,unit).Formula!="")||(sku>0&&sheet.Get(r,sku).Formula!="")||(lens>0&&sheet.Get(r,lens).Formula!=""))issues.Add("识别字段含公式待核对");
     if(new[]{category,board,platingColor,materialCode}.Any(c=>c>0&&sheet.Get(r,c).Formula!="")||(platingColor==0&&pColumns.Any(p=>p.Value=="P1"&&sheet.Get(r,p.Key).Formula!="")))issues.Add("识别字段含公式待核对");
     decimal? effective=hasTotalPrice||!bp.HasValue?bp:bp+(ex??0)+(mq??0);
     decimal? framePrice=hasTotalPrice?Number(basePriceCell.Value)??bp:bp;
     string u=unit>0?Key(sheet.Get(r,unit).Value):"";if(u=="")issues.Add("缺单位");
     if(mq>0)issues.Add("含起订量附加费，按单核对");
     if(ex>0||mq>0){string form=Key(tc.Formula).Replace("$","");var referenced=Regex.Matches(form,@"[A-Z]+[1-9][0-9]*").Cast<Match>().Select(x=>x.Value).ToList();if((ex>0&&!referenced.Contains(ec.Address))||(mq>0&&!referenced.Contains(ac.Address)))issues.Add("附加费与原金额公式不一致");}
     string notes=remark>0?sheet.Get(r,remark).Value:"";
     if(headers.Keys.All(c=>CustomerTemplateFields.BasicHeader(sheet.Get(r,c).Value)==headers[c]||sheet.Get(r,c).Value.Trim()==""))continue;
     if(pColumns.Count>0&&pColumns.Keys.Any(c=>Regex.IsMatch(Key(sheet.Get(r,c).Value),@"^P(?:[1-9]|[1-4][0-9]|5[0-5])$"))&&pColumns.All(p=>sheet.Get(r,p.Key).Value.Trim()==""||Regex.IsMatch(Key(sheet.Get(r,p.Key).Value),@"^P(?:[1-9]|[1-4][0-9]|5[0-5])$")))continue;
     var customerFields=pColumns.ToDictionary(p=>p.Value,p=>sheet.Get(r,p.Key).Value);
     var sourceFields=sourceHeaders.ToDictionary(p=>XlsxSource.Address(r,p.Key),p=>p.Value+"："+sheet.Get(r,p.Key).Value);
     var fieldSources=pColumns.ToDictionary(p=>p.Value,p=>sourceHeaders[p.Key]+" / "+sheet.Get(r,p.Key).Address);
     var fields=sourceHeaders.ToDictionary(p=>XlsxSource.Address(1,p.Key).TrimEnd('1'),p=>{
      string english=sheet.Get(header,p.Key).Value,chinese=bilingual?sheet.Get(header+1,p.Key).Value:"";
      if(english==""&&chinese=="")chinese=p.Value;
      return new OrderSourceField{Column=XlsxSource.Address(1,p.Key).TrimEnd('1'),EnglishHeader=english,ChineseHeader=chinese,Guide=sheet.Get(header+3,p.Key).Value,Meaning=SourceFieldAudit.Meaning(p.Value),NumberFormatId=sheet.NumberFormat(r,p.Key),Cell=sheet.Get(r,p.Key)};
     });
     string sampleOpticalValue=sampleOptical>0?sheet.Get(r,sampleOptical).Value:"",sampleSunValue=sampleSun>0?sheet.Get(r,sampleSun).Value:"",massOpticalValue=massOptical>0?sheet.Get(r,massOptical).Value:"",massSunValue=massSun>0?sheet.Get(r,massSun).Value:"";
     string baseMaterial=baseMaterialColumn>0?sheet.Get(r,baseMaterialColumn).Value:category>0?sheet.Get(r,category).Value:"";
     string salesIssue;string salesperson=OrderSalesperson.Read(sheet,r,salesColumns,out salesIssue);
     parsed.Rows.Add(new PriceRow{Salesperson=salesperson,SalespersonIssue=salesIssue,BrCode=brCode>0?sheet.Get(r,brCode).Value:"",Category=category>0?sheet.Get(r,category).Value:"",BaseMaterial=baseMaterial,Board=customerFields.ContainsKey("P10")?customerFields["P10"]:board>0?sheet.Get(r,board).Value:"",BoardIsCode=!customerFields.ContainsKey("P10")&&board>0&&headers[board]=="板料编码",PlatingColor=platingColor>0?sheet.Get(r,platingColor).Value:customerFields.ContainsKey("P1")?customerFields["P1"]:"",MaterialCode=materialCode>0?sheet.Get(r,materialCode).Value:"",Lens=lens>0?sheet.Get(r,lens).Value:SourceFieldAudit.Lens(customerFields),RawPrice=pc.Value,Id=Hash(Encoding.UTF8.GetBytes(parsed.Hash+"\n"+sheet.Name+"\n"+r)),Customer=customer,Drawing=d,Model=mkey,Sku=sku>0?Key(sheet.Get(r,sku).Value):"",Color=ckey,Kind=kind,Unit=u,Currency=currency,BasePrice=Num(framePrice),Plating=Num(ex),Moq=Num(mq),UnitPrice=Num(effective),Quantity=qc.Value,Pi=pi,Po=po,Sheet=sheet.Name,Row=r,File=filename,Hash=parsed.Hash,Status=issues.Count==0?"可匹配":string.Join("；",issues.Distinct()),Notes=notes,Evidence="图纸 "+dc.Address+"；款号 "+mc.Address+(nonTextModel?"（非文本，编码省略）":"")+"；色号 "+cc.Address+"；数量 "+qc.Address+(hasTotalPrice?"；总单价 ":"；单价 ")+pc.Address+"；加价 "+ec.Address+"；MOQ "+ac.Address,PriceCell=pc.Address,RawDrawing=dc.Value,RawModel=mc.Value,Formula=pc.Formula!=""?pc.Formula:tc.Formula,HeaderRow=header,Fields=fields,CustomerFields=customerFields,SourceFields=sourceFields,FieldSources=fieldSources,ModelName=modelName>0?sheet.Get(r,modelName).Value:"",Size=size>0?sheet.Get(r,size).Value:"",RequestedDelivery=delivery>0?SourceFieldAudit.DateText(sheet.Get(r,delivery).Value,sheet.Date1904):"",LotNo=lot>0?sheet.Get(r,lot).Value:"",SerialNumber=serial>0?sheet.Get(r,serial).Value:"",Barcode=barcode>0?sheet.Get(r,barcode).Value:"",SalesSampleOpticalQty=sampleOpticalValue,SalesSampleSunQty=sampleSunValue,MassOpticalQty=massOpticalValue,MassSunQty=massSunValue});
    }
    var sheetRows=parsed.Rows.Where(p=>p.Sheet==sheet.Name).ToList();if(sheetRows.Count>0){int lastDetail=sheetRows.Max(p=>p.Row);foreach(var row in sheetRows){row.DocumentCells=sheet.Cells.Where(c=>int.Parse(Regex.Match(c.Key,@"\d+$").Value)<header&&c.Value.Value!="").ToDictionary(c=>c.Key,c=>c.Value);row.FooterCells=sheet.Cells.Where(c=>int.Parse(Regex.Match(c.Key,@"\d+$").Value)>lastDetail&&c.Value.Value!="").ToDictionary(c=>c.Key,c=>c.Value);}}
   }return parsed;
  }
 }
 public sealed class MatchResult {public string Status="",Price="",Amount="",Currency="",Reason="";public List<PriceRow> Candidates=new List<PriceRow>();}
 public static class PriceMatcher {
  public static MatchResult Match(PriceRow order,IEnumerable<PriceRow> prices){
   if((order.Status??"").Contains("识别字段含公式")||(order.Status??"").Contains("单价含公式")||(order.Status??"").Contains("隐藏工作表"))return new MatchResult{Status="待确认",Reason="订单含公式识别字段或隐藏来源，不能使用缓存自动定价"};
   var result=new MatchResult();if(!string.IsNullOrEmpty(order.RawPrice)&&!PriceParser.Number(order.RawPrice).HasValue){result.Status="待确认";result.Reason="原单单价不是有效数字，保留原值核对";return result;}if(order.Customer==""){result.Status="待确认";result.Reason="订单客户编号缺失或冲突";return result;}
   if(order.Drawing==""||order.Color==""||order.Unit==""){result.Status="待确认";result.Reason="缺图纸、色号或单位，不能仅按客户匹配";return result;}
   var pool=prices.Where(p=>p.Customer==order.Customer&&p.Drawing==order.Drawing&&p.Color==order.Color&&p.Kind==order.Kind&&p.Unit==order.Unit).ToList();
   if(order.Model!=""){var compatible=pool.Where(p=>p.Model==order.Model).ToList();if(pool.Count>0&&compatible.Count==0){result.Status="待确认";result.Reason="图纸色号命中，但客款号不一致";result.Candidates=pool;return result;}pool=compatible;}
   if(order.Sku!="")pool=pool.Where(p=>p.Sku==""||p.Sku==order.Sku).ToList();
   var exact=pool.Where(p=>(order.Pi!=""&&PriceParser.Key(p.Pi)==PriceParser.Key(order.Pi))||(order.Po!=""&&PriceParser.Key(p.Po)==PriceParser.Key(order.Po))).ToList();if(exact.Count>0)pool=exact;
   result.Candidates=pool;if(pool.Count==0){result.Status="未匹配";result.Reason="无同客户、图纸、色号、单位和订单类型的价格";return result;}
   if(pool.Any(p=>p.Status!="可匹配")){result.Status="待确认";result.Reason="候选含零价、公式缓存、附加费或缺项";return result;}
   var distinct=pool.Select(p=>p.Currency+"|"+p.UnitPrice).Distinct().ToList();if(distinct.Count!=1){result.Status="价格冲突";result.Reason="同一条件有不同单价或币种，不自动选择";return result;}
   var chosen=pool[0];if(order.Currency!=""&&order.Currency!=chosen.Currency){result.Status="待确认";result.Reason="订单与报价币种不同，须明确换算规则";return result;}
   decimal? qty=PriceParser.Number(order.Quantity),pvalue=PriceParser.Number(chosen.UnitPrice);if(!qty.HasValue||qty<=0||!pvalue.HasValue){result.Status="待确认";result.Reason="订单数量无效或单价缺失";return result;}
   if(order.BasePrice!=""&&PriceParser.Number(order.UnitPrice)!=pvalue){result.Status="原单价格不同";result.Reason="保留原单价格，不覆盖为历史报价";return result;}
   result.Status=order.BasePrice!=""?"原价一致":"已匹配";result.Price=chosen.UnitPrice;result.Currency=chosen.Currency;
   try{result.Amount=PriceParser.Num(checked(qty.Value*pvalue.Value));}catch(OverflowException){result.Status="待确认";result.Price="";result.Reason="金额超出支持范围";return result;}
   result.Reason=exact.Count>0?"同单精确匹配；金额为原币种数量×单价，未作度昂折算":"历史候选价格一致；金额为原币种数量×单价，未作度昂折算";return result;
  }
 }
}
