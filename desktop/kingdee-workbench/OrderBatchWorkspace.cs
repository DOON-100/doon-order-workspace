using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Microsoft.Win32;

namespace DoonPanelPreview {
 public sealed partial class Workbench {
  sealed class BatchOrderView {
   public OrderDraft Draft;
   public List<AccountDownloadSnapshot> Snapshots;
   public string Folder;
   public bool Duplicate;
   public bool Ready {get{return !Duplicate&&Folder!=""&&Snapshots.All(s=>s.Sales.SalesReady&&s.Products.Ready);}}
  }
  readonly List<string> batchOrderIds=new List<string>();
  string batchSelectedId;
  string batchAccount="doon";

  void BatchOrders(){
   Heading("批量订单",null);
   var toolbar=new WrapPanel();
   content.Children.Add(toolbar);
   toolbar.Children.Add(Btn("批量导入",UploadBatchOrders));
   if(batchOrderIds.Count==0){content.Children.Add(Label("选择一个或多个订单 Excel。"));return;}
   var views=BatchViews();
   var selected=views.FirstOrDefault(v=>v.Draft.Id==batchSelectedId);
   if(selected==null)return;
   RenderBatchOrder(BatchOrderPanel(toolbar,views),selected);
  }

  void UploadBatchOrders(){
   var picker=new OpenFileDialog{Title="选择订单 Excel",Filter="Excel 工作簿 (*.xlsx)|*.xlsx",Multiselect=true};
   if(picker.ShowDialog(this)==true)ImportOrderFiles(picker.FileNames);
  }
  void ImportOrderFiles(IEnumerable<string> files){
   var candidates=new List<OrderImportCandidate>();
   var errors=new List<string>();
   Mouse.OverrideCursor=Cursors.Wait;
   try{
    foreach(string path in files.Distinct(StringComparer.OrdinalIgnoreCase)){
     try{
      var parsed=PriceParser.Parse(path);
      if(parsed.Rows.Count==0)throw new InvalidDataException("未识别到订单明细，请核对图纸号和色号表头。");
      candidates.AddRange(OrderBatch.Candidates(parsed));
     }catch(Exception ex){errors.Add(Path.GetFileName(path)+" · "+ex.Message);}
    }
   }finally{Mouse.OverrideCursor=null;}
   var selected=ChooseOrderVersions(candidates);
   if(selected==null)return;
   var imported=new List<OrderDraft>();
   var saved=store.Drafts();
   var rules=store.CodingRules();
   foreach(var candidate in selected){
    try{imported.Add(OrderBatch.Import(store,candidate,saved,rules));}
    catch(Exception ex){errors.Add(candidate.File.Name+" / "+candidate.Sheet+" · "+ex.Message);}
   }
   if(imported.Count>0){
    batchOrderIds.Clear();
    batchOrderIds.AddRange(imported.Select(d=>d.Id).Distinct());
    batchSelectedId=imported[0].Id;
    BatchOrders();
   }
   if(errors.Count>0)Detail("部分订单待检查",string.Join("\n\n",errors),null);
  }
  List<OrderImportCandidate> ChooseOrderVersions(IEnumerable<OrderImportCandidate> candidates){
   var groups=candidates.GroupBy(c=>c.GroupKey).Select(g=>g.GroupBy(c=>c.File.Hash+"\n"+c.Sheet).Select(c=>c.First()).ToList()).ToList();
   if(groups.All(g=>g.Count==1))return groups.Select(g=>g[0]).ToList();
   var window=new Window{Title="选择订单版本",Owner=this,Width=680,Height=500,WindowStartupLocation=WindowStartupLocation.CenterOwner,FontFamily=FontFamily,FontSize=FontSize};
   var dock=new DockPanel{Margin=new Thickness(16)};
   var actions=new WrapPanel();
   DockPanel.SetDock(actions,Dock.Bottom);dock.Children.Add(actions);
   var options=new StackPanel();
   options.Children.Add(Label("同一单号请选择一个文件或工作表。"));
   var controls=new Dictionary<string,ComboBox>();
   foreach(var group in groups.Where(g=>g.Count>1)){
    options.Children.Add(Label(group[0].Number));
    var pick=new ComboBox{MinHeight=29,Margin=new Thickness(0,0,0,6)};
    foreach(var choice in group)pick.Items.Add(new ComboBoxItem{Content=choice.File.Name+" / "+choice.Sheet+" · "+choice.RowIds.Count+" 行",Tag=choice});
    pick.Items.Add(new ComboBoxItem{Content="跳过此单"});
    controls.Add(group[0].GroupKey,pick);options.Children.Add(pick);
   }
   actions.Children.Add(Btn("导入所选订单",()=>{
    if(controls.Values.Any(p=>p.SelectedIndex<0))throw new InvalidOperationException("请为每个重复单号选择一个版本或跳过。");
    window.DialogResult=true;
   }));
   var cancel=Btn("取消",()=>window.Close());cancel.IsCancel=true;actions.Children.Add(cancel);
   dock.Children.Add(new ScrollViewer{Content=options,VerticalScrollBarVisibility=ScrollBarVisibility.Auto});window.Content=dock;
   if(window.ShowDialog()!=true)return null;
   return groups.Select(g=>g.Count==1?g[0]:(OrderImportCandidate)((ComboBoxItem)controls[g[0].GroupKey].SelectedItem).Tag).Where(c=>c!=null).ToList();
  }
  List<BatchOrderView> BatchViews(){
   var drafts=store.Drafts().Where(d=>batchOrderIds.Contains(d.Id)).ToDictionary(d=>d.Id);
   var contexts=new Dictionary<string,OrderContext>();
   var views=batchOrderIds.Where(drafts.ContainsKey).Select(id=>new BatchOrderView{
    Draft=drafts[id],Folder=OrderBatch.Folder(drafts[id]),Snapshots=CaptureBatchOrder(drafts[id],contexts)
   }).ToList();
   foreach(var group in views.Where(v=>v.Folder!="").GroupBy(v=>v.Folder,StringComparer.OrdinalIgnoreCase).Where(g=>g.Count()>1))
    foreach(var view in group)view.Duplicate=true;
   return views;
  }
  List<AccountDownloadSnapshot> CaptureBatchOrder(OrderDraft draft,Dictionary<string,OrderContext> contexts=null){
   return new[]{"doon","moni"}.Select(account=>AccountDownloads.Snapshot(store,draft,account,contexts)).ToList();
  }
  StackPanel BatchOrderPanel(Panel toolbar,IList<BatchOrderView> orders){
   var ready=orders.Where(o=>o.Ready).ToList();
   var download=Btn("批量下载 ("+ready.Count+" 单)",()=>DownloadBatch(ready));
   download.IsEnabled=ready.Count>0;toolbar.Children.Add(download);
   toolbar.Children.Add(CompactText(orders.Count+" 单 · "+(orders.Count-ready.Count)+" 单待补齐"));
   var grid=new Grid{Margin=new Thickness(0,7,0,0),MinWidth=0};
   grid.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(146)});
   grid.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(1,GridUnitType.Star)});
   var list=new StackPanel();
   list.Children.Add(new TextBlock{Text="订单列表",FontWeight=FontWeights.SemiBold,Foreground=green,Margin=new Thickness(7,7,0,4)});
   foreach(var order in orders){
    string number=OrderBatch.Number(order.Draft);
    if(number=="")number="单号待补齐";
    string state=order.Duplicate?"单号重复":order.Ready?"可下载":"待补齐";
    string customer=string.Join("、",order.Draft.Lines.Select(l=>l.Customer).Where(v=>!string.IsNullOrWhiteSpace(v)).Distinct());
    var button=Btn(number,()=>{batchSelectedId=order.Draft.Id;BatchOrders();});
    var row=new StackPanel();
    row.Children.Add(new TextBlock{Text=number,TextWrapping=TextWrapping.Wrap,FontWeight=FontWeights.SemiBold});
    row.Children.Add(new TextBlock{Text=(customer==""?"客户待补齐":customer)+" · "+state,TextWrapping=TextWrapping.Wrap,FontSize=12,Foreground=order.Ready?green:Brushes.DarkGoldenrod});
    button.Content=row;button.ToolTip=order.Draft.File;
    AutomationProperties.SetName(button,number+" "+state);
    button.Margin=new Thickness(4,2,4,2);button.Padding=new Thickness(5);button.HorizontalContentAlignment=HorizontalAlignment.Left;
    if(order.Draft.Id==batchSelectedId)button.Background=new SolidColorBrush(Color.FromRgb(220,238,248));
    list.Children.Add(button);
   }
   var left=new Border{BorderBrush=Brushes.LightGray,BorderThickness=new Thickness(1),Background=Brushes.White,
    Margin=new Thickness(0,0,9,0),VerticalAlignment=VerticalAlignment.Top,
    Child=new ScrollViewer{Content=list,MaxHeight=490,VerticalScrollBarVisibility=ScrollBarVisibility.Auto}};
   grid.Children.Add(left);
   var right=new StackPanel{MinWidth=0};
   Grid.SetColumn(right,1);grid.Children.Add(right);content.Children.Add(grid);
   return right;
  }
  void RenderBatchOrder(Panel right,BatchOrderView order){
   var snapshot=order.Snapshots.Single(s=>s.Draft.Account==batchAccount);
   var preview=snapshot.Sales;
   string number=OrderBatch.Number(order.Draft);
   var title=Label(number==""?"单号待补齐":number,23);
   title.Foreground=green;
   title.FontWeight=FontWeights.SemiBold;
   right.Children.Add(title);
   var actions=new WrapPanel();
   right.Children.Add(actions);
   var account=new ComboBox{ItemsSource=new[]{"度昂账套","魔你账套"},SelectedIndex=batchAccount=="moni"?1:0,Width=102,MinHeight=29,Margin=new Thickness(0,5,8,5)};
   account.SelectionChanged+=(s,e)=>{batchAccount=account.SelectedIndex==1?"moni":"doon";BatchOrders();};
   actions.Children.Add(account);
   actions.Children.Add(Btn("编辑本单",()=>OpenBatchOrder(order)));
   actions.Children.Add(Btn("预览四表",()=>PreviewOrderTables(order)));
   var save=Btn("下载本单四表",()=>DownloadBatchOrder(order,order.Snapshots,"both",this));
   save.IsEnabled=order.Snapshots.All(s=>s.Ready("sales")&&s.Ready("material"));
   actions.Children.Add(save);

   var cards=new WrapPanel();
   right.Children.Add(cards);
   string customer=string.Join("、",preview.Lines.Select(l=>l.Input.Customer).Where(c=>!string.IsNullOrWhiteSpace(c)).Distinct());
   OrderMetric(cards,"客户",customer==""?"待核对":customer,98);
   OrderMetric(cards,"交期",DeliverySummary(preview),152);
   OrderMetric(cards,"原单 / 损耗",preview.Lines.Sum(l=>l.OriginalQty).ToString("0.######")+" / +"+preview.Lines.Sum(l=>l.LossQty).ToString("0"),132);
   var units=preview.Lines.Select(l=>l.Unit).Distinct().ToList();
   bool hasQuantities=preview.Lines.Count>0&&preview.Lines.All(l=>l.OriginalQty>0&&l.LossIssues.Count==0);
   string quantity=hasQuantities?(units.Count==1?preview.Lines.Sum(l=>l.Qty).ToString("0.######")+" "+units[0]:"分单位查看"):"待补齐";
   OrderMetric(cards,"导出数量",quantity,114);
   string currency=snapshot.Draft.Settings.Currency;
   decimal? total=OrderBatch.TotalAmount(preview,currency);
   OrderMetric(cards,"金额",total.HasValue?total.Value.ToString("#,##0.00")+" "+currency:"待补齐",200);
   var issues=order.Snapshots.SelectMany(s=>s.Issues("sales").Concat(s.Issues("material"))).Distinct().ToList();
   bool needsSalesperson=order.Snapshots.Any(s=>s.Context.SalesTemplate!=null&&!s.Context.SalesTemplate.Allowed("empid.name",s.Draft.Settings.Salesperson));
   if(needsSalesperson)issues.RemoveAll(issue=>issue.Contains("业务员"));
   if(order.Duplicate)issues.Insert(0,"单号重复");
   else if(order.Folder=="")issues.Insert(0,"请核对订单号");
   if(needsSalesperson||issues.Count>0){
    var strip=new WrapPanel{Background=new SolidColorBrush(Color.FromRgb(255,239,237)),Margin=new Thickness(0,4,0,3)};
    var visible=needsSalesperson?new[]{"业务员待核对"}.Concat(issues).Take(2):issues.Take(2);
    var message=CompactText(string.Join("；",visible));
    message.Foreground=Brushes.Firebrick;
    message.Margin=new Thickness(8,4,8,4);
    strip.Children.Add(message);
    if(needsSalesperson)strip.Children.Add(Btn("选择业务员",()=>SelectBatchSalesperson(order)));
    if(issues.Count>0)strip.Children.Add(Btn("查看问题",()=>Detail("待处理问题",string.Join("\n",issues),null,()=>OpenBatchOrder(order),"编辑本单")));
    right.Children.Add(strip);
   }
   Table(preview.Lines.Select(OrderGridMap).ToList(),row=>{
    var line=preview.Lines.Single(l=>l.Input.Id==row["__id"]);
    Detail("订单行 · "+line.Input.Drawing,string.Join("\n",OrderMap(line).Where(p=>p.Key!="__id").Select(p=>p.Key+"　"+p.Value)),null,()=>OpenBatchOrder(order),"编辑本单");
   },OrderColumns(preview),new Dictionary<string,double>{{"色号",43},{"商品编码",200},{"组合商品名称",127},{"原单数量",66},{"损耗数量",66},{"导出交期",100},{"数量",50},{"单位",44},{"导出单价",76},{"导出金额",78},{"核对状态",69}},true,right);
  }
  void SelectBatchSalesperson(BatchOrderView order){
   var names=OrderBatch.SalespersonOptions(store.CurrentTemplate("sales","doon"),store.CurrentTemplate("sales","moni"));
   if(names.Count==0)throw new InvalidOperationException("请在模板设置中核对两套销售订单模板的业务员名单。");
   var window=new Window{Title="选择业务员",Owner=this,Width=374,SizeToContent=SizeToContent.Height,ResizeMode=ResizeMode.NoResize,
    WindowStartupLocation=WindowStartupLocation.CenterOwner,FontFamily=FontFamily,FontSize=FontSize,Background=Background};
   var panel=new StackPanel{Margin=new Thickness(18,12,18,8)};
   panel.Children.Add(Label(OrderBatch.Number(order.Draft)));
   var select=new ComboBox{ItemsSource=names,MinHeight=30,MaxDropDownHeight=290,IsTextSearchEnabled=true};
   AutomationProperties.SetName(select,"业务员");
   panel.Children.Add(select);
   var actions=new WrapPanel{HorizontalAlignment=HorizontalAlignment.Right,Margin=new Thickness(0,8,0,0)};
   var save=Btn("确定",()=>window.DialogResult=true);
   save.IsDefault=true;save.IsEnabled=false;
   select.SelectionChanged+=(s,e)=>save.IsEnabled=select.SelectedIndex>=0;
   var cancel=Btn("取消",()=>window.Close());cancel.IsCancel=true;
   actions.Children.Add(save);actions.Children.Add(cancel);panel.Children.Add(actions);
   window.Content=panel;
   window.Loaded+=(s,e)=>select.Focus();
   if(window.ShowDialog()!=true)return;
   var updated=OrderBatch.WithSalesperson(order.Draft,(string)select.SelectedItem,store.CurrentTemplate("sales","doon"),store.CurrentTemplate("sales","moni"));
   store.SaveDraft(updated);
   if(currentDraft!=null&&currentDraft.Id==updated.Id&&currentDraft.Version==order.Draft.Version)
    currentDraft=AccountFlow.For(updated,currentDraft.Account);
   BatchOrders();
  }
  void OpenBatchOrder(BatchOrderView order){
   currentDraft=store.Drafts().Single(d=>d.Id==order.Draft.Id);
   AccountFlow.Switch(currentDraft,batchAccount);
   Orders();
  }
  void ExportBatchFile(string path,IList<BatchOrderView> orders,bool nested,string kind,IList<AccountDownloadSnapshot> individual=null){
   var contexts=new Dictionary<string,OrderContext>();
   var prepared=orders.Select(v=>AccountDownloads.Prepare(store,v.Draft,individual??v.Snapshots,kind,contexts)).ToList();
   byte[] bytes=nested?AccountDownloads.PackBatch(prepared):kind=="both"?AccountDownloads.Pack(prepared.Single().Files):prepared.Single().Files.Values.Single();
   store.SaveBatchExport(prepared,kind,path,bytes);
   if(currentDraft!=null){
    var updated=prepared.Select(p=>p.Draft).FirstOrDefault(d=>d.Id==currentDraft.Id&&d.Version==currentDraft.Version+1);
    if(updated!=null)currentDraft=AccountFlow.For(updated,currentDraft.Account);
   }
  }
  bool DownloadBatchOrder(BatchOrderView order,IList<AccountDownloadSnapshot> snapshots,string kind,Window owner){
   bool pack=kind=="both";
   string name=order.Folder==""?"金蝶":order.Folder;
   var dialog=new SaveFileDialog{Title=pack?"保存本单四表":"保存金蝶表",Filter=pack?"ZIP 压缩包 (*.zip)|*.zip":"Excel 工作簿 (*.xlsx)|*.xlsx",
    FileName=pack?name+"-四表.zip":name+"-"+AccountDownloads.FileName(snapshots[0].Draft.Account,kind)};
   if(dialog.ShowDialog(owner)!=true)return false;
   ExportBatchFile(dialog.FileName,new[]{order},false,kind,snapshots);
   if(owner==this)BatchOrders();
   MessageBox.Show(owner,dialog.FileName,"已下载",MessageBoxButton.OK,MessageBoxImage.Information);
   return true;
  }
  void DownloadBatch(IList<BatchOrderView> ready){
   var dialog=new SaveFileDialog{Title="保存批量金蝶四表",Filter="ZIP 压缩包 (*.zip)|*.zip",FileName="金蝶订单-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".zip"};
   if(dialog.ShowDialog(this)!=true)return;
   ExportBatchFile(dialog.FileName,ready,true,"both");
   BatchOrders();
   MessageBox.Show(this,dialog.FileName,"已下载 "+ready.Count+" 单 · "+(ready.Count*4)+" 张表",MessageBoxButton.OK,MessageBoxImage.Information);
  }
 }
}
