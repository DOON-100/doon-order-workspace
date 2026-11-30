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
  static byte[] PriceFixture(bool conflict,bool corrupt,bool unsupported,string totalFormula=null,bool totalMismatch=false,bool sharedTotal=false){
   var data=new XElement(N+"sheetData",new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"PI No."),Cell(1,2,"2026-C999-001")),new XElement(N+"row",new XAttribute("r",8),new[]{"Drawing No.","Model Code","Colour Code","Quantity","Unit","Unit Price"}.Select((s,i)=>Cell(8,i+1,s))),new XElement(N+"row",new XAttribute("r",9),Cell(9,1,"图纸号"),Cell(9,2,"款号"),Cell(9,8,"单价")));
   if(totalFormula!=null)data.Elements().First(e=>(int)e.Attribute("r")==8).Add(Cell(8,10,"Sun Lens Price"),Cell(8,11,"Total Unit Price"));
   for(int r=12;r<=13;r++){var price=new XElement(N+"c",new XAttribute("r","H"+r),new XAttribute("s",1),new XElement(N+"v",r==12?"72.96":corrupt?"75":"74.49"));if(r==13)price.AddFirst(new XElement(N+"f",unsupported?"SUM(H12,1.53)":"72.96+1.53"));var row=new XElement(N+"row",new XAttribute("r",r),Cell(r,1,"DN9001"),Cell(r,2,"TEST001"),Cell(r,3,"C"+r),Cell(r,4,"10"),Cell(r,5,"PCS"),price);if(conflict)row.Add(new XElement(N+"c",new XAttribute("r","F"+r),new XAttribute("s",1),new XElement(N+"v","99")));
    if(totalFormula!=null){
     var formula=new XElement(N+"f",totalFormula.Replace("{row}",r.ToString()));
     string cached=r==12?(totalMismatch?"75.95":"75.96"):"77.49";
     if(sharedTotal){
      formula.SetAttributeValue("t","shared");formula.SetAttributeValue("si",0);
      if(r==12){formula.SetAttributeValue("ref","K12:K13");cached="75.959999999999994";}
      else formula.Value="";
     }
     row.Add(new XElement(N+"c",new XAttribute("r","J"+r),new XAttribute("s",1),new XElement(N+"v","3")),new XElement(N+"c",new XAttribute("r","K"+r),formula,new XElement(N+"v",cached)));
    }
    data.Add(row);
   }
   using(var input=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(input,ZipArchiveMode.Read))using(var output=new MemoryStream()){
    using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){
     if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(N+"worksheet",data));else using(var original=entry.Open())original.CopyTo(stream);
    }return output.ToArray();
   }
  }
  static byte[] SampleFixture(int header,bool reordered,bool stacked=false,bool conflict=false,bool layered=false,bool orderSuffix=false,string orderType="",string orderNo=null){
   var labels=new[]{"Drawing No.","Colour Code","Base Material","Model Code","Total Order Qty","Sales Sample Sun Frame Qty","Mass Production Optical Frame Qty","Unit","","Requested Delivery","Sun Lenses Color"};
   var localized=new[]{"图纸号","色号","基材","","订单总数量","销售办太阳架数量","大货光学架数量","单位",stacked?"":"单价","要求交货期",""};
   var columns=Enumerable.Range(0,labels.Length).ToArray();if(reordered)Array.Reverse(columns);
   var deferred=new[]{1,4,5,6,7,9};
   var deferredLabels=deferred.ToDictionary(i=>i,i=>localized[i]);
   if(layered)foreach(int i in deferred)labels[i]=localized[i]="";
   Func<int,int,string> address=(row,index)=>XlsxSource.Address(row,Array.IndexOf(columns,index)+1);
   var data=new XElement(N+"sheetData",
    new XElement(N+"row",new XAttribute("r",1),Cell(1,1,"Drawing No."),Cell(1,3,stacked?"PI/Order Confirmation No.":"生产单号"),Cell(1,4,stacked?"2024-C998-001":orderNo??"2026-C999-YB-001")),
    new XElement(N+"row",new XAttribute("r",header),columns.Select((i,c)=>Cell(header,c+1,labels[i]))),
    new XElement(N+"row",new XAttribute("r",header+1),columns.Select((i,c)=>Cell(header+1,c+1,localized[i]))));
   int priceColumn=Array.IndexOf(columns,8)+1,feeColumn=columns.Length+1;
   if(stacked){
    data.AddFirst(new XElement(N+"row",new XAttribute("r",3),Cell(3,1,"客户编号"),Cell(3,2,conflict?"C998":"C999"),Cell(3,3,"生产单号"),Cell(3,9,orderNo??(orderSuffix?"2026-C999A-YB-001":"2026-C999-YB-001"))));
    data.AddFirst(new XElement(N+"row",new XAttribute("r",2),Cell(2,3,"Customer PO No."),Cell(2,4,"2024-C998-002")));
    data.ReplaceNodes(data.Elements().OrderBy(e=>(int)e.Attribute("r")).ToList());
    var lower=new XElement(N+"row",new XAttribute("r",header+2),Cell(header+2,priceColumn,"价格"),Cell(header+2,feeColumn,"模具费"));
    if(layered)foreach(int i in deferred.Where(i=>i!=9))lower.Add(Cell(header+2,Array.IndexOf(columns,i)+1,deferredLabels[i]));
    data.Add(lower);
    if(layered)data.Add(new XElement(N+"row",new XAttribute("r",header+3),Cell(header+3,Array.IndexOf(columns,9)+1,deferredLabels[9]),Cell(header+3,feeColumn+1,"业务员")));
   }
   if(orderType!=""){
    int row=stacked?3:1;
    data.Elements().Single(e=>(int)e.Attribute("r")==row).Add(Cell(row,12,"订单类别"),Cell(row,13,orderType));
   }
   for(int i=0;i<3;i++){
    int r=header+(layered?4:3)+i;
    var row=new XElement(N+"row",new XAttribute("r",r));
    var values=new[]{"DN990"+i,"C01","X",i==0?"":"TXT001",i==1?"7":"","1",i==1?"8":"2","PCS","","12月30日","渐变灰"};
    foreach(int index in columns.Where(c=>c!=8&&(i!=0||c!=3)))row.Add(Cell(r,Array.IndexOf(columns,index)+1,values[index]));
    if(i==0)row.Add(new XElement(N+"c",new XAttribute("r",address(r,3)),new XAttribute("t","str"),new XElement(N+"f","_xlfn.DISPIMG(\"ID_SYNTH\",1)"),new XElement(N+"v","=DISPIMG(\"ID_SYNTH\",1)")));
    row.Add(new XElement(N+"c",new XAttribute("r",address(r,8)),new XAttribute("s",1),new XElement(N+"v","100")));
    if(stacked)row.Add(new XElement(N+"c",new XAttribute("r",XlsxSource.Address(r,feeColumn)),new XAttribute("s",1),new XElement(N+"v","500")));
    if(layered)row.Add(Cell(r,feeColumn+1,"合成业务员"));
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
   var totals=PriceParser.Parse(PriceFixture(false,false,false,"$H{row}+J${row}"),"synthetic-total-unit-price.xlsx");
   Check(totals.Rows[0].PriceCell=="K12"&&totals.Rows[0].UnitPrice=="75.96"&&totals.Rows[0].BasePrice=="72.96"&&totals.Rows[0].Currency=="USD"&&totals.Rows.All(r=>r.Status=="可匹配"),"confirmed same-row frame and lens total is used without adding the lens charge again");
   var shared=PriceParser.Parse(PriceFixture(false,false,false,"H{row}+J{row}",false,true),"synthetic-shared-total.xlsx");
   Check(shared.Rows.Select(r=>r.UnitPrice).SequenceEqual(new[]{"75.96","77.49"})&&shared.Rows.All(r=>r.Status=="可匹配"),"shared relative rows and floating-point noise verified with exact money output");
   Check(shared.Rows[0].RawPrice=="75.959999999999994"&&shared.Rows[1].Fields["K"].Cell.Formula.Contains("共享公式"),"source cache and shared-formula audit are retained");
   Check(PriceParser.Parse(PriceFixture(false,false,false,"H{row}+J{row}",true),"stale-total.xlsx").Rows[0].Status.Contains("单价含公式"),"unequal formula cache is blocked");
   Check(PriceParser.Parse(PriceFixture(false,false,false,"H13+J{row}"),"cross-row-total.xlsx").Rows[0].Status.Contains("单价含公式"),"cross-row references are not trusted as a unit price");
   Check(PriceParser.Parse(PriceFixture(false,false,false,"H{row}+E{row}"),"other-field-total.xlsx").Rows[0].Status.Contains("单价含公式"),"references outside the related price columns are not trusted");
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
   foreach(bool reordered in new[]{false,true}){
    var sample=PriceParser.Parse(SampleFixture(reordered?21:8,reordered,true),"synthetic-stacked.xlsx");
    Check(sample.Rows.Count==3&&sample.Rows.All(r=>r.Customer=="C999"&&r.Pi=="2026-C999-YB-001"&&r.Po==r.Pi),"production block supplies customer and PO ahead of historical quotation");
    Check(sample.Rows.All(r=>r.UnitPrice=="100"&&r.Currency=="USD"&&r.Fields.Values.Any(f=>f.Meaning=="UnitPrice"&&f.ChineseHeader=="价格"&&f.Cell.Address==r.PriceCell)),"additional header before details supplies unit price");
    Check(sample.Rows.All(r=>r.Fields.Values.Any(f=>f.Meaning=="MouldFee"&&f.Cell.Value=="500")&&r.DocumentCells.Values.Any(c=>c.Value=="2024-C998-001")),"separate fee and historical quotation retained as source evidence");
    var oldDraft=OrderFlow.Create(sample,sample.Rows.Select(r=>r.Sheet).Distinct(),ctx.Rules);
    foreach(var line in oldDraft.Lines){
     line.Source=PriceParser.Json.Deserialize<PriceRow>(PriceParser.Json.Serialize(line.Source));
     line.BillNo=line.Source.Pi="2024-C998-001";
     line.Po=line.Source.Po="2024-C998-002";
     line.Customer=line.Source.Customer="";
     line.Source.RawPrice=line.Source.UnitPrice="";
    }
    oldDraft.Lines[1].Po="手动保留的PO";
    Check(OrderFlow.FillMissingSourceFields(oldDraft,sample,ctx.Rules)>0&&oldDraft.Lines.All(l=>l.BillNo=="2026-C999-YB-001"&&l.Customer=="C999"&&l.Source.UnitPrice=="100")&&oldDraft.Lines[0].Po=="2026-C999-YB-001"&&oldDraft.Lines[1].Po=="手动保留的PO","previous misread draft can be refilled without overwriting manual fields");
    Check(OrderFlow.FillMissingSourceFields(oldDraft,sample,ctx.Rules)==0,"repeated refresh does not write another change");
   }
   Check(PriceParser.Parse(SampleFixture(8,false,true,true),"synthetic-conflict.xlsx").Rows.All(r=>r.Customer==""&&r.Status.Contains("客户编号冲突")),"a conflict inside the active production block still requires review");
   var suffixed=PriceParser.Parse(SampleFixture(8,false,true,false,true,true),"synthetic-suffixed-order.xlsx");
   Check(suffixed.Rows.Count==3&&suffixed.Rows.All(r=>r.Customer=="C999"&&r.Pi=="2026-C999A-YB-001"&&r.Po==r.Pi&&r.UnitPrice=="100"),"keep the full production number and use the explicitly labelled customer");
   var staleDraft=OrderFlow.Create(suffixed,suffixed.Rows.Select(r=>r.Sheet).Distinct(),ctx.Rules);
   foreach(var line in staleDraft.Lines){
    line.Source=PriceParser.Json.Deserialize<PriceRow>(PriceParser.Json.Serialize(line.Source));
    line.Customer=line.Source.Customer="";
    line.Source.Status="客户编号冲突";
   }
   staleDraft.Lines[1].Customer="C998";
   staleDraft.ReviewHash=staleDraft.ProductReviewHash="previous";
   Check(OrderFlow.FillMissingSourceFields(staleDraft,suffixed,ctx.Rules)>0&&staleDraft.Lines[0].Customer=="C999"&&staleDraft.Lines[1].Customer=="C998"&&staleDraft.Lines.All(l=>l.Source.Customer=="C999"&&l.Source.UnitPrice=="100")&&staleDraft.ReviewHash==""&&staleDraft.ProductReviewHash=="","refill a saved customer conflict with unchanged prices and preserve explicit edits");
   Check(OrderFlow.FillMissingSourceFields(staleDraft,suffixed,ctx.Rules)==0,"customer refill is idempotent");
   var multilayer=PriceParser.Parse(SampleFixture(52,true,true,false,true),"synthetic-multilayer.xlsx");
   Check(multilayer.Rows.Count==3&&multilayer.Rows.All(r=>r.HeaderRow==52&&r.Color=="C01"&&r.Unit=="PCS"&&r.UnitPrice=="100"),"reordered columns, blank primary fields and third-row color or price headers");
   Check(multilayer.Rows.Select(r=>r.Quantity).SequenceEqual(new[]{"3","7","3"})&&multilayer.Rows.All(r=>r.RequestedDelivery=="12月30日"&&r.Salesperson=="合成业务员"),"quantity, delivery and salesperson can be supplied by later header rows");
   Check(OrderFlow.Create(multilayer,multilayer.Rows.Select(r=>r.Sheet).Distinct(),ctx.Rules).SampleToFive,"YB production number preselects sample top-up on import");
   var sampleLabel=PriceParser.Parse(SampleFixture(8,false,orderType:"样板单",orderNo:"2026-C999-001"),"synthetic-sample-label.xlsx");
   Check(sampleLabel.Rows.All(r=>r.Kind=="样办")&&OrderFlow.Create(sampleLabel,sampleLabel.Rows.Select(r=>r.Sheet).Distinct(),ctx.Rules).SampleToFive,"labelled sample orders preselect the option without a YB number");
   var sampleNumber=PriceParser.Parse(SampleFixture(8,false,orderNo:"2026-C999-SAMPLE-001"),"synthetic-sample-number.xlsx");
   Check(sampleNumber.Rows.All(r=>r.Kind=="样办"),"English sample markers in the order number retain sample classification");
   var bulkLabel=PriceParser.Parse(SampleFixture(8,false,orderType:"大货订单"),"synthetic-bulk-label.xlsx");
   Check(bulkLabel.Rows.All(r=>r.Kind=="正式")&&!OrderFlow.Create(bulkLabel,bulkLabel.Rows.Select(r=>r.Sheet).Distinct(),ctx.Rules).SampleToFive,"explicit bulk classification takes priority over the fallback code");
   return count;
  }
 }
}
