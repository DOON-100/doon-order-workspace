using System;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
namespace DoonPanelPreview {
 public sealed partial class Workbench {
  DockPanel UpdateFooter(){
   var footer=new DockPanel{Background=Brushes.White,Margin=new Thickness(0),LastChildFill=true};
   var status=new TextBlock{Text="v"+AppVersion.Text,VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(20,8,12,8)};
   var button=Btn("一键更新",()=>{});button.Padding=new Thickness(12,5,12,5);button.Margin=new Thickness(8,5,20,5);DockPanel.SetDock(button,Dock.Right);footer.Children.Add(button);footer.Children.Add(status);
   button.Click+=async (sender,args)=>{
    if(!button.IsEnabled)return;button.IsEnabled=false;status.Text="正在检查更新…";
    try{
     var release=await Task.Run(()=>DesktopUpdate.Check());
     if(DesktopUpdate.VersionOf(release.version)<=DesktopUpdate.VersionOf(AppVersion.Text)){status.Text="已是最新版本 v"+AppVersion.Text;return;}
     string target=Process.GetCurrentProcess().MainModule.FileName,data=store.DirectoryPath,draft=currentDraft==null?"":currentDraft.Id,account=currentDraft==null?"doon":currentDraft.Account;
     status.Text="正在下载 v"+release.version+"…";string plan=await Task.Run(()=>DesktopUpdate.Prepare(release,target,data,draft,account));
     status.Text="正在更新…";DesktopUpdate.Launch(plan);Application.Current.Shutdown();
    }catch(Exception error){status.Text="更新未完成 · v"+AppVersion.Text;MessageBox.Show(this,error.Message,"工作台更新",MessageBoxButton.OK,MessageBoxImage.Warning);}
    finally{button.IsEnabled=true;}
   };return footer;
  }
 }
}
