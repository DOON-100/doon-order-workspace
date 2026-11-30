using System;using System.Linq;using System.Collections.Generic;using System.Windows;using System.Windows.Controls;using System.Windows.Media;
namespace DoonPanelPreview {
 public sealed partial class Workbench {
  static string DeliverySummary(OrderPreview preview){var dates=preview.Lines.Select(l=>l.DeliveryDate).Where(v=>v!="").Distinct().OrderBy(v=>v).ToList();return dates.Count==0?"待核对":dates.Count==1?dates[0]:dates[0]+"（分批）";}
  static string[] OrderColumns(OrderPreview preview){var fields=new List<string>{"色号","商品编码","组合商品名称","原单数量","损耗数量","数量","单位","导出单价","导出金额","核对状态"};if(preview.Lines.Select(l=>l.DeliveryDate).Distinct().Count()>1)fields.Insert(3,"导出交期");return fields.ToArray();}
  TextBlock CompactText(string text,double size=13){return new TextBlock{Text=text,FontSize=size,TextWrapping=TextWrapping.Wrap,VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(0,3,12,3)};}
  void OrderMetric(Panel panel,string caption,string value,double width){var body=new StackPanel();body.Children.Add(new TextBlock{Text=caption,FontSize=12,Foreground=Brushes.DimGray,Margin=new Thickness(0,0,0,5)});body.Children.Add(new TextBlock{Text=value,FontSize=18,FontWeight=FontWeights.SemiBold,Foreground=green,TextWrapping=TextWrapping.Wrap});panel.Children.Add(new Border{Child=body,Width=width,Padding=new Thickness(12,9,12,9),Margin=new Thickness(0,4,8,4),Background=Brushes.White,BorderBrush=Brushes.LightGray,BorderThickness=new Thickness(1),CornerRadius=new CornerRadius(4)});}
  void OrderNotice(string text,bool error,Action action=null,string actionText="查看问题",IEnumerable<Button> shortcuts=null){
   var row=new DockPanel{LastChildFill=true};
   if(action!=null){
    var button=Btn(actionText,action);
    button.Padding=new Thickness(9,3,9,3);button.Margin=new Thickness(10,0,0,0);
    DockPanel.SetDock(button,Dock.Right);row.Children.Add(button);
   }
   if(shortcuts!=null){
    var choices=new StackPanel{Orientation=Orientation.Horizontal};
    foreach(var button in shortcuts){
     button.Padding=new Thickness(9,3,9,3);button.Margin=new Thickness(6,0,0,0);choices.Children.Add(button);
    }
    DockPanel.SetDock(choices,Dock.Right);row.Children.Add(choices);
   }
   var label=CompactText(text);
   label.Foreground=error?Brushes.Firebrick:new SolidColorBrush(Color.FromRgb(137,91,17));row.Children.Add(label);
   content.Children.Add(new Border{Child=row,Background=new SolidColorBrush(error?Color.FromRgb(255,239,237):Color.FromRgb(255,247,225)),Padding=new Thickness(10,5,10,5),Margin=new Thickness(0,4,8,4),CornerRadius=new CornerRadius(3)});
  }
  List<string> OrderIssues(OrderPreview preview){var issues=preview.Errors.ToList();if(string.IsNullOrWhiteSpace(currentDraft.Settings.Salesperson)){issues.RemoveAll(s=>s=="请填写业务员"||s=="业务员不在当前模板字典内，请选择或更新模板");if(!issues.Any(s=>s.Contains("业务员")))issues.Insert(0,"未选择业务员");}return issues.Distinct().ToList();}
  static Dictionary<string,string> OrderGridMap(ResolvedLine line){var row=OrderMap(line);row["核对状态"]=line.SalesErrors.Count>0?"待处理":line.MaterialIssues.Count>0?"商品资料待补":line.IsNew?"待建商品":"可下载";return row;}
 }
}
