using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public sealed class LossBand {
  public string Range="",Cell="",Raw="";public decimal Lower,Upper,Value;public bool OpenEnded,Fixed,Missing;
 }
 public sealed class LossTable {public string Kind="",Scope="";public List<LossBand> Bands=new List<LossBand>();}
 public sealed class LossStandard {
  public string File="",Sheet="",Hash="",Effective="";
  public List<LossTable> Tables=new List<LossTable>();public Dictionary<string,string> Specials=new Dictionary<string,string>();
  public Dictionary<string,SourceCell> Cells=new Dictionary<string,SourceCell>();public Dictionary<string,string> Merges=new Dictionary<string,string>();
 }
 public static class LossStandardReader {
  static int Header(SourceSheet s,string text){var cells=s.Cells.Values.Where(c=>c.Value.Contains(text)).ToList();if(cells.Count!=1)throw new InvalidDataException("损耗标准缺少唯一表头："+text);return int.Parse(Regex.Match(cells[0].Address,@"\d+$").Value);}
  public static LossBand Band(string range,SourceCell cell){
   var values=Regex.Matches(range,@"\d+(?:\.\d+)?").Cast<Match>().Select(m=>PriceParser.Number(m.Value).Value).ToList();
   if(values.Count==0||values.Count>2)throw new InvalidDataException("无法识别损耗区间："+range);
   var b=new LossBand{Range=range,Cell=cell.Address,Raw=cell.Value,Missing=string.IsNullOrWhiteSpace(cell.Value),OpenEnded=range.Contains("≥")||range.Contains(">=")};
   b.Lower=values.Count==2?values[0]:b.OpenEnded?values[0]:0;b.Upper=values.Count==2?values[1]:values[0];
   if(cell.Formula!="")throw new InvalidDataException("损耗标准总损耗不能使用未核定公式："+cell.Address);
   if(!b.Missing){b.Fixed=Regex.IsMatch(b.Raw,"[付副]");var number=PriceParser.Number(Regex.Replace(b.Raw,"[付副%％\\s]",""));if(!number.HasValue||number<0)throw new InvalidDataException("损耗值无效："+cell.Address);b.Value=number.Value;if(b.Raw.Contains("%")||b.Raw.Contains("％"))b.Value/=100m;if(!b.Fixed&&b.Value>1)throw new InvalidDataException("损耗率超出范围："+cell.Address);if(b.Fixed&&b.Value!=decimal.Ceiling(b.Value))throw new InvalidDataException("固定损耗不是整数："+cell.Address);}
   return b;
  }
  static void Table(LossStandard standard,SourceSheet s,string kind,string scope,int header,int rangeCol,int valueCol){
   var table=new LossTable{Kind=kind,Scope=scope};bool started=false;
   for(int r=header+1;r<=s.LastRow;r++){string range=s.Get(r,rangeCol).Value.Trim();if(!Regex.IsMatch(range,@"^(?:[≤≥]|[<>]=)?\s*\d+(?:\s*[~～\-—≤]\s*\d+)?$")){if(started)break;continue;}started=true;table.Bands.Add(Band(range,s.Get(r,valueCol)));}
   if(table.Bands.Count==0)throw new InvalidDataException("损耗档位为空："+kind);
   if(table.Bands.Select(b=>b.Upper).Zip(table.Bands.Skip(1).Select(b=>b.Upper),(a,b)=>a<=b).Any(ok=>!ok)||!table.Bands.Last().OpenEnded)throw new InvalidDataException("损耗区间顺序无效："+kind);
   standard.Tables.Add(table);
  }
  public static LossStandard Parse(byte[] bytes,string filename){
   var sheets=XlsxSource.Read(bytes).Where(s=>s.Cells.Values.Any(c=>c.Value.Contains("金属白架损耗标准"))).ToList();if(sheets.Count!=1)throw new InvalidDataException("未找到唯一损耗标准工作表");var sheet=sheets[0];
   var result=new LossStandard{File=Path.GetFileName(filename),Sheet=sheet.Name,Hash=PriceParser.Hash(bytes),Cells=sheet.Cells,Merges=sheet.Merges,Effective=string.Join("；",sheet.Cells.Values.Where(c=>c.Value.Contains("实施")).Select(c=>c.Value))};
   int metal=Header(sheet,"金属白架损耗标准"),parts=Header(sheet,"金属配件（"),plastic=Header(sheet,"胶架损耗标准");
   Table(result,sheet,"金属白架","汇总",metal,1,2);Table(result,sheet,"金属配件","汇总",parts,7,8);Table(result,sheet,"成品角花","分色",metal,1,13);Table(result,sheet,"胶圈","分色",plastic,1,2);Table(result,sheet,"胶脾","分色",plastic,7,8);
   int special=Header(sheet,"特殊订单及工艺");for(int r=special+1;r<=sheet.LastRow;r++){string key=sheet.Get(r,1).Value.Trim(),raw=sheet.Get(r,2).Value.Trim();if(key!=""&&raw!=""&&key!="订单范围/分色")result.Specials.Add(key,raw);}
   return result;
  }
 }
 public sealed partial class PriceStore {
  void LossSchema(){
   Run("CREATE TABLE IF NOT EXISTS order_loss_standards(hash TEXT PRIMARY KEY,filename TEXT NOT NULL,payload TEXT NOT NULL,installed_at TEXT NOT NULL,actor TEXT NOT NULL)");
   using(var stream=typeof(PriceStore).Assembly.GetManifestResourceStream("DoonWorkbench.BuiltinLossStandard.xlsx")){if(stream==null)throw new InvalidDataException("缺少内置损耗标准");using(var memory=new MemoryStream()){stream.CopyTo(memory);var bytes=memory.ToArray();var standard=LossStandardReader.Parse(bytes,"度昂2027年损耗标准.xlsx");ArchiveBytes("rules-source",standard.Hash,bytes);Run("INSERT OR IGNORE INTO order_loss_standards VALUES(?,?,?,?,?)",standard.Hash,standard.File,PriceParser.Json.Serialize(standard),DateTime.UtcNow.ToString("o"),Actor);}}
  }
  public LossStandard OrderLossStandard(){using(var stream=typeof(PriceStore).Assembly.GetManifestResourceStream("DoonWorkbench.BuiltinLossStandard.xlsx"))using(var memory=new MemoryStream()){stream.CopyTo(memory);string hash=PriceParser.Hash(memory.ToArray());var row=Run("SELECT payload FROM order_loss_standards WHERE hash=?",hash);if(row.Count!=1)throw new InvalidDataException("内置损耗标准未安装");var standard=PriceParser.Json.Deserialize<LossStandard>(row[0][0]);var bytes=File.ReadAllBytes(Path.Combine(DirectoryPath,"rules-source",hash+".xlsx"));if(PriceParser.Hash(bytes)!=hash)throw new InvalidDataException("损耗原件校验失败");if(StableJson.Serialize(standard)!=StableJson.Serialize(LossStandardReader.Parse(bytes,standard.File)))throw new InvalidDataException("损耗数据库与原件不一致");return standard;}}
 }
 public static class OrderLoss {
  // Sales-order quantities follow the user's per-color, per-row rule, even when
  // the source standard labels a component manufacturing table as aggregate.
  public const string Policy="order-loss-v4-optional-sample-top-up";
  const decimal SampleTarget=5m;
  public static bool Enabled(OrderDraft draft){return draft.Account=="doon"&&draft.AddLoss;}
  public static bool IsSample(OrderLine line){return line.Source!=null&&line.Source.Kind=="样办";}
  public static bool SampleTopUpEnabled(OrderDraft draft){return draft.Account=="doon"&&draft.SampleToFive;}
  static bool TopsUpSample(OrderDraft draft,OrderLine line,decimal? quantity){
   return SampleTopUpEnabled(draft)&&IsSample(line)&&(quantity==1m||quantity==2m);
  }
  public static bool NeedsStandard(OrderDraft draft){
   return Enabled(draft)&&draft.Lines.Any(line=>!TopsUpSample(draft,line,PriceParser.Number(line.Quantity)));
  }
  public static readonly string[] Kinds={"金属白架","金属配件","胶圈","胶脾","成品角花"};
  public static string Kind(OrderLine line){if(!string.IsNullOrWhiteSpace(line.LossKind))return line.LossKind;string material=OrderMaterial.Frame(string.IsNullOrWhiteSpace(line.Frame)?line.Category:line.Frame);if(new[]{"TI","SS","CP","银架"}.Contains(material))return "金属白架";if(new[]{"AC","NJ","MU+SS"}.Contains(material))return "胶圈";return "";}
  static string Special(OrderLine line,LossStandard standard){if(!string.IsNullOrWhiteSpace(line.LossSpecial))return line.LossSpecial=="普通订单"?"":line.LossSpecial;string text=(line.Remark??"")+"\n"+string.Join("\n",(line.CustomerFields??new Dictionary<string,string>()).Values);var found=standard.Specials.Keys.Where(text.Contains).ToList();if(found.Count>1)throw new InvalidDataException("匹配多个特殊损耗要求，请选择特殊工艺");return found.Count==1?found[0]:"";}
  public static LossBand Select(LossTable table,decimal quantity){if(quantity<=0||quantity!=decimal.Ceiling(quantity))throw new InvalidDataException("原单数量须为正整数");var open=table.Bands.Last();if(quantity>=open.Lower)return open;var result=table.Bands.FirstOrDefault(b=>!b.OpenEnded&&quantity<=b.Upper);if(result==null)throw new InvalidDataException("数量不在损耗区间内");return result;}
  static decimal Allowance(LossStandard standard,LossTable table,string special,string basis,string percentBasis,decimal quantity,out string evidence){
   var band=Select(table,quantity);evidence=standard.File+" / "+standard.Sheet+"!"+band.Cell+" / "+table.Kind+" / 本行原单数量 "+PriceParser.Num(quantity)+" / "+band.Range+"："+band.Raw+"（原表口径："+table.Scope+"；销售订单按色逐行查档）";
   if(special!=""){
    string raw;if(!standard.Specials.TryGetValue(special,out raw))throw new InvalidDataException("特殊损耗规则不存在："+special);evidence+="；"+special+"："+raw;
    if(new[]{"胶定制架","金属定制架","胶架样板单","金属样板单","日本进口胶料系列"}.Contains(special)){var match=Regex.Match(raw,@"\d+(?:\.\d+)?(?=[付副])");if(!match.Success)throw new InvalidDataException("无法识别特殊固定损耗");return PriceParser.Number(match.Value).Value;}
   }
   if(band.Missing)throw new InvalidDataException("损耗标准 "+band.Cell+" 为空，不能按零损耗计算");decimal loss=band.Fixed?band.Value:checked(quantity*band.Value);
   if(special!=""){
    string raw=standard.Specials[special];decimal extra;
    if(special=="拼胶比铜针结构"){if(basis!="胶料"&&basis!="铜针")throw new InvalidDataException("拼胶比铜针结构须选择胶料或铜针口径");var match=Regex.Match(raw,Regex.Escape(basis)+@"加(\d+(?:\.\d+)?)%");if(!match.Success)throw new InvalidDataException("无法识别特殊工艺比例");extra=PriceParser.Number(match.Groups[1].Value).Value/100m;evidence+=" / "+basis;}
    else if(special=="拼胶圈胶比结构"||special=="金胶配件复杂款式"){var match=Regex.Match(raw,@"加(\d+(?:\.\d+)?)%");if(!match.Success)throw new InvalidDataException("无法识别特殊工艺比例");extra=PriceParser.Number(match.Groups[1].Value).Value/100m;}
    else throw new InvalidDataException("特殊工艺尚无可执行损耗规则");
    if(percentBasis!="原单数量"&&percentBasis!="原损耗")throw new InvalidDataException("特殊工艺加损比例须选择计算基数：原单数量或原损耗");
    evidence+="；特殊比例基数："+percentBasis;loss=checked(loss+(percentBasis=="原损耗"?loss:quantity)*extra);
   }
   return loss;
  }
  public static void Apply(OrderDraft draft,OrderContext context,OrderPreview preview){
   bool addLoss=Enabled(draft);
   var standard=context.LossStandard;
   foreach(var line in preview.Lines){
    line.OriginalQty=line.Qty;
    line.LossEvidence=addLoss?"":draft.Account=="moni"?"魔你账套：使用原单数量":"未勾选添加损耗：使用原单数量";
    try{
     if(TopsUpSample(draft,line.Input,line.OriginalQty)){
      decimal extra=SampleTarget-line.OriginalQty;
      ApplyQuantity(line,extra,"样办单补至5副："+PriceParser.Num(line.OriginalQty)+" + "+PriceParser.Num(extra)+" = 5");
      continue;
     }
     if(!addLoss)continue;
     if(standard==null){
      if(context.RequireLoss)Issue(line,"缺少损耗标准");
      continue;
     }
     string kind=Kind(line.Input),special=Special(line.Input,standard);
     var table=standard.Tables.SingleOrDefault(t=>t.Kind==kind);
     if(table==null)throw new InvalidDataException("镜架材质尚未匹配损耗类型，请在明细选择损耗类型");
     string evidence;
     decimal loss=Allowance(standard,table,special,line.Input.LossBasis??"",line.Input.LossPercentBasis??"",line.OriginalQty,out evidence);
     decimal wholeLoss=decimal.Ceiling(loss);
     ApplyQuantity(line,wholeLoss,evidence+"；本行数量="+PriceParser.Num(line.OriginalQty)+" + 向上取整("+PriceParser.Num(loss)+")="+PriceParser.Num(line.OriginalQty+wholeLoss)+"；规则 "+standard.Hash);
    }catch(InvalidDataException ex){Issue(line,ex.Message);}catch(OverflowException){Issue(line,"损耗数量或金额超出计算范围");}
   }
  }
  static void ApplyQuantity(ResolvedLine line,decimal extra,string evidence){
   decimal quantity=checked(line.OriginalQty+extra);
   decimal amount=decimal.Round(checked(line.Price*quantity),2,MidpointRounding.AwayFromZero);
   line.Qty=quantity;
   line.LossQty=extra;
   line.Amount=amount;
   line.LossEvidence=evidence;
  }
  static void Issue(ResolvedLine line,string issue){string text="损耗待处理："+issue;line.LossIssues.Add(text);line.Errors.Add(text);}
 }
}
