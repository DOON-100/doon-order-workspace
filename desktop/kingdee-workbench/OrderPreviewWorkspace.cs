using System;
using System.Globalization;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Media;

namespace DoonPanelPreview {
 public sealed partial class Workbench {
  void PreviewOrderTables(BatchOrderView order){
   var window=new Window{
    Title="预览金蝶表 · "+OrderBatch.Number(order.Draft),Owner=this,
    Width=Math.Min(1160,SystemParameters.WorkArea.Width-35),
    Height=Math.Min(635,SystemParameters.WorkArea.Height-35),MinWidth=560,MinHeight=340,
    WindowStartupLocation=WindowStartupLocation.CenterOwner,FontFamily=FontFamily,FontSize=13,Background=Background
   };
   var root=new DockPanel{Margin=new Thickness(12)};
   var footer=new WrapPanel{HorizontalAlignment=HorizontalAlignment.Right};
   DockPanel.SetDock(footer,Dock.Bottom);
   root.Children.Add(footer);
   var close=Btn("关闭预览",()=>window.Close());
   close.IsCancel=true;footer.Children.Add(close);
   var tabs=new TabControl();
   bool downloaded=false;
   foreach(var snapshot in order.Snapshots)foreach(string kind in new[]{"sales","material"}){
    var panel=new DockPanel{Margin=new Thickness(8)};
    var actions=new WrapPanel();
    DockPanel.SetDock(actions,Dock.Bottom);
    panel.Children.Add(actions);
    var save=Btn("下载当前表",()=>{
     try{
      if(DownloadBatchOrder(order,new[]{snapshot},kind,window)){
       downloaded=true;
       order.Draft=store.Drafts().Single(d=>d.Id==order.Draft.Id);
      }
     }catch(Exception ex){MessageBox.Show(window,ex.Message,"操作未完成",MessageBoxButton.OK,MessageBoxImage.Warning);}
    });
    save.IsEnabled=snapshot.Ready(kind);
    actions.Children.Add(save);
    var template=snapshot.Template(kind);
    if(template==null)panel.Children.Add(Label("请先在模板设置安装金蝶模板。"));
    else{
     var sheet=XlsxSource.Read(store.TemplateBytes(template)).Single(s=>s.Name==template.Sheet);
     var rows=snapshot.Rows(kind);
     var headers=new StackPanel();
     DockPanel.SetDock(headers,Dock.Top);
     panel.Children.Add(headers);
     var issues=snapshot.Issues(kind).ToList();
     var description=CompactText(rows.Count+" 行 · "+sheet.Name);
     if(issues.Count>0){
      description.Text+=" · "+string.Join("；",issues.Take(2));
      description.ToolTip=string.Join("\n",issues);
     }
     headers.Children.Add(description);
     int columns=kind=="sales"?KingdeeTemplate.SalesKeys.Length:KingdeeTemplate.MaterialKeys.Length;
     for(int row=1;row<=2;row++){
      string text=string.Join("    ",Enumerable.Range(1,columns).Select(c=>sheet.Get(row,c).Value).Where(v=>v!="").Distinct());
      if(text!="")headers.Children.Add(CompactText(text,12));
     }
     panel.Children.Add(SheetPreviewGrid(sheet,rows,kind));
    }
    tabs.Items.Add(new TabItem{Header=AccountFlow.Name(snapshot.Draft.Account)+(kind=="sales"?" · 销售订单":" · 商品信息表"),Content=panel});
   }
   root.Children.Add(tabs);window.Content=root;
   window.ShowDialog();
   if(downloaded)BatchOrders();
  }
  DataGrid SheetPreviewGrid(SourceSheet sheet,List<object[]> rows,string kind){
   var grid=new DataGrid{AutoGenerateColumns=false,IsReadOnly=true,CanUserAddRows=false,CanUserDeleteRows=false,
    CanUserSortColumns=false,MinWidth=0,HeadersVisibility=DataGridHeadersVisibility.All,RowHeaderWidth=35,
    RowHeight=double.NaN,MinRowHeight=27,ColumnHeaderHeight=60,FrozenColumnCount=1,Background=Brushes.White};
   ScrollViewer.SetHorizontalScrollBarVisibility(grid,ScrollBarVisibility.Visible);
   ScrollViewer.SetVerticalScrollBarVisibility(grid,ScrollBarVisibility.Auto);
   grid.LoadingRow+=(sender,args)=>args.Row.Header=(args.Row.GetIndex()+4).ToString(CultureInfo.InvariantCulture);
   bool sales=kind=="sales";
   int width=sales?KingdeeTemplate.SalesKeys.Length:KingdeeTemplate.MaterialKeys.Length;
   var salesWidths=new[]{144,92,92,96,81,63,78,205,60,66,94,77,77,106,144};
   var style=new Style(typeof(TextBlock));
   style.Setters.Add(new Setter(TextBlock.TextWrappingProperty,TextWrapping.Wrap));
   style.Setters.Add(new Setter(FrameworkElement.MarginProperty,new Thickness(3,3,3,3)));
   for(int i=0;i<width;i++){
    double size=sales?salesWidths[i]:i<2?205:122;
    string label=sheet.Get(3,i+1).Value;
    var column=new DataGridTextColumn{Header=new TextBlock{Text=label,ToolTip=label,MaxWidth=size-10,TextWrapping=TextWrapping.Wrap},Binding=new Binding("["+i+"]"),ElementStyle=style,Width=size};
    grid.Columns.Add(column);
   }
   grid.ItemsSource=rows.Select(row=>row.Select((value,index)=>{
    if(value==null)return "";
    if(value is decimal){
     decimal number=(decimal)value;
     return sales&&index==10?number.ToString("0.0000",CultureInfo.InvariantCulture):PriceParser.Num(number);
    }
    return Convert.ToString(value,CultureInfo.InvariantCulture);
   }).ToArray()).ToList();
   return grid;
  }
 }
}
