using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;

namespace DoonPanelPreview {
 public sealed partial class Workbench {
  OrderDraft currentDraft;
  bool batchMode;
  void OpenOrderWorkspace(){if(batchMode)BatchOrders();else Orders();}
  void Orders(){
   batchMode=false;
   Heading("销售订单",null);
   var actions=OrderToolbar();content.Children.Add(actions);
   if(batchOrderIds.Count>0)actions.Children.Add(Btn("返回本批",BatchOrders));
   if(currentDraft==null){content.Children.Add(CompactText("可将订单 Excel 直接拖到窗口"));return;}
   var ctx=store.OrderContext(currentDraft);var preview=OrderFlow.Preview(currentDraft,ctx);
   bool customerNeedsRefill=currentDraft.Lines.Any(l=>string.IsNullOrWhiteSpace(l.Customer)&&(l.Source.Status??"").Contains("客户编号冲突"));
   if(customerNeedsRefill)actions.Children.Add(Btn("从原件补齐",RefillOrderFromSource));
   var export=Btn("下载销售订单",()=>{
    bool single=preview.Lines.Select(l=>l.BillNo).Distinct().Count()==1;string ext=single?".xlsx":".zip";
    var d=new SaveFileDialog{Title="保存金蝶销售订单（使用新文件名）",Filter=single?"金蝶销售订单 (*.xlsx)|*.xlsx":"分单销售订单 (*.zip)|*.zip",FileName=AccountFlow.Name(currentDraft.Account)+"-销售订单-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+ext};if(d.ShowDialog()!=true)return;
    var fresh=OrderFlow.Preview(currentDraft,store.OrderContext(currentDraft));if(!fresh.SalesReady||fresh.Fingerprint!=preview.Fingerprint)throw new InvalidOperationException("资料已变化，请刷新订单。");AccountDownloads.VerifySource(store,currentDraft);currentDraft.ReviewHash=fresh.Fingerprint;currentDraft.ReviewedBy=PriceStore.Actor;currentDraft.ReviewedAt=DateTime.UtcNow.ToString("o");store.SaveDraft(currentDraft);OrderExporter.SaveSales(store,currentDraft,d.FileName);Detail("已下载",d.FileName,null,ProductInformation,"商品信息表");
   });export.IsEnabled=preview.SalesReady;export.Background=green;export.Foreground=System.Windows.Media.Brushes.White;actions.Children.Add(export);actions.Children.Add(Btn("商品信息表",ProductInformation));actions.Children.Add(Btn("四表下载",DownloadHub));
   actions.Children.Add(Btn("准备度昂两表",()=>PreviewDoonImport(new[]{currentDraft})));
   actions.Children.Add(DoonImportButton(()=>new[]{currentDraft}));
   AccountSelector(Orders);
   var s=currentDraft.Settings;var cards=new WrapPanel();content.Children.Add(cards);var customers=preview.Lines.Select(l=>l.Input.Customer).Distinct().ToList();var bills=preview.Lines.Select(l=>l.BillNo).Distinct().ToList();var units=preview.Lines.Select(l=>l.Unit).Distinct().ToList();bool quantities=preview.Lines.Count>0&&preview.Lines.All(l=>PriceParser.Number(l.Input.Quantity)>0&&l.LossIssues.Count==0);bool amounts=quantities&&preview.Lines.All(l=>PriceParser.Number(l.SourcePrice).HasValue&&!l.SalesErrors.Any(e=>new[]{"价格","单价","币种","计算范围"}.Any(e.Contains)))&&!preview.Errors.Any(e=>new[]{"汇率","折算","币别","币种"}.Any(e.Contains));
   OrderMetric(cards,"客户",customers.Count==1?(string.IsNullOrWhiteSpace(customers[0])?"待核对":customers[0]):customers.Count+" 个客户",100);OrderMetric(cards,"订单",bills.Count==1?(string.IsNullOrWhiteSpace(bills[0])?"待核对":bills[0]):bills.Count+" 张订单",195);OrderMetric(cards,"导出数量",quantities?(units.Count==1?preview.Lines.Sum(l=>l.Qty).ToString("#,##0.######")+" "+units[0]:"分单位查看"):"待补齐",110);OrderMetric(cards,"金额",amounts?preview.Lines.Sum(l=>l.Amount).ToString("#,##0.00")+" "+s.Currency:"待补齐",190);OrderMetric(cards,"交期",DeliverySummary(preview),150);
   OrderMetric(cards,"原单 / 损耗",preview.Lines.Sum(l=>l.OriginalQty).ToString("#,##0.######")+" / +"+preview.Lines.Sum(l=>l.LossQty).ToString("#,##0"),150);
   var meta=new WrapPanel();meta.Children.Add(CompactText("业务员："+(s.Salesperson==""?"未选":s.Salesperson)+"    单据日期："+s.BillDate));meta.Children.Add(Btn("修改参数",()=>EditOrderSettings(ctx)));
   if(currentDraft.Account=="doon"){
    meta.Children.Add(QuantityCheckBox("添加损耗",d=>d.AddLoss,(d,value)=>d.AddLoss=value));
    meta.Children.Add(QuantityCheckBox("样办单补至 5 副",d=>d.SampleToFive,(d,value)=>d.SampleToFive=value));
   }
   content.Children.Add(meta);
   var issues=OrderIssues(preview);
   if(customerNeedsRefill)issues.Insert(0,"客户编号冲突");
   int badLines=preview.Lines.Count(l=>l.SalesErrors.Count>0);
   if(issues.Count>0||badLines>0){
    string text=string.Join("；",issues.Take(2));
    if(issues.Count>2)text+="；另有"+(issues.Count-2)+"项";
    if(badLines>0)text+=(text==""?"":"；")+badLines+"行明细待处理";
    var draft=currentDraft;
    bool needsSalesperson=string.IsNullOrWhiteSpace(s.Salesperson)||(ctx.SalesTemplate!=null&&!ctx.SalesTemplate.Allowed("empid.name",s.Salesperson));
    if(needsSalesperson){
     var names=ctx.SalesTemplate==null?new List<string>():ctx.SalesTemplate.Options("empid.name");
     Action<string> select=name=>SaveOrderSalesperson(draft,name,false,Orders);
     OrderNotice("待处理："+text,true,()=>SelectSalesperson(draft,names,select),"其他业务员",SalespersonShortcuts(names,select));
    }else{
     OrderNotice("待处理："+text,true,()=>Detail("待处理问题",string.Join("\n",issues.Concat(preview.Lines.Where(l=>l.SalesErrors.Count>0)
      .Select(l=>l.Input.Color+"："+string.Join("；",l.SalesErrors)))),null));
    }
   }

   int pendingProducts=preview.Lines.Count(l=>l.MaterialIssues.Count>0);if(pendingProducts>0)OrderNotice("商品资料待补："+pendingProducts+" 行",false,ProductInformation,"商品信息表");
   Table(preview.Lines.Select(OrderGridMap).ToList(),row=>OrderLineDetail(preview.Lines.Single(l=>l.Input.Id==row["__id"]),ctx),OrderColumns(preview),new Dictionary<string,double>{{"色号",55},{"商品编码",320},{"组合商品名称",190},{"原单数量",75},{"损耗数量",70},{"导出交期",110},{"数量",65},{"单位",50},{"导出单价",85},{"导出金额",105},{"核对状态",75}},true);
   var extra=new StackPanel();extra.Children.Add(CompactText("文件："+currentDraft.File+"    草稿 v"+currentDraft.Version));extra.Children.Add(CompactText(MoneyDescription(s)+"    税率 "+s.Tax+"%    PCS → "+s.PcsUnit));extra.Children.Add(CompactText("交期：原单与单据日期 + 105天取较早日期"));extra.Children.Add(CompactText("业务类型："+s.BusinessType+"    默认仓库："+s.Warehouse));var tools=new WrapPanel();tools.Children.Add(Btn("模板设置",TemplateSettings));if(!customerNeedsRefill)tools.Children.Add(Btn("从原件补齐字段",RefillOrderFromSource));tools.Children.Add(Btn("损耗标准",()=>{var standard=store.OrderLossStandard();var save=new SaveFileDialog{Title="保存内置损耗标准",Filter="Excel (*.xlsx)|*.xlsx",FileName=standard.File};if(save.ShowDialog()==true)AccountDownloads.Write(save.FileName,File.ReadAllBytes(Path.Combine(store.DirectoryPath,"rules-source",standard.Hash+".xlsx")));}));extra.Children.Add(tools);content.Children.Add(new Expander{Header="参数与来源",Content=extra,Margin=new Thickness(0,10,0,0)});
  }
  void RefillOrderFromSource(){
   var updated=PriceParser.Json.Deserialize<OrderDraft>(PriceParser.Json.Serialize(currentDraft));
   string path=Path.Combine(store.DirectoryPath,"originals",updated.SourceHash+".xlsx");
   var parsed=PriceParser.Parse(File.ReadAllBytes(path),updated.File);
   if(OrderFlow.FillMissingSourceFields(updated,parsed,store.CodingRules())>0){store.SaveDraft(updated);currentDraft=updated;}
   Orders();
  }
  CheckBox QuantityCheckBox(string label,Func<OrderDraft,bool> read,Action<OrderDraft,bool> set){
   var check=new CheckBox{Content=label,IsChecked=read(currentDraft),VerticalAlignment=VerticalAlignment.Center,Padding=new Thickness(5,0,0,0),Margin=new Thickness(8,4,8,4)};
   check.Click+=(sender,args)=>{
    try{
     var updated=PriceParser.Json.Deserialize<OrderDraft>(PriceParser.Json.Serialize(currentDraft));
     set(updated,check.IsChecked==true);
     updated.ReviewHash=updated.ReviewedAt=updated.ReviewedBy="";
     updated.ProductReviewHash=updated.ProductReviewedAt=updated.ProductReviewedBy="";
     // Check the selected rule set before persisting an enabled state.
     if(OrderLoss.NeedsStandard(updated))store.OrderLossStandard();
     store.SaveDraft(updated);
     currentDraft=updated;
     Orders();
    }catch(Exception ex){
     check.IsChecked=read(currentDraft);
     MessageBox.Show(this,ex.Message,"无法更新数量设置",MessageBoxButton.OK,MessageBoxImage.Warning);
    }
   };
   return check;
  }
  static Dictionary<string,string> OrderMap(ResolvedLine l){return new Dictionary<string,string>{{"导出单号",l.BillNo},{"客户",l.Input.Customer},{"原单业务员",l.Input.Source.Salesperson??""},{"度昂二维码",l.Input.Source.BrCode??""},{"客户PO",l.Input.Po},{"图纸",l.Input.Drawing},{"款号",l.Input.Model},{"色号",l.Input.Color},{"成品类别",l.Category},{"镜架材质",l.Frame},{"原单基材",l.Input.Source.BaseMaterial??l.Input.Source.Category??""},{"镜片描述",l.Input.Lens},{"中间段",l.Middle},{"商品编码",l.Code},{"组合商品名称",l.Name},{"金蝶原名称",l.OriginalName},{"物料状态",l.IsNew?"待新建":"现有/待核查"},{"商品类别编码",l.ProductClass},{"原单要求交期",l.Input.Source.RequestedDelivery??""},{"本行要求交期",l.Input.RequestedDelivery??""},{"导出交期",l.DeliveryDate},{"105天截止日",l.DeliveryLimit},{"交期依据",l.DeliveryBasis},{"原单数量",PriceParser.Num(l.OriginalQty)},{"损耗数量",PriceParser.Num(l.LossQty)},{"损耗依据",l.LossEvidence},{"数量",PriceParser.Num(l.Qty)},{"单位",l.Unit},{"原币种",l.Currency},{"原币单价",l.SourcePrice},{"导出单价",l.Price.ToString("0.0000",System.Globalization.CultureInfo.InvariantCulture)},{"导出金额",l.Amount.ToString("0.00",System.Globalization.CultureInfo.InvariantCulture)},{"赠品",l.Input.Gift},{"核对状态",l.Errors.Count==0?"可确认":string.Join("；",l.Errors)},{"价格依据",l.PriceEvidence},{"物料依据",l.MaterialEvidence},{"人工依据",l.Input.Note},{"来源表",l.Input.Source.Sheet},{"来源行",l.Input.Source.Row.ToString()},{"__id",l.Input.Id}};}
  WrapPanel OrderToolbar(){
   var toolbar=new WrapPanel();
   var import=Btn("导入订单",UploadOrder);
   import.ToolTip="可选择或拖入一个或多个订单 Excel";
   toolbar.Children.Add(import);
   toolbar.Children.Add(Btn("订单模板",()=>{
    var save=new SaveFileDialog{Title="保存销售订单模板",Filter="Excel (*.xlsx)|*.xlsx",FileName="销售订单模板.xlsx"};
    if(save.ShowDialog()==true)CustomerOrderTemplate.Save(save.FileName);
   }));
   toolbar.Children.Add(Btn("草稿",DraftLibrary));
   toolbar.Children.Add(Btn("导出记录",ExportLibrary));
   return toolbar;
  }
  void UploadOrder(){
   var picker=new OpenFileDialog{Title="选择订单 Excel",Filter="Excel 工作簿 (*.xlsx)|*.xlsx",Multiselect=true};
   if(picker.ShowDialog(this)==true)ImportSelectedOrders(picker.FileNames);
  }
  static string[] DroppedOrderWorkbooks(IDataObject data){
   var files=data.GetData(DataFormats.FileDrop,false) as string[];
   return (files??new string[0]).Where(file=>file!=null&&file.EndsWith(".xlsx",StringComparison.OrdinalIgnoreCase))
    .Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
  }
  void OrderFileDragOver(object sender,DragEventArgs args){
   if(!args.Data.GetDataPresent(DataFormats.FileDrop,false))return;
   args.Effects=DroppedOrderWorkbooks(args.Data).Length>0&&(args.AllowedEffects&DragDropEffects.Copy)!=0?DragDropEffects.Copy:DragDropEffects.None;
   args.Handled=true;
  }
  void OrderFileDrop(object sender,DragEventArgs args){
   if(!args.Data.GetDataPresent(DataFormats.FileDrop,false))return;
   var files=DroppedOrderWorkbooks(args.Data);
   args.Handled=true;
   args.Effects=files.Length>0&&(args.AllowedEffects&DragDropEffects.Copy)!=0?DragDropEffects.Copy:DragDropEffects.None;
   if(args.Effects==DragDropEffects.None)return;
   try{ImportSelectedOrders(files);}
   catch(Exception ex){MessageBox.Show(this,ex.Message,"导入订单",MessageBoxButton.OK,MessageBoxImage.Warning);}
  }
  void ImportSelectedOrders(string[] files){
   if(files.Length==1)ImportSingleOrder(files[0]);
   else if(files.Length>1)ImportOrderFiles(files);
  }
  void ImportSingleOrder(string file){
   var parsed=PriceParser.Parse(file);
   var groups=parsed.Rows.GroupBy(p=>p.Sheet).ToList();
   if(groups.Count==0)throw new InvalidDataException("未识别到订单明细，请核对图纸号和色号表头。");
   var chosen=groups.Count==1?new List<string>{groups[0].Key}:ChooseSingleOrderSheets(parsed,groups);
   if(chosen==null)return;
   var draft=OrderFlow.Create(parsed,chosen,store.CodingRules());
   store.ArchiveOrder(parsed);store.SaveDraft(draft);currentDraft=draft;Orders();
  }
  List<string> ChooseSingleOrderSheets(ParsedFile parsed,List<IGrouping<string,PriceRow>> groups){
   var chosen=new List<string>();
   var win=new Window{Title="选择本次订单工作表",Owner=this,Width=670,Height=560,WindowStartupLocation=WindowStartupLocation.CenterOwner};var dock=new DockPanel{Margin=new Thickness(20)};var panel=new StackPanel();var checks=new List<CheckBox>();panel.Children.Add(Label("同一订单不同版本请只选一张。未勾选的工作表不会进入草稿。"));foreach(var g in groups){var cb=new CheckBox{Content=g.Key+" · "+g.Count()+" 行 · "+string.Join("、",g.Select(p=>p.Pi).Distinct()),Tag=g.Key,Margin=new Thickness(0,8,0,8)};checks.Add(cb);panel.Children.Add(cb);}panel.Children.Add(Label(string.Join("\n",parsed.Skipped)));
   var buttons=new WrapPanel();DockPanel.SetDock(buttons,Dock.Bottom);dock.Children.Add(buttons);buttons.Children.Add(Btn("建立草稿",()=>{chosen=checks.Where(c=>c.IsChecked==true).Select(c=>(string)c.Tag).ToList();if(chosen.Count==0)throw new InvalidOperationException("请至少选择一张明细表。");win.DialogResult=true;}));var cancel=Btn("取消",()=>win.Close());cancel.IsCancel=true;buttons.Children.Add(cancel);dock.Children.Add(new ScrollViewer{Content=panel,VerticalScrollBarVisibility=ScrollBarVisibility.Auto});win.Content=dock;
   return win.ShowDialog()==true?chosen:null;
  }
  void InvalidateAndSave(){currentDraft.ReviewHash="";currentDraft.ReviewedAt="";currentDraft.ReviewedBy="";store.SaveDraft(currentDraft);Orders();}
  void DraftLibrary(){Heading("已保存订单草稿","打开查看不会保存或更改草稿；每次编辑保留独立版本。");var drafts=store.Drafts();content.Children.Add(Btn("返回订单",OpenOrderWorkspace));Table(drafts.Select(d=>new Dictionary<string,string>{{"文件",d.File},{"版本",d.Version.ToString()},{"行数",d.Lines.Count.ToString()},{"已确认时间",d.ReviewedAt},{"原件哈希",d.SourceHash},{"__id",d.Id}}).ToList(),r=>{currentDraft=drafts.Single(d=>d.Id==r["__id"]);Orders();});}
  void ExportLibrary(){Heading("金蝶导出记录","记录文件哈希与核对指纹；导出成功不代表金蝶导入成功。");content.Children.Add(Btn("返回订单",OpenOrderWorkspace));Table(store.ExportHistory(),r=>Detail("导出详情",string.Join("\n\n",r.Select(p=>p.Key+"："+p.Value)),null));}
  void TemplateSettings(){Heading("金蝶导入模板","两个账套的销售订单及商品模板已内置；使用原版前三行及字典，不导出示例数据。");foreach(string account in new[]{"doon","moni"})foreach(string kind in new[]{"sales","material"}){string type=kind,acct=account;var info=store.CurrentTemplate(type,acct);content.Children.Add(Label(AccountFlow.Name(acct)+" · "+(type=="sales"?"销售订单":"商品新建")+"："+(info==null?"未设置":info.File+"\n"+info.Hash)));content.Children.Add(Btn("更新"+AccountFlow.Name(acct)+(type=="sales"?"销售订单":"商品")+"模板",()=>{string path=Pick("选择金蝶原版模板");if(path!=null){store.InstallTemplate(path,type,acct);TemplateSettings();}}));}content.Children.Add(Btn("返回订单",Orders));}
  // Modal editing uses a detached copy. Cancel/close never writes a business draft.
  bool EditFields(string title,object target,IEnumerable<string[]> fields,Dictionary<string,List<string>> options){var win=new Window{Title=title,Owner=this,Width=720,Height=690,WindowStartupLocation=WindowStartupLocation.CenterOwner};var dock=new DockPanel{Margin=new Thickness(22)};var form=new StackPanel();var readers=new Dictionary<string,Func<string>>();foreach(var pair in fields){string key=pair[0];form.Children.Add(Label(pair[1]));string value=(string)target.GetType().GetField(key).GetValue(target);List<string> values;if(options.TryGetValue(key,out values)){var cb=new ComboBox{IsEditable=true,ItemsSource=values,Text=value,MinHeight=30};form.Children.Add(cb);readers[key]=()=>cb.Text.Trim();}else{var box=new TextBox{Text=value,MinHeight=30,TextWrapping=TextWrapping.Wrap,AcceptsReturn=key=="Note",MaxHeight=140};form.Children.Add(box);readers[key]=()=>box.Text.Trim();}}
   var buttons=new WrapPanel();DockPanel.SetDock(buttons,Dock.Bottom);dock.Children.Add(buttons);buttons.Children.Add(Btn("保存草稿修改",()=>{foreach(var r in readers)target.GetType().GetField(r.Key).SetValue(target,r.Value());win.DialogResult=true;}));var cancel=Btn("取消",()=>win.Close());cancel.IsCancel=true;buttons.Children.Add(cancel);dock.Children.Add(new ScrollViewer{Content=form,VerticalScrollBarVisibility=ScrollBarVisibility.Auto});win.Content=dock;return win.ShowDialog()==true;}
  void EditOrderSettings(OrderContext ctx){var copy=PriceParser.Json.Deserialize<OrderSettings>(PriceParser.Json.Serialize(currentDraft.Settings));var options=new Dictionary<string,List<string>>{{"BusinessType",new List<string>{"赊销","现销"}}};if(ctx.SalesTemplate!=null){options["Currency"]=ctx.SalesTemplate.Options("currencyid.name");options["Salesperson"]=ctx.SalesTemplate.Options("empid.name");options["PcsUnit"]=ctx.SalesTemplate.Options("unit.name");}if(ctx.MaterialTemplate!=null)options["Warehouse"]=ctx.MaterialTemplate.Options("stockid.name");if(EditFields("导出参数",copy,new[]{new[]{"BillDate","单据日期 yyyy-MM-dd"},new[]{"Salesperson","业务员（按模板字典）"},new[]{"BusinessType","业务类型"},new[]{"Currency","导出币种（人民币换算；美金/美元直接使用美元原价）"},new[]{"Rate","美元转人民币汇率"},new[]{"Factor","美元折算系数"},new[]{"Tax","税率 %"},new[]{"PcsUnit","来源 PCS 对应金蝶单位"},new[]{"Warehouse","新建商品默认仓库"}},options)){currentDraft.Settings=copy;InvalidateAndSave();}}
  void OrderLineDetail(ResolvedLine line,OrderContext ctx){string detail=string.Join("\n\n",OrderMap(line).Where(p=>!p.Key.StartsWith("__")).Select(p=>p.Key+"："+p.Value))+"\n\n原单完整识别依据\n"+string.Join("\n",PriceMap(line.Input.Source).Select(p=>p.Key+"："+p.Value))+"\n\n物料候选\n"+string.Join("\n",line.Candidates.Select(m=>m.Code+" | "+m.Values["物料名称"]+" | "+m.Values["基本单位"]+" | "+m.File+" / "+m.Sheet+":"+m.Row))+"\n\n价格候选\n"+string.Join("\n",line.PriceCandidates.Select(p=>p.Currency+" "+p.UnitPrice+" | "+p.Status+" | "+p.File+" / "+p.Sheet+":"+p.Row+"\n"+p.Evidence));
   Detail("订单行 · "+line.Input.Drawing,detail,()=>{var save=new SaveFileDialog{Filter="Excel (*.xlsx)|*.xlsx",FileName=Path.GetFileNameWithoutExtension(line.Input.Source.File)+"-原件副本.xlsx"};if(save.ShowDialog()==true)store.CopyOriginal(line.Input.Source,save.FileName);},()=>EditOrderLine(line,ctx),"修改本行草稿");}
  void EditOrderLine(ResolvedLine line,OrderContext ctx){var copy=PriceParser.Json.Deserialize<OrderLine>(PriceParser.Json.Serialize(line.Input));var opts=new Dictionary<string,List<string>>{{"Category",ctx.Rules.Select(r=>r.Category).ToList()},{"Frame",ctx.Names.Select(n=>n.Code).ToList()},{"Lens",ctx.Lenses.Select(n=>n.Keyword).Distinct().ToList()},{"ChosenCode",line.Candidates.Select(m=>m.Code).Distinct().ToList()},{"ManualCurrency",new List<string>{"USD","CNY"}},{"Gift",new List<string>{"否","是"}}};opts["LossKind"]=new[]{""}.Concat(OrderLoss.Kinds).ToList();opts["LossSpecial"]=new[]{"","普通订单"}.Concat(store.OrderLossStandard().Specials.Keys).ToList();opts["LossBasis"]=new List<string>{"","胶料","铜针"};opts["LossPercentBasis"]=new List<string>{"","原单数量","原损耗"};if(ctx.MaterialTemplate!=null)opts["ProductClass"]=ctx.MaterialTemplate.Options("parent.number");if(ctx.SalesTemplate!=null){opts["Customer"]=ctx.SalesTemplate.Options("customerid.number");opts["Unit"]=ctx.SalesTemplate.Options("unit.name");}
   if(OrderItemCode.CustomerTemplate(copy.Source)){
    var boardOptions=OrderItemCode.FrontBoardCandidates(OrderItemCode.FrontText(copy));
    if(boardOptions.Length>1)opts["Board"]=boardOptions.ToList();
   }
   if(EditFields("修改订单行（有人工单价时必须填写依据）",copy,new[]{new[]{"BillNo","单据编号"},new[]{"Po","客户订单号"},new[]{"Customer","客户编号"},new[]{"Drawing","图纸号"},new[]{"Model","客款号"},new[]{"Color","色号"},new[]{"Category","成品类别"},new[]{"Frame","镜架材质（用于商品名称）"},new[]{"Lens","镜片描述：白片 / 强化白片 / 太阳 / sun"},new[]{"Board","板料编码（按所选成品规则使用）"},new[]{"Plating","电镀色（按所选成品规则使用）"},new[]{"ChosenCode","指定现有物料编码（留空自动匹配）"},new[]{"RequestedDelivery","要求交期（月日可不写年份，原单日期仍保留）"},new[]{"Quantity","数量"},new[]{"Unit","金蝶单位（留空按清单及参数匹配）"},new[]{"ProductClass","新建商品类别编码（留空尝试使用成品类别）"},new[]{"LossKind","损耗类型（留空按镜架材质匹配）"},new[]{"LossSpecial","特殊损耗（留空按原单完整工艺名称匹配）"},new[]{"LossBasis","特殊工艺口径"},new[]{"LossPercentBasis","特殊工艺加损比例的基数"},new[]{"ManualPrice","人工核定原币单价（留空恢复自动匹配）"},new[]{"ManualCurrency","人工单价币种"},new[]{"Gift","是否赠品"},new[]{"Note","人工核对依据 / 备注"}},opts)){copy.UseManualPrice=copy.ManualPrice!="";int index=currentDraft.Lines.IndexOf(line.Input);currentDraft.Lines[index]=copy;InvalidateAndSave();}}
 }
}
