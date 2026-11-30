using System;using System.IO;using System.IO.Compression;using System.Linq;using System.Text;using System.Xml.Linq;using System.Collections.Generic;
namespace DoonPanelPreview {
 public static class FrontAcetateTests {
  static int count;static readonly XNamespace N=KingdeeTemplate.N;
  static void Check(bool ok,string name){count++;if(!ok)throw new Exception("P10 test failed: "+name);}
  static XElement Cell(int row,int col,string text,bool price=false){return new XElement(N+"c",new XAttribute("r",XlsxSource.Address(row,col)),new XAttribute("t","inlineStr"),new XAttribute("s",price?1:0),new XElement(N+"is",new XElement(N+"t",text)));}
  static byte[] Fixture(string front,bool include=true,bool reverse=false,int header=8,bool formula=false,bool allP=false,bool legacyHeader=false){var headers=new List<string>{"Drawing No.","Model Code","Colour Code","Base Material","Quantity","Unit","Unit Price","Front Acetate Color","Temple(tips) Acetate Color","Front Plating Color","Lens","Size"};if(legacyHeader)headers[0]="Drawing";var values=new List<string>{"DN9001","TEST001","C01","X","46","PCS","12.5",front,"TIP0099 黄玳瑁","18K金","测试片","53-16-146"};var indices=Enumerable.Range(0,headers.Count).Where(i=>include||i!=7).Where(i=>!allP||(i!=7&&i!=8&&i!=9)).ToList();if(reverse)indices.Reverse();var data=new XElement(N+"sheetData",new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"PI No."),Cell(1,2,"2026-C999-001")),new XElement(N+"row",new XAttribute("r",header),indices.Select((i,c)=>Cell(header,c+1,headers[i]))));var row=new XElement(N+"row",new XAttribute("r",header+4));for(int c=0;c<indices.Count;c++){int i=indices[c];var cell=Cell(header+4,c+1,values[i],i==6);if(i==7&&formula){cell.SetAttributeValue("t","str");cell.Elements().Remove();cell.Add(new XElement(N+"f","\"SYN001\""),new XElement(N+"v","SYN001"));}row.Add(cell);}data.Add(row);
   using(var input=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(input,ZipArchiveMode.Read))using(var output=new MemoryStream()){using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(N+"worksheet",data));else using(var original=entry.Open())original.CopyTo(stream);}return output.ToArray();}
  }
  static OrderDraft Draft(ParsedFile source,OrderContext ctx){var d=OrderFlow.Create(source,new[]{"PI"},ctx.Rules);d.Settings.Salesperson="合成业务员";d.Settings.Warehouse="合成仓";return d;}
  static MaterialRow Material(string code){return new MaterialRow{Code=code,File="synthetic.xlsx",Sheet="material",Row=1,Values=new Dictionary<string,string>{{"物料名称","合成已有物料"},{"基本单位","副"},{"物料分类","X"}}};}
  public static int Run(){count=0;var ctx=ExportTests.Context();string basic="X-C999-DN9001-TEST001-18K金-C01";var empty=PriceParser.Parse(Fixture(""),"synthetic.xlsx");var d=Draft(empty,ctx);var p=OrderFlow.Preview(d,ctx);Check(p.Ready&&p.Lines[0].Code==basic,"blank P10 omitted even with plating and a P15 identifier");Check(d.Lines[0].Board==""&&d.Lines[0].CustomerFields["P15"].Contains("TIP0099"),"P15 preserved without entering P10 code");
   var source=PriceParser.Parse(Fixture("001ABC\n透明灰色"),"synthetic.xlsx");d=Draft(source,ctx);p=OrderFlow.Preview(d,ctx);Check(p.Ready&&p.Lines[0].Code=="X-C999-DN9001-TEST001-18K金-001ABC-C01","P10 ID appended before colour with leading zeros");Check(source.Rows[0].Board=="001ABC\n透明灰色"&&d.Lines[0].Board=="001ABC","retain full source but use only board identifier");Check(OrderExporter.SalesRows(d,p.Lines)[0][7].ToString()==p.Lines[0].Code&&ProductFlow.Preview(d,ctx).Rows[0].Input.Code==p.Lines[0].Code,"sales and product exports use same P10 code");
   var moved=Draft(PriceParser.Parse(Fixture("001ABC\n透明灰色",true,true,23),"moved.xlsx"),ctx);Check(OrderFlow.Preview(moved,ctx).Lines[0].Code==p.Lines[0].Code,"header and P10 column relocation do not change code");Check(CustomerTemplateFields.PField("板料色-前圈")=="P10"&&CustomerTemplateFields.PField("Front Acetate Colour")=="P10","both Chinese and English P10 headers identify same field");
   d=Draft(PriceParser.Parse(Fixture("灰色"),"description.xlsx"),ctx);Check(OrderFlow.Preview(d,ctx).Lines[0].Code==basic,"unmatched colour description adds no empty or fabricated segment");d=Draft(PriceParser.Parse(Fixture("",false),"missing.xlsx"),ctx);Check(OrderFlow.Preview(d,ctx).Lines[0].Code==basic,"missing P10 column is optional");d=Draft(PriceParser.Parse(Fixture("",false,false,8,false,true),"no-P.xlsx"),ctx);Check(OrderFlow.Preview(d,ctx).Lines[0].Code=="X-C999-DN9001-TEST001-C01","customer template with all P fields removed stays optional");
   var alias=PriceParser.Parse(Fixture("透明灰SYN001=淺Sy色n002"),"alias.xlsx");
   d=Draft(alias,ctx);p=OrderFlow.Preview(d,ctx);
   Check(p.Ready&&d.Lines[0].Board=="Syn002"&&p.Lines[0].Code=="X-C999-DN9001-TEST001-18K金-Syn002-C01","P10 keeps the right side, removes Chinese throughout and preserves case");
   Check(d.Lines[0].Source.Board=="透明灰SYN001=淺Sy色n002"&&OrderExporter.SalesRows(d,p.Lines)[0][7].ToString()==p.Lines[0].Code&&ProductFlow.Preview(d,ctx).Rows[0].Input.Code==p.Lines[0].Code,"original P10 and both export codes agree with their respective sources");
   d.Lines[0].Board="";
   Check(OrderFlow.Preview(d,ctx).Lines[0].Code==p.Lines[0].Code,"saved draft with previously omitted alias uses the right side on reopening");
   var mixedCase=PriceParser.Parse(Fixture("黑色SyN003b"),"mixed-case.xlsx");
   d=Draft(mixedCase,ctx);p=OrderFlow.Preview(d,ctx);
   Check(p.Lines[0].Code=="X-C999-DN9001-TEST001-18K金-SyN003b-C01","P10 with no equals sign preserves its original case");
   d.Lines[0].Board="SYN003B";
   Check(OrderFlow.Preview(d,ctx).Lines[0].Code==p.Lines[0].Code,"old automatically uppercased draft uses source capitalization");
   d.Lines[0].Board="Checked004b";
   Check(OrderFlow.Preview(d,ctx).Lines[0].Code=="X-C999-DN9001-TEST001-18K金-Checked004b-C01","manual P10 selection takes precedence");
   Check(OrderItemCode.FrontBoardCandidates("SYN001＝").Length==0&&OrderItemCode.FrontBoardCandidates("SYN001＝Syn002").Single()=="Syn002","full-width equals sign uses only the right side even when empty");
   var ambiguous=PriceParser.Parse(Fixture("SYN001=SYN002 SYN003"),"ambiguous.xlsx");
   d=Draft(ambiguous,ctx);p=OrderFlow.Preview(d,ctx);var products=ProductFlow.Preview(d,ctx);
   Check(p.SalesReady&&p.Lines[0].Code==basic&&products.Ready&&products.Rows[0].Input.Code==basic,"ambiguous P10 omitted in both exports");
   Check(d.Lines[0].Source.Board=="SYN001=SYN002 SYN003","ambiguous original P10 is preserved");
   var formula=PriceParser.Parse(Fixture("SYN001",true,false,8,true),"formula.xlsx");
   d=Draft(formula,ctx);d.Lines[0].Note="其他字段核对";
   p=OrderFlow.Preview(d,ctx);
   Check(d.Lines[0].Board==""&&p.SalesReady&&p.Lines[0].Code==basic,"unverified formula cache omitted without blocking the order");
   d=Draft(formula,ctx);
   d.Lines[0].Source=PriceParser.Json.Deserialize<PriceRow>(PriceParser.Json.Serialize(formula.Rows[0]));
   d.Lines[0].Source.Status="识别字段含公式待核对";
   d.Lines[0].Board="SYN001";
   Check(OrderFlow.FillMissingSourceFields(d,formula,ctx.Rules)>0&&OrderFlow.Preview(d,ctx).Lines[0].Code==basic&&OrderFlow.Preview(d,ctx).SalesReady,"legacy draft can refresh P10-only formula status and omit old cached ID");
   d.Lines[0].Board="CHECKED002";Check(OrderFlow.Preview(d,ctx).Lines[0].Code=="X-C999-DN9001-TEST001-18K金-CHECKED002-C01","explicit board override still applies");
   d=Draft(ambiguous,ctx);ctx.Materials.Add(Material(basic));ctx.Materials.Add(Material("X-C999-DN9001-TEST001-18K金-SYN001-C01"));ctx.Materials.Add(Material("X-C999-DN9001-TEST001-旧镀色-C01"));p=OrderFlow.Preview(d,ctx);Check(p.Ready&&!p.Lines[0].IsNew&&p.Lines[0].Candidates.Count==1&&p.Lines[0].Code==basic,"ambiguous P10 matches only existing code without the P10 segment");d=Draft(source,ctx);ctx.Materials.Add(Material("X-C999-DN9001-TEST001-18K金-001ABC-C01"));p=OrderFlow.Preview(d,ctx);Check(p.Ready&&!p.Lines[0].IsNew&&p.Lines[0].Code=="X-C999-DN9001-TEST001-18K金-001ABC-C01","existing P10 item matches exact full identifier");
   var legacyFrame=Draft(PriceParser.Parse(Fixture("",false,false,8,false,true,true),"legacy-frame.xlsx"),ExportTests.Context());Check(!OrderItemCode.CustomerTemplate(legacyFrame.Lines[0].Source)&&!OrderFlow.Preview(legacyFrame,ExportTests.Context()).SalesReady,"a legacy Drawing header with base material does not enable the new customer profile");var legacy=ExportTests.Draft(ExportTests.Context());legacy.Lines[0].Board="";Check(!OrderFlow.Preview(legacy,ExportTests.Context()).SalesReady,"old non-customer layouts retain required middle-segment rule");
   var current=Draft(empty,ExportTests.Context());var cp=OrderFlow.Preview(current,ExportTests.Context());current.ReviewHash=cp.Fingerprint;current.ReviewedBy="synthetic";current.ReviewedAt=DateTime.UtcNow.ToString("o");current.Lines[0].Board="001ABC";bool rejected=false;try{OrderExporter.BuildSales(current,ExportTests.Context(),ExportTests.Template("sales"));}catch(InvalidOperationException){rejected=true;}Check(rejected,"changing P10 invalidates earlier review");return count;
  }
 }
}
