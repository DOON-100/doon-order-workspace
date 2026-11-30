using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.IO.Compression;
using System.Text;
using System.Xml.Linq;
namespace DoonPanelPreview {
 public static class OrderLossTests {
  static int count;static void Check(bool value,string label){count++;if(!value)throw new Exception("Loss test: "+label);}
  static void Reject(Action action,string label){bool rejected=false;try{action();}catch(InvalidDataException){rejected=true;}Check(rejected,label);}
  static LossTable Table(string kind,string scope){var table=new LossTable{Kind=kind,Scope=scope};string[] ranges={"≤10","10≤20","20~40","40-80","81-160","≥161"},raw={"2付","3付","4付","0.075","0.025","0.005"};for(int i=0;i<ranges.Length;i++)table.Bands.Add(LossStandardReader.Band(ranges[i],new SourceCell{Address="B"+(i+1),Value=raw[i]}));return table;}
  static LossStandard Standard(){return new LossStandard{File="synthetic-loss.xlsx",Sheet="synthetic",Hash="synthetic",Tables=new List<LossTable>{Table("金属白架","汇总"),Table("金属配件","汇总"),Table("胶圈","分色"),Table("胶脾","分色"),Table("成品角花","分色")},Specials=new Dictionary<string,string>{{"胶定制架","2付"},{"金属定制架","3付"},{"胶架样板单","每色5付"},{"金属样板单","每色6付"},{"拼胶圈胶比结构","原损耗基础上加11%"},{"拼胶比铜针结构","原损耗基础上胶料加21%，铜针加16%"},{"金胶配件复杂款式","原损耗基础上加3%"},{"日本进口胶料系列","每色仅加2付损耗，用调机料替代相应损耗"}}};}
  static OrderPreview Calculate(decimal[] quantities,string kind="金属白架",string account="doon",string special="",string basis="",LossStandard standard=null,bool sameColor=false,string percentBasis="原单数量"){var p=new OrderPreview();int id=0;foreach(decimal q in quantities)p.Lines.Add(new ResolvedLine{Qty=q,Price=2m,Amount=q*2m,Input=new OrderLine{Id=(++id).ToString(),Quantity=PriceParser.Num(q),Color=sameColor?"C":id.ToString(),BillNo="SYNTH",Customer="SYNTH",Drawing="SYNTH",Model="SYNTH",LossKind=kind,LossSpecial=special,LossBasis=basis,LossPercentBasis=percentBasis,Source=new PriceRow{Sheet="SYNTH"}}});OrderLoss.Apply(new OrderDraft{Account=account},new OrderContext{RequireLoss=true,LossStandard=standard??Standard()},p);return p;}
  static byte[] Fixture(){using(var input=new MemoryStream(SelfTests.Workbook()))using(var zip=new ZipArchive(input,ZipArchiveMode.Read))using(var output=new MemoryStream()){XNamespace n="http://schemas.openxmlformats.org/spreadsheetml/2006/main";var cells=new Dictionary<string,string>{{"B4","金属白架损耗标准"},{"H4","金属配件（合成）损耗标准"},{"M3","直接采购成品角花"},{"A10","胶架损耗标准"},{"A15","特殊订单及工艺"},{"A16","胶定制架"},{"B16","2付"},{"A20","合成实施日期"}};foreach(int row in new[]{6,7,12,13}){cells["A"+row]=cells["G"+row]=(row==6||row==12)?"≤10":"≥11";cells["B"+row]=cells["H"+row]=cells["M"+row]=(row==6||row==12)?"2付":"0.125";cells["C"+row]="0.625";}
   var data=new XElement(n+"sheetData",cells.GroupBy(c=>int.Parse(System.Text.RegularExpressions.Regex.Match(c.Key,@"\d+$").Value)).OrderBy(g=>g.Key).Select(g=>new XElement(n+"row",new XAttribute("r",g.Key),g.Select(c=>new XElement(n+"c",new XAttribute("r",c.Key),new XAttribute("t","inlineStr"),new XElement(n+"is",new XElement(n+"t",c.Value)))))));
   using(var target=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var entry in zip.Entries)using(var stream=target.CreateEntry(entry.FullName).Open()){if(entry.FullName=="xl/worksheets/sheet1.xml")using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(new XElement(n+"worksheet",data));else using(var original=entry.Open())original.CopyTo(stream);}return output.ToArray();}}
  public static int Run(){count=0;Check(StableJson.Text("{\"b\":2,\"a\":1}")==StableJson.Text("{\"a\":1.0,\"b\":2.00}"),"review identity ignores member order and numeric scale");Check(StableJson.Text("{\"x\":1}")!=StableJson.Text("{\"x\":2}"),"review identity detects changed numbers");Check(StableJson.Text("{\"x\":[1,2]}")!=StableJson.Text("{\"x\":[2,1]}"),"review identity retains line order");var standard=Standard();var table=standard.Tables[0];Check(OrderLoss.Select(table,10).Fixed&&OrderLoss.Select(table,10).Value==2,"inclusive first bound");Check(OrderLoss.Select(table,11).Value==3&&OrderLoss.Select(table,20).Value==3&&OrderLoss.Select(table,21).Value==4,"integer interval boundaries");Check(OrderLoss.Select(table,40).Value==4&&OrderLoss.Select(table,41).Value==0.075m&&OrderLoss.Select(table,80).Value==0.075m,"rate transition");Check(OrderLoss.Select(table,81).Value==0.025m&&OrderLoss.Select(table,160).Value==0.025m&&OrderLoss.Select(table,161).Value==0.005m,"explicit last lower bound");Reject(()=>OrderLoss.Select(table,0),"zero rejected");Reject(()=>OrderLoss.Select(table,1.5m),"fractional customer quantity not silently rounded");
   var p=Calculate(new[]{6m,4m});Check(p.Lines.Select(l=>l.LossQty).SequenceEqual(new[]{2m,2m})&&p.Lines.Sum(l=>l.Qty)==14,"each sales row selects its own fixed allowance");Check(p.Lines.All(l=>l.Amount==l.Qty*2m)&&p.Lines.Sum(l=>l.OriginalQty)==10,"gross amount and preserved original quantities");
   Check(Calculate(new[]{20m,20m}).Lines.Sum(l=>l.LossQty)==6,"metal uses each color quantity rather than order aggregate");Check(Calculate(new[]{20m,20m},"胶圈").Lines.Sum(l=>l.LossQty)==6,"plastic per-color tier");Check(Calculate(new[]{20m,20m},"胶脾").Lines.Sum(l=>l.LossQty)==6,"temple per-color tier");Check(Calculate(new[]{20m,20m},"胶圈","doon","","",null,true).Lines.Sum(l=>l.LossQty)==6,"each source row retains its own tier even when color repeats");Check(Calculate(new[]{41m}).Lines[0].Qty==45,"fractional rate allowance ceilings");
   var moni=Calculate(new[]{6m,4m},"unknown","moni","unknown");Check(moni.Lines.Select(l=>l.Qty).SequenceEqual(new[]{6m,4m})&&moni.Lines.All(l=>l.LossQty==0&&l.Errors.Count==0),"Moni keeps original and ignores Doon-specific missing rules");
   Check(Calculate(new[]{41m},"unknown").Lines[0].Errors.Count==1,"unknown kinds blocked");var missing=Standard();missing.Tables[4].Bands[0].Missing=true;Check(Calculate(new[]{6m},"成品角花","doon","","",missing).Lines[0].LossIssues.Count==1,"blank source total not zero");
   Check(Calculate(new[]{20m,20m},"金属白架","doon","金属样板单").Lines.All(l=>l.LossQty==6),"sample fixed loss per color from rule rather than hardcoded number");Check(Calculate(new[]{20m},"胶圈","doon","日本进口胶料系列").Lines[0].LossQty==2,"imported acetate override");Check(Calculate(new[]{20m},"胶圈","doon","拼胶圈胶比结构").Lines[0].LossQty==6,"special percentage added before ceiling");Check(Calculate(new[]{20m},"胶脾","doon","拼胶比铜针结构").Lines[0].LossIssues.Count==1,"ambiguous material basis blocked");Check(Calculate(new[]{20m},"胶脾","doon","拼胶比铜针结构","铜针").Lines[0].LossQty==7,"copper special percentage");
   Check(Calculate(new[]{20m},"胶圈","doon","拼胶圈胶比结构","",null,false,"").Lines[0].LossIssues.Count==1,"special percentage requires an explicit basis rather than guessing");Check(Calculate(new[]{20m},"胶圈","doon","拼胶圈胶比结构","",null,false,"原损耗").Lines[0].LossQty==4,"special percentage can apply to original allowance");
   var isolated=Calculate(new[]{6m,4m});isolated.Lines[0].Input.Drawing="OTHER";var separated=new OrderPreview{Lines=isolated.Lines.Select(l=>new ResolvedLine{Input=l.Input,Qty=l.OriginalQty}).ToList()};OrderLoss.Apply(new OrderDraft(),new OrderContext{LossStandard=Standard()},separated);Check(separated.Lines.All(l=>l.LossQty==2)&&separated.Lines.Sum(l=>l.Qty)==14,"different drawings do not share allowance tiers");
   var regression=Standard();regression.Tables[0].Bands=new List<LossBand>{LossStandardReader.Band("≤50",new SourceCell{Address="B1",Value="5付"}),LossStandardReader.Band("≥51",new SourceCell{Address="B2",Value="0.1"})};var corrected=Calculate(new[]{46m,4m,46m,4m},"金属白架","doon","","",regression);Check(corrected.Lines.Select(l=>l.Qty).SequenceEqual(new[]{51m,9m,51m,9m})&&corrected.Lines.Sum(l=>l.Qty)==120,"per-color user regression: 46+5=51 and 4+5=9, never aggregate 100");
   var parsed=LossStandardReader.Parse(Fixture(),"synthetic.xlsx");Check(parsed.Tables.Count==5&&parsed.Tables.All(t=>t.Bands.Count==2)&&parsed.Tables[0].Bands[0].Cell=="B6"&&parsed.Tables[3].Bands[0].Cell=="B12","shifted headers and variable tier count parsed");Check(parsed.Cells["C6"].Value=="0.625"&&parsed.Tables[0].Bands[0].Value==2&&parsed.Specials["胶定制架"]=="2付","department cells retained without summing as totals");Reject(()=>LossStandardReader.Band("≤10",new SourceCell{Value="=untrusted",Formula="1+1"}),"formula rate rejected");
   var ctx=ExportTests.Context();ctx.LossStandard=Standard();ctx.RequireLoss=true;var draft=ExportTests.Draft(ctx);draft.Lines[0].LossKind="胶圈";string before=PriceParser.Json.Serialize(draft);var order=OrderFlow.Preview(draft,ctx);Check(order.Ready&&order.Lines[0].Qty==12,"sales preview uses Doon allowance");Check(PriceParser.Json.Serialize(draft)==before&&OrderFlow.Preview(draft,ctx).Lines[0].Qty==12,"view does not mutate draft or compound losses");var products=ProductFlow.Preview(draft,ctx);Check(products.Ready&&products.Rows[0].Quantity==12&&products.Rows[0].OriginalQty==10,"product preview shares Doon basis");Check(ProductFlow.Rows(products)[0].Length==10,"product import schema retains ten fields with no invented quantity column");
   draft.ReviewHash=order.Fingerprint;draft.ReviewedBy="synthetic";draft.ReviewedAt=DateTime.UtcNow.ToString("o");var sales=OrderExporter.BuildSales(draft,ctx,ExportTests.Template("sales"));Check(XlsxSource.Read(sales)[0].Get(4,10).Value=="12","actual sales export uses integer gross quantity");var m=AccountFlow.For(draft,"moni");var mc=ExportTests.Context();mc.Account="moni";mc.SalesTemplate.Account=mc.MaterialTemplate.Account="moni";mc.RequireLoss=true;mc.LossStandard=Standard();m.Settings.Currency="美元";Check(OrderFlow.Preview(m,mc).Lines[0].Qty==10&&ProductFlow.Preview(m,mc).Rows[0].Quantity==10,"both Moni previews keep original");Check(OrderFlow.Preview(draft,ctx).Lines[0].Qty==12,"switching accounts does not compound losses");
   draft.Lines[0].LossKind="unknown";Check(!ProductFlow.Preview(draft,ctx).Ready&&!OrderFlow.Preview(draft,ctx).SalesReady,"both Doon exports block missing loss mapping");Check(ProductFlow.Preview(AccountFlow.For(draft,"moni"),mc).Ready,"unknown Doon loss does not block Moni product export");
   Check(PriceParser.Json.Deserialize<OrderDraft>("{\"Id\":\"legacy-draft\"}").AddLoss,"legacy drafts default to the former enabled Doon setting");
   draft.AddLoss=false;
   ctx.LossStandard=null;
   var originalQty=OrderFlow.Preview(draft,ctx);
   var originalProducts=ProductFlow.Preview(draft,ctx);
   var originalLine=originalQty.Lines[0];
   Check(originalQty.SalesReady&&originalLine.Qty==10&&originalLine.OriginalQty==10&&originalLine.LossQty==0&&originalLine.Amount==originalLine.Price*10,"unchecked Doon exports use original quantity and amount without a loss rule");
   Check(originalProducts.Ready&&originalProducts.Rows[0].Quantity==10&&originalProducts.Rows[0].LossQty==0,"unchecked Doon merchandise preview uses the same order quantities");
   Check(originalQty.Fingerprint!=order.Fingerprint&&originalProducts.Fingerprint!=products.Fingerprint,"switching the quantity basis invalidates both prior reviews");
   draft.ReviewHash=originalQty.Fingerprint;
   sales=OrderExporter.BuildSales(draft,ctx,ExportTests.Template("sales"));
   Check(XlsxSource.Read(sales)[0].Get(4,10).Value=="10","unchecked exports write the original quantity into Kingdee");
   draft=PriceParser.Json.Deserialize<OrderDraft>(PriceParser.Json.Serialize(draft));
   AccountFlow.Switch(draft,"moni");AccountFlow.Switch(draft,"doon");
   Check(!draft.AddLoss&&OrderFlow.Preview(draft,ctx).Lines[0].Qty==10,"unchecked state survives draft roundtrip and account switches");
   ctx.LossStandard=Standard();draft.Lines[0].LossKind="胶圈";draft.AddLoss=true;
   Check(OrderFlow.Preview(draft,ctx).Lines[0].Qty==12&&draft.Lines[0].Quantity=="10","checking again recalculates once from the original");
   SampleTopUp();
   return count;
  }
  static void SampleTopUp(){
   var ctx=ExportTests.Context();
   ctx.LossStandard=Standard();ctx.RequireLoss=true;
   var draft=ExportTests.Draft(ctx);
   var first=draft.Lines[0];
   first.Source.Kind="样办";first.Quantity=first.Source.Quantity="1";first.LossKind="胶圈";
   var second=PriceParser.Json.Deserialize<OrderLine>(PriceParser.Json.Serialize(first));
   second.Id="second-color";second.Color=second.Source.Color="C02";second.Quantity=second.Source.Quantity="2";
   draft.Lines.Add(second);
   var normal=OrderFlow.Preview(draft,ctx);
   Check(!draft.SampleToFive&&normal.Lines.Select(l=>l.Qty).SequenceEqual(new[]{3m,4m}),"sample option defaults off and ordinary loss still applies");
   draft.SampleToFive=true;
   Check(!OrderLoss.NeedsStandard(draft),"fully eligible sample draft can skip the normal loss table");
   ctx.LossStandard=null;
   var toppedUp=OrderFlow.Preview(draft,ctx);
   var products=ProductFlow.Preview(draft,ctx);
   Check(toppedUp.SalesReady&&toppedUp.Lines.All(l=>l.Qty==5&&l.Amount==decimal.Round(l.Price*5,2,MidpointRounding.AwayFromZero))&&toppedUp.Lines.Select(l=>l.LossQty).SequenceEqual(new[]{4m,3m}),"one and two both become five with no ordinary loss or rule dependency");
   Check(products.Ready&&products.Rows.All(r=>r.Quantity==5)&&toppedUp.Fingerprint!=normal.Fingerprint,"merchandise preview shares topped-up quantities and sales review changes");
   draft.ReviewHash=toppedUp.Fingerprint;draft.ReviewedBy="synthetic";draft.ReviewedAt=DateTime.UtcNow.ToString("o");
   var sales=XlsxSource.Read(OrderExporter.BuildSales(draft,ctx,ExportTests.Template("sales")))[0];
   Check(sales.Get(4,10).Value=="5"&&sales.Get(5,10).Value=="5","Kingdee sales workbook contains five for each eligible color");
   draft=PriceParser.Json.Deserialize<OrderDraft>(PriceParser.Json.Serialize(draft));
   AccountFlow.Switch(draft,"moni");
   var moni=ExportTests.Context();moni.Account=moni.SalesTemplate.Account=moni.MaterialTemplate.Account="moni";
   Check(OrderFlow.Preview(draft,moni).Lines.Select(l=>l.Qty).SequenceEqual(new[]{1m,2m}),"Moni keeps original quantities even with both Doon options checked");
   AccountFlow.Switch(draft,"doon");
   draft.AddLoss=false;
   Check(draft.SampleToFive&&OrderFlow.Preview(draft,ctx).Lines.All(l=>l.Qty==5),"sample checkbox works alone and persists through account switches");
   draft.Lines[0].Source.Kind="正式";
   draft.Lines[1].Quantity=draft.Lines[1].Source.Quantity="3";
   Check(OrderFlow.Preview(draft,ctx).Lines.Select(l=>l.Qty).SequenceEqual(new[]{5m,3m}),"manual checkbox applies to one or two even when the source labels the order formal");
   draft.AddLoss=true;ctx.LossStandard=Standard();
   Check(OrderLoss.NeedsStandard(draft)&&OrderFlow.Preview(draft,ctx).Lines.Select(l=>l.Qty).SequenceEqual(new[]{5m,5m}),"eligible rows top up once while larger rows still follow the ordinary loss checkbox");
  }
 }
}
