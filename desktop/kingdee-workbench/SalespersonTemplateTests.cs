using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Xml.Linq;
namespace DoonPanelPreview {
 public static class SalespersonTemplateTests {
  static int count;static void Check(bool ok,string message){count++;if(!ok)throw new Exception("Salesperson template test failed: "+message);}
  static readonly XNamespace N="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  static XElement Cell(int row,int col,string value){return new XElement(N+"c",new XAttribute("r",XlsxSource.Address(row,col)),new XAttribute("t","inlineStr"),new XElement(N+"is",new XElement(N+"t",value)));}
  static byte[] Fixture(bool reverse=false,int header=8,string second="",bool formula=false,bool chinese=false){
   var names=new[]{"Drawing No.","Model Code","Colour Code","Base Material","Quantity","Unit","Frame price",chinese?"业务员":"Sales","BR CODE","Remark","Sales Sample Optical Frame Qty","Barcode/lot"};
   var values=new[]{"DN9001","TEST001","C01","X","10","PCS","12.5","合成业务员","QR-001","原备注","2","LOT-001"};var order=Enumerable.Range(0,names.Length);if(reverse)order=order.Reverse();var columns=order.ToList();
   var data=new XElement(N+"sheetData",new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"PI No."),Cell(1,2,"2026-C999-001")),new XElement(N+"row",new XAttribute("r",header),columns.Select((i,c)=>Cell(header,c+1,names[i]))));
   foreach(int r in new[]{header+1,header+2}){var row=new XElement(N+"row",new XAttribute("r",r));for(int c=0;c<columns.Count;c++){int i=columns[c];string value=i==2&&r==header+2?"C02":i==7&&r==header+2&&second!=""?second:values[i];var cell=Cell(r,c+1,value);if(i==6)cell=new XElement(N+"c",new XAttribute("r",XlsxSource.Address(r,c+1)),new XAttribute("s",1),new XElement(N+"v",value));if(i==7&&formula)cell=new XElement(N+"c",new XAttribute("r",XlsxSource.Address(r,c+1)),new XAttribute("t","str"),new XElement(N+"f","\"合成业务员\""),new XElement(N+"v",value));row.Add(cell);}data.Add(row);}
   using(var source=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(source,ZipArchiveMode.Read))using(var output=new MemoryStream()){using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(N+"worksheet",data));else using(var input=entry.Open())input.CopyTo(stream);}return output.ToArray();}
  }
  public static int Run(){count=0;var ctx=ExportTests.Context();var file=PriceParser.Parse(Fixture(),"synthetic.xlsx");var p=file.Rows.First();var draft=OrderFlow.Create(file,new[]{"PI"},ctx.Rules);
   Check(p.Salesperson=="合成业务员"&&draft.Settings.Salesperson==p.Salesperson,"source employee populates export settings");
   Check(p.BrCode=="QR-001"&&p.Barcode=="LOT-001"&&p.Notes=="原备注","QR and old barcode remain separate and shifted remarks retained");
   Check(p.Fields.Values.Any(f=>f.Meaning=="Salesperson")&&p.Fields.Values.Any(f=>f.Meaning=="BrCode"),"new fields have explicit meanings");
   Check(p.SalesSampleOpticalQty=="2","Sales Sample is not the Sales employee field");
   var moved=PriceParser.Parse(Fixture(true,75),"moved.xlsx");Check(moved.Rows[0].Salesperson==p.Salesperson&&moved.Rows[0].BrCode==p.BrCode&&moved.Rows[0].Notes==p.Notes,"columns and Drawing header can move");
   Check(PriceParser.Parse(Fixture(false,8,"",false,true),"chinese.xlsx").Rows[0].Salesperson==p.Salesperson,"Chinese employee header");
   var rows=OrderExporter.SalesRows(draft,OrderFlow.Preview(draft,ctx).Lines);Check(rows.All(r=>r.Length==15&&r[3].ToString()=="合成业务员"&&!r.Any(v=>v!=null&&v.ToString()=="QR-001")),"employee uses existing Kingdee field and QR is excluded");
   var moni=AccountFlow.For(draft,"moni");Check(moni.Settings.Salesperson==draft.Settings.Salesperson,"employee shared across accounts");
   var conflict=OrderFlow.Create(PriceParser.Parse(Fixture(false,8,"其他业务员"),"conflict.xlsx"),new[]{"PI"},ctx.Rules);Check(conflict.Settings.Salesperson==""&&OrderFlow.Preview(conflict,ctx).Errors.Any(v=>v.Contains("多个业务员")),"conflicting employees cannot pick first");
   var cached=OrderFlow.Create(PriceParser.Parse(Fixture(false,8,"",true),"formula.xlsx"),new[]{"PI"},ctx.Rules);Check(cached.Settings.Salesperson==""&&OrderFlow.Preview(cached,ctx).Errors.Any(v=>v.Contains("业务员含公式")),"formula cache cannot choose employee");
   draft.Settings.Salesperson="人工业务员";Check(!OrderSalesperson.Fill(draft)&&draft.Settings.Salesperson=="人工业务员","manual selection is preserved");
   draft.Settings.Salesperson="";foreach(var line in draft.Lines){line.Source.Salesperson=null;line.Source.BrCode=null;foreach(var field in line.Source.Fields.Values.Where(f=>f.Meaning=="Salesperson"||f.Meaning=="BrCode"))field.Meaning="未映射（原值保留）";}Check(OrderFlow.FillMissingSourceFields(draft,PriceParser.Parse(Fixture(),"synthetic.xlsx"),ctx.Rules)>0&&draft.Settings.Salesperson=="合成业务员"&&draft.Lines[0].Source.BrCode=="QR-001","explicit source refill upgrades missing draft fields");
   Check(draft.Lines[0].Source.Fields.Values.Count(f=>f.Meaning=="Salesperson"||f.Meaning=="BrCode")==2,"explicit refill updates old unknown meanings without changing original cells");
   var unknown=OrderFlow.Create(PriceParser.Parse(Fixture(false,8,"无字典业务员"),"unknown.xlsx"),new[]{"PI"},ctx.Rules);unknown.Settings.Salesperson="无字典业务员";Check(!OrderFlow.Preview(unknown,ctx).SalesReady,"template employee dictionary validation retained");
   var sheet=new SourceSheet();sheet.Cells["A1"]=new SourceCell{Address="A1",Value="甲"};sheet.Cells["B1"]=new SourceCell{Address="B1",Value="乙"};string issue;Check(OrderSalesperson.Read(sheet,1,new[]{1,2},out issue)==""&&issue.Contains("同一行"),"duplicate employee columns cannot silently overwrite");
   return count;
  }
 }
}
