using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Xml.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public static class CustomerTemplateTests {
  static int count;
  static void Check(bool ok,string name){count++;if(!ok)throw new Exception("Customer template test failed: "+name);}
  static readonly XNamespace N="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  static XElement Cell(int row,int col,string text){return new XElement(N+"c",new XAttribute("r",XlsxSource.Address(row,col)),new XAttribute("t","inlineStr"),new XElement(N+"is",new XElement(N+"t",text)));}
  static byte[] Fixture(int[] order,int header,bool guide){
   var names=new[]{"Drawing No.","Model Code","Colour Code","Base Material","Total Order Qty","Unit","Front Plating Color","Pendant Jewellery","Demo Lenses Color","Customer extra note","Size"};
   var values=new[]{"DN9001\n53-16-146","TEST001","C01","TI","46","PCS","18K gold","gemstone","clear","keep original","53-16-146"};
   var data=new XElement(N+"sheetData",new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"PI No."),Cell(1,2,"2026-C999-001")),new XElement(N+"row",new XAttribute("r",header),order.Select((index,c)=>Cell(header,c+1,names[index]))));
   if(guide)data.Add(new XElement(N+"row",new XAttribute("r",header+2),order.Select((index,c)=>Cell(header+2,c+1,index==6||index==7?"P55":""))));
   data.Add(new XElement(N+"row",new XAttribute("r",header+4),order.Select((index,c)=>Cell(header+4,c+1,values[index]))));
   using(var input=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(input,ZipArchiveMode.Read))using(var output=new MemoryStream()){
    using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){
     if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(N+"worksheet",data));else using(var original=entry.Open())original.CopyTo(stream);
    }return output.ToArray();
   }
  }
  static string Business(PriceRow p){return PriceParser.Json.Serialize(new{p.Drawing,p.Model,p.Color,p.Category,p.BaseMaterial,p.Quantity,p.Unit,p.Size,P=p.CustomerFields.OrderBy(v=>v.Key).ToArray()});}
  static byte[] PriceFixture(bool conflict,bool corrupt,bool unsupported){
   var data=new XElement(N+"sheetData",new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"PI No."),Cell(1,2,"2026-C999-001")),new XElement(N+"row",new XAttribute("r",8),new[]{"Drawing No.","Model Code","Colour Code","Quantity","Unit","Unit Price"}.Select((s,i)=>Cell(8,i+1,s))),new XElement(N+"row",new XAttribute("r",9),Cell(9,1,"图纸号"),Cell(9,2,"款号"),Cell(9,8,"单价")));
   for(int r=12;r<=13;r++){var price=new XElement(N+"c",new XAttribute("r","H"+r),new XAttribute("s",1),new XElement(N+"v",r==12?"72.96":corrupt?"75":"74.49"));if(r==13)price.AddFirst(new XElement(N+"f",unsupported?"SUM(H12,1.53)":"72.96+1.53"));var row=new XElement(N+"row",new XAttribute("r",r),Cell(r,1,"DN9001"),Cell(r,2,"TEST001"),Cell(r,3,"C"+r),Cell(r,4,"10"),Cell(r,5,"PCS"),price);if(conflict)row.Add(new XElement(N+"c",new XAttribute("r","F"+r),new XAttribute("s",1),new XElement(N+"v","99")));data.Add(row);}
   using(var input=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(input,ZipArchiveMode.Read))using(var output=new MemoryStream()){
    using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){
     if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(N+"worksheet",data));else using(var original=entry.Open())original.CopyTo(stream);
    }return output.ToArray();
   }
  }
  static byte[] SampleFixture(int header,bool reordered){
   var labels=new[]{"Drawing No.","Colour Code","Base Material","Model Code","Total Order Qty","Sales Sample Sun Frame Qty","Mass Production Optical Frame Qty","Unit","","Requested Delivery","Sun Lenses Color"};
   var localized=new[]{"图纸号","色号","基材","","订单总数量","销售办太阳架数量","大货光学架数量","单位","单价","要求交货期",""};
   var columns=Enumerable.Range(0,labels.Length).ToArray();if(reordered)Array.Reverse(columns);
   Func<int,int,string> address=(row,index)=>XlsxSource.Address(row,Array.IndexOf(columns,index)+1);
   var data=new XElement(N+"sheetData",
    new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"Drawing No."),Cell(1,3,"生产单号"),Cell(1,4,"2026-C999-YB-001")),
    new XElement(N+"row",new XAttribute("r",header),columns.Select((i,c)=>Cell(header,c+1,labels[i]))),
    new XElement(N+"row",new XAttribute("r",header+1),columns.Select((i,c)=>Cell(header+1,c+1,localized[i]))));
   for(int i=0;i<3;i++){
    int r=header+3+i;
    var row=new XElement(N+"row",new XAttribute("r",r));
    var values=new[]{"DN990"+i,"C01","X",i==0?"":"TXT001",i==1?"7":"","1",i==1?"8":"2","PCS","","12月30日","渐变灰"};
    foreach(int index in columns.Where(c=>c!=8&&(i!=0||c!=3)))row.Add(Cell(r,Array.IndexOf(columns,index)+1,values[index]));
    if(i==0)row.Add(new XElement(N+"c",new XAttribute("r",address(r,3)),new XAttribute("t","str"),new XElement(N+"f","_xlfn.DISPIMG(\"ID_SYNTH\",1)"),new XElement(N+"v","=DISPIMG(\"ID_SYNTH\",1)")));
    row.Add(new XElement(N+"c",new XAttribute("r",address(r,8)),new XAttribute("s",1),new XElement(N+"v","100")));
    data.Add(row);
   }
   using(var input=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(input,ZipArchiveMode.Read))using(var output=new MemoryStream()){
    using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){
     if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(N+"worksheet",data));else using(var original=entry.Open())original.CopyTo(stream);
    }
    return output.ToArray();
   }
  }
  public static int Run(){count=0;var order=Enumerable.Range(0,11).ToArray();var first=PriceParser.Parse(Fixture(order,8,false),"synthetic.xlsx");Check(first.Rows.Count==1,"no P guide row needed");var a=first.Rows[0];
   Check(a.CustomerFields["P1"]=="18K gold"&&a.CustomerFields["P55"]=="gemstone"&&a.CustomerFields["P38"]=="clear","P semantics from header titles");
   Check(a.Fields.Count==11&&a.Fields["G"].Cell.Value=="18K gold"&&a.Fields["G"].Meaning=="P1","complete field inventory retains titles meaning and raw cell");
   Check(a.Lens=="clear","lens description reaches business inputs from main lens field");
   Check(SourceFieldAudit.DateText("46101",false)=="2026-03-20"&&SourceFieldAudit.DateText("44639",true)=="2026-03-20","date system conversion preserves requested date");
   Check(a.DocumentCells.Values.Any(c=>c.Value=="2026-C999-001"),"document header cells retained");
   Check(a.PlatingColor=="18K gold","front plating feeds the original plating field");
   var rules=new[]{new CodingRule{Category="TI",MiddleField="电镀颜色"}};var draft=OrderFlow.Create(first,new[]{"PI"},rules);
   Check(draft.Lines[0].Plating=="18K gold","front plating reaches coding inputs");
   Check(CustomerTemplateFields.CodingPlatingValue("18K gold\n18K金")=="18K金"&&CustomerTemplateFields.CodingPlatingValue("Glossy White Gold\n光白金")=="光白金","use source Chinese plating value without translation");
   var ctx=ExportTests.Context();ctx.Rules=rules.ToList();var preview=OrderFlow.Preview(draft,ctx);
   Check(preview.Lines[0].Code=="TI-C999-DN9001/53-16-146-TEST001-18Kgold-C01","customer template omits absent P10 and includes present P1");
   Check(OrderExporter.SalesRows(draft,preview.Lines)[0][7].ToString()==preview.Lines[0].Code,"generated code reaches column H");
   Check(a.SourceFields.Values.Any(v=>v.Contains("Customer extra note")&&v.Contains("keep original")),"unknown fields retain raw value");
   var shuffled=PriceParser.Parse(Fixture(order.Reverse().ToArray(),8,false),"reordered.xlsx");Check(Business(a)==Business(shuffled.Rows.Single()),"all columns can be reordered including base material quantity and unit");
   var movedHeader=PriceParser.Parse(Fixture(order,5,false),"header-moved.xlsx");Check(Business(a)==Business(movedHeader.Rows.Single()),"header row detected by meaning");
   var lateHeader=PriceParser.Parse(Fixture(order,75,false),"late-header.xlsx");Check(lateHeader.Rows.Single().HeaderRow==75&&Business(a)==Business(lateHeader.Rows[0]),"Drawing No anchor determines header even beyond row sixty");
   Check(a.HeaderRow==8&&movedHeader.Rows[0].HeaderRow==5,"record actual Drawing No header row");
   var subset=PriceParser.Parse(Fixture(order.Where(i=>i!=8).ToArray(),8,true),"subset.xlsx").Rows.Single();Check(subset.CustomerFields.Count==2&&!subset.CustomerFields.ContainsKey("P38")&&subset.CustomerFields["P1"]=="18K gold","optional P columns omitted and conflicting guide ignored");
   Check(CustomerTemplateFields.PField("Front Plating Colour\n电镀色-正面前圈")=="P1","bilingual and colour spelling");
   bool rejected=false;try{CustomerTemplateFields.MapPFields(new Dictionary<int,string>{{1,"Front Plating Color"},{4,"Front Plating Colour"}});}catch(InvalidDataException){rejected=true;}Check(rejected,"duplicate semantic field cannot overwrite");
   var prices=PriceParser.Parse(PriceFixture(false,false,false),"synthetic-supplemental.xlsx");Check(prices.Rows.Count==2&&prices.Rows[0].PriceCell=="H12"&&prices.Rows[0].UnitPrice=="72.96"&&prices.Rows[0].Currency=="USD","supplemental Chinese price header overrides blank English column");
   Check(prices.Rows[1].UnitPrice=="74.49"&&prices.Rows[1].Formula=="72.96+1.53"&&prices.Rows[1].Status=="可匹配","literal arithmetic independently verifies formula cache");
   Check(PriceParser.Parse(PriceFixture(false,true,false),"bad-cache.xlsx").Rows[1].Status.Contains("单价含公式"),"mismatched cache is not trusted");
   Check(PriceParser.Parse(PriceFixture(false,false,true),"unsupported.xlsx").Rows[1].Status.Contains("单价含公式"),"unsupported formula remains pending");
   rejected=false;try{PriceParser.Parse(PriceFixture(true,false,false),"price-conflict.xlsx");}catch(InvalidDataException){rejected=true;}Check(rejected,"different populated price columns are rejected");
   foreach(var rearranged in new[]{false,true}){
    int header=rearranged?19:8;
    var sample=PriceParser.Parse(SampleFixture(header,rearranged),"synthetic-image-sample.xlsx");
    Check(sample.Rows.Count==3&&sample.Rows.All(p=>p.HeaderRow==header&&p.Po=="2026-C999-YB-001"&&p.RequestedDelivery=="12月30日"),"find detail header after standalone drawing label and keep sample production reference");
    var picture=sample.Rows[0];
    Check(picture.Model==""&&picture.RawModel.Contains("DISPIMG")&&picture.Fields.Values.Any(f=>f.Meaning=="Model"&&f.Cell.Formula.Contains("DISPIMG")),"picture model omitted from business fields, retained in source");
    Check(picture.UnitPrice=="100"&&picture.Currency=="USD"&&picture.Status=="可匹配","picture does not obstruct priced sample row with supplemental price header");
    Check(sample.Rows.Select(p=>p.Quantity).SequenceEqual(new[]{"3","7","3"}),"explicit total takes precedence, blank totals use only nonduplicated detail quantities");
    Check(sample.Rows[1].Model=="TXT001","real textual model retained");
    var sc=ExportTests.Context();sc.Prices.Clear();sc.Lenses.Add(new LensNameRule{Keyword="太阳",Name="合成太阳片",Source="合成规则"});
    var sd=OrderFlow.Create(sample,new[]{picture.Sheet},sc.Rules);
    var resolved=OrderFlow.Preview(sd,sc).Lines[0];
    Check(resolved.Code=="X-C999-DN9900-C01"&&resolved.SourcePrice=="100"&&resolved.Name.EndsWith("（合成太阳片）"),"normalized row resolves code, price and semantic sun lens");
    var line=sd.Lines[0];
    line.Source=PriceParser.Json.Deserialize<PriceRow>(PriceParser.Json.Serialize(line.Source));
    line.Source.Model=line.Model=picture.RawModel;line.Source.Po=line.Po="";line.Source.Quantity="";
    line.Quantity="9";line.Source.Status="识别字段含公式待核对";
    Check(OrderFlow.FillMissingSourceFields(sd,sample,sc.Rules)>0&&line.Model==""&&line.Po==picture.Po&&line.Source.Quantity=="3"&&line.Quantity=="9"&&line.Source.Status=="可匹配","refill fixes imported fields while preserving manual quantity");
    Check(OrderFlow.FillMissingSourceFields(sd,sample,sc.Rules)==0,"sample refill is idempotent");
   }
   return count;
  }
 }
}
