using System;
using System.Collections.Generic;
using System.IO;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;

namespace DoonPanelPreview {
 public sealed partial class Workbench {
  IEnumerable<Button> SalespersonShortcuts(IList<string> names,Action<string> select){
   foreach(string name in new[]{"Jennifer","Alice"}){
    var button=Btn(name,()=>select(name));
    button.IsEnabled=names.Contains(name);
    if(!button.IsEnabled){
     button.ToolTip="当前销售模板的业务员名单没有 "+name;
     ToolTipService.SetShowOnDisabled(button,true);
    }
    yield return button;
   }
  }
  void SelectSalesperson(OrderDraft draft,IList<string> names,Action<string> select){
   if(names.Count==0)throw new InvalidOperationException("请在模板设置中核对销售订单模板的业务员名单。");
   var window=new Window{Title="选择业务员",Owner=this,Width=374,SizeToContent=SizeToContent.Height,ResizeMode=ResizeMode.NoResize,
    WindowStartupLocation=WindowStartupLocation.CenterOwner,FontFamily=FontFamily,FontSize=FontSize,Background=Background};
   var panel=new StackPanel{Margin=new Thickness(18,12,18,8)};
   panel.Children.Add(Label(OrderBatch.Number(draft)));
   var picker=new ComboBox{ItemsSource=names,MinHeight=30,MaxDropDownHeight=290,IsTextSearchEnabled=true};
   AutomationProperties.SetName(picker,"业务员");
   panel.Children.Add(picker);
   var actions=new WrapPanel{HorizontalAlignment=HorizontalAlignment.Right,Margin=new Thickness(0,8,0,0)};
   var save=Btn("确定",()=>window.DialogResult=true);
   save.IsDefault=true;save.IsEnabled=false;
   picker.SelectionChanged+=(s,e)=>save.IsEnabled=picker.SelectedIndex>=0;
   var cancel=Btn("取消",()=>window.Close());cancel.IsCancel=true;
   actions.Children.Add(save);actions.Children.Add(cancel);panel.Children.Add(actions);
   window.Content=panel;
   window.Loaded+=(s,e)=>picker.Focus();
   if(window.ShowDialog()==true)select((string)picker.SelectedItem);
  }
  void SaveOrderSalesperson(OrderDraft draft,string name,bool batch,Action refresh){
   OrderDraft updated;
   if(batch)updated=OrderBatch.WithSalesperson(draft,name,store.CurrentTemplate("sales","doon"),store.CurrentTemplate("sales","moni"));
   else{
    var template=store.CurrentTemplate("sales",draft.Account);
    if(template==null||!template.Allowed("empid.name",name))throw new InvalidDataException("业务员已不在当前销售模板名单里，请重新选择。");
    updated=OrderSalesperson.WithSelection(draft,name);
   }
   store.SaveDraft(updated);
   if(currentDraft!=null&&currentDraft.Id==updated.Id&&currentDraft.Version==draft.Version)
    currentDraft=AccountFlow.For(updated,currentDraft.Account);
   refresh();
  }
 }
}
