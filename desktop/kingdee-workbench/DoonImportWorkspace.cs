using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;

namespace DoonPanelPreview {
 public sealed partial class Workbench {
  Button DoonImportButton(Func<IList<OrderDraft>> orders){
   var button=Btn("一键导入金蝶",()=>PreviewDoonImport(orders(),true));
   button.ToolTip="度昂账套 · 本地预检";
   return button;
  }
  void PreviewDoonImport(IList<OrderDraft> orders,bool preflight=false){
   var prepared=DoonImportTables.Prepare(store,orders);
   // Generate and read back both XLSX files before reporting that preflight passed.
   var workbooks=preflight?prepared.BuildWorkbooks(store.TemplateBytes):null;
   var window=new Window{Title=preflight?"度昂账套 · 金蝶导入预检":"度昂账套 · 导入两表",Owner=this,WindowStartupLocation=WindowStartupLocation.CenterOwner,
    Width=Math.Min(1160,SystemParameters.WorkArea.Width-35),Height=Math.Min(635,SystemParameters.WorkArea.Height-35),
    MinWidth=560,MinHeight=340,FontFamily=FontFamily,FontSize=13,Background=Background};
   var root=new DockPanel{Margin=new Thickness(12)};
   string figures=prepared.DraftCount+" 份订单 · "+prepared.BillCount+" 张金蝶单据 · "+prepared.SalesRows.Count+" 行销售明细 · "+prepared.ProductRows.Count+" 个待新增商品";
   if(prepared.ExistingProductCount>0)figures+=" · "+prepared.ExistingProductCount+" 个本地已有商品";
   var summary=new StackPanel();
   if(preflight)summary.Children.Add(Label("本地校验通过 · 待接通金蝶"));
   summary.Children.Add(Label(figures));
   DockPanel.SetDock(summary,Dock.Top);root.Children.Add(summary);
   var actions=new WrapPanel{HorizontalAlignment=HorizontalAlignment.Right};
   DockPanel.SetDock(actions,Dock.Bottom);root.Children.Add(actions);
   actions.Children.Add(Btn("保存两表",()=>{
    try{
     var dialog=new SaveFileDialog{Title="保存度昂导入两表",Filter="ZIP 压缩包 (*.zip)|*.zip",FileName="度昂导入两表-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".zip"};
     if(dialog.ShowDialog(window)!=true)return;
     if(!string.Equals(Path.GetExtension(dialog.FileName),".zip",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请将两表保存为 ZIP 文件。");
     var current=DoonImportTables.Prepare(store,orders);
     if(current.Fingerprint!=prepared.Fingerprint)throw new InvalidOperationException("订单或模板已变化，请关闭预览后重新核对。");
     var archive=workbooks==null?current.Pack(store.TemplateBytes):AccountDownloads.ZipFiles(workbooks);
     AccountDownloads.WriteBatchFile(dialog.FileName,archive);
     MessageBox.Show(window,dialog.FileName,"两张导入表已保存",MessageBoxButton.OK,MessageBoxImage.Information);
    }catch(Exception ex){MessageBox.Show(window,ex.Message,"保存未完成",MessageBoxButton.OK,MessageBoxImage.Warning);}
   }));
   var close=Btn("关闭",()=>window.Close());close.IsCancel=true;actions.Children.Add(close);
   var tabs=new TabControl();
   Func<TemplateInfo,byte[]> previewBytes=template=>workbooks==null?store.TemplateBytes(template):workbooks[AccountDownloads.FileName("doon",template.Kind)];
   var sales=XlsxSource.Read(previewBytes(prepared.SalesTemplate)).Single(s=>s.Name==prepared.SalesTemplate.Sheet);
   tabs.Items.Add(new TabItem{Header="销售订单",Content=SheetPreviewGrid(sales,prepared.SalesRows,"sales")});
   var products=XlsxSource.Read(previewBytes(prepared.ProductTemplate)).Single(s=>s.Name==prepared.ProductTemplate.Sheet);
   tabs.Items.Add(new TabItem{Header="商品信息表",Content=SheetPreviewGrid(products,prepared.ProductRows,"material")});
   root.Children.Add(tabs);window.Content=root;
   window.ShowDialog();
  }
 }
}
