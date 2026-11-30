using System;
using System.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public static class OrderPrefixTests {
  static int count;static void Check(bool value,string label){count++;if(!value)throw new Exception("Order prefix test: "+label);}
  static T Copy<T>(T value){return PriceParser.Json.Deserialize<T>(PriceParser.Json.Serialize(value));}
  public static int Run(){count=0;var ctx=ExportTests.Context();ctx.Rules[0].Category="TI";ctx.Names[0].Code="TI";
   Check(OrderMaterial.Frame(" ti / sun ")=="TI","name/loss recognition independent of prefix");Check(CodingEngine.Resolve("X/SUN",ctx.Rules,false)==null,"legacy unconfigured rules remain blocked");Check(OrderMaterial.Frame("TI+AC")=="TI+AC"&&OrderMaterial.Frame("GJ-AC+TI")=="GJ-AC+TI","structural materials retained");
   var parsed=PriceParser.Parse(SelfTests.Workbook(),"synthetic-style-order.xlsx");parsed.Rows=parsed.Rows.Take(1).ToList();var raw=parsed.Rows[0];raw.Category="TI";raw.BaseMaterial="TI/SUN";raw.Lens="强化测试片";raw.Po="SYNTH-PO";raw.CustomerFields=new Dictionary<string,string>{{"P10",""},{"P1","SYNTH GOLD\n合成金色"}};string sourceBefore=StableJson.Serialize(parsed.Rows);
   var draft=OrderFlow.Create(parsed,new[]{"PI"},ctx.Rules);draft.Settings.Salesperson="合成业务员";draft.Settings.Warehouse="合成仓";draft.Lines[0].ProductClass="X";
   Check(draft.Lines[0].Category=="TI/SUN"&&draft.Lines[0].Frame=="TI","base material supplies full prefix, name uses recognized frame");Check(StableJson.Serialize(parsed.Rows)==sourceBefore,"import retains raw source");
   ctx.RequireLoss=true;ctx.LossStandard=new LossStandard{Hash="synthetic",File="synthetic.xlsx",Sheet="synthetic",Tables=new List<LossTable>{new LossTable{Kind="金属白架",Scope="汇总",Bands=new List<LossBand>{LossStandardReader.Band("≤20",new SourceCell{Address="B1",Value="5付"}),LossStandardReader.Band("≥21",new SourceCell{Address="B2",Value="0.1"})}}}};
   string expected="TI/SUN-C999-DN9001-TEST001-合成金色-C01";var preview=OrderFlow.Preview(draft,ctx);var line=preview.Lines[0];Check(preview.Ready&&line.Code==expected,"full style prefix and nonblank P1 enter code");Check(line.Name=="合成镜架（合成镜片）"&&line.Input.Lens=="强化测试片","SUN prefix never changes actual lens");Check(line.OriginalQty==10&&line.LossQty==5&&line.Qty==15,"separate material loss recognition");Check(ProductFlow.Preview(draft,ctx).Rows[0].Input.Code==expected&&ProductFlow.Preview(draft,ctx).Rows[0].Quantity==15,"product identity and quantity use same result");
   var empty=Copy(draft);empty.Lines[0].CustomerFields["P1"]=" ";Check(OrderFlow.Preview(empty,ctx).Lines[0].Code=="TI/SUN-C999-DN9001-TEST001-C01","empty P1 omitted");var absent=Copy(draft);absent.Lines[0].CustomerFields.Remove("P1");absent.Lines[0].Source.CustomerFields.Remove("P1");Check(OrderFlow.Preview(absent,ctx).Lines[0].Code=="TI/SUN-C999-DN9001-TEST001-C01","absent P1 omitted");
   var both=Copy(draft);both.Lines[0].CustomerFields["P10"]="BOARD001";Check(OrderFlow.Preview(both,ctx).Lines[0].Code=="TI/SUN-C999-DN9001-TEST001-合成金色-BOARD001-C01","P1 then P10 then color");var longPrefix=Copy(draft);longPrefix.Lines[0].Category="MATERIAL-LONG+123/SUN";Check(OrderFlow.Preview(longPrefix,ctx).Lines[0].Code.StartsWith("MATERIAL-LONG+123/SUN-"),"no length or category whitelist on customer order prefix");var mixedCase=Copy(draft);mixedCase.Lines[0].Category="Ti/Sun";Check(OrderFlow.Preview(mixedCase,ctx).Lines[0].Code.StartsWith("Ti/Sun-"),"prefix spelling retained");
   var titaniumAcetate=Copy(both);
   var mixed=titaniumAcetate.Lines[0];
   mixed.Frame=mixed.Category=mixed.BaseMaterial="TI+AC/SUN";
   string preserved=StableJson.Serialize(titaniumAcetate);
   var combined=OrderFlow.Preview(titaniumAcetate,ctx);
   Check(combined.SalesReady&&combined.Lines[0].Code=="TI+AC/SUN-C999-DN9001-TEST001-合成金色-BOARD001-C01","titanium and acetate prefix remains complete");
   Check(combined.Lines[0].Name=="合成镜架（合成镜片）"&&combined.Lines[0].LossEvidence.Contains("金属白架")&&combined.Lines[0].Qty==15,"known titanium and acetate style inherits its name and loss rule");
   Check(ProductFlow.Preview(titaniumAcetate,ctx).Ready&&StableJson.Serialize(titaniumAcetate)==preserved,"existing draft product information updates without modifying the draft");
   var exactName=new ProductName{Code="TI+AC/SUN",Name="合成钛配胶镜架"};
   ctx.Names.Add(exactName);
   Check(OrderFlow.Preview(titaniumAcetate,ctx).Lines[0].Name=="合成钛配胶镜架（合成镜片）","configured full material name takes priority over default");
   ctx.Names.Remove(exactName);
   mixed.LossKind="金属配件";
   Check(OrderLoss.Kind(mixed)=="金属配件"&&OrderMaterial.FrameForDefaults("AC+TI/SUN")=="AC+TI/SUN","explicit loss selection and other compound categories retain their behavior");
   var old=Copy(draft);old.Lines[0].Frame="TI/SUN";string before=StableJson.Serialize(old);ctx.Materials.Add(new MaterialRow{Code=expected,File="synthetic.xlsx",Sheet="synthetic",Row=1,Values=new Dictionary<string,string>{{"物料名称","合成已有名称"},{"基本单位","副"},{"物料分类","X"}}});var existing=OrderFlow.Preview(old,ctx);Check(existing.Ready&&!existing.Lines[0].IsNew&&existing.Lines[0].Code==expected,"full-prefix existing material match");Check(StableJson.Serialize(old)==before,"viewing old draft does not rewrite inputs");Check(existing.Lines[0].Qty==15&&OrderFlow.Preview(old,ctx).Lines[0].Qty==15,"repeat preview never compounds loss");
   var moni=AccountFlow.For(old,"moni");var mc=ExportTests.Context();mc.Account="moni";mc.Rules=ctx.Rules;mc.Names=ctx.Names;mc.SalesTemplate.Account=mc.MaterialTemplate.Account="moni";mc.LossStandard=ctx.LossStandard;moni.Settings.Currency="美元";var mp=OrderFlow.Preview(moni,mc);Check(mp.SalesReady&&mp.Lines[0].Qty==10&&mp.Lines[0].Code==expected,"Moni shares full code and retains original quantity");
   ctx.Materials.Clear();var formula=Copy(draft);formula.Lines[0].Source.Fields["SYNTH_P1"]=new OrderSourceField{Meaning="P1",Cell=new SourceCell{Value="合成金色",Formula="SYNTH_FORMULA"}};Check(!OrderFlow.Preview(formula,ctx).SalesReady,"P1 formula cannot silently use cache");formula.Lines[0].Note="合成核定原值";Check(OrderFlow.Preview(formula,ctx).Lines[0].Code==expected,"confirmed P1 source retained");
   ctx.Rules.Add(new CodingRule{Category="TI/SUN",MiddleField="电镀颜色",File="synthetic.xlsx",Hash="explicit",Sheet="synthetic",Row=2});Check(OrderFlow.Preview(draft,ctx).Lines[0].Code==expected,"old category rules cannot truncate order prefix");Check(CustomerTemplateFields.MapPFields(new Dictionary<int,string>{{47,"Front Plating Color"},{3,"Front Acetate Color"}})[47]=="P1","P1 position follows header semantics");return count;
  }
 }
}
