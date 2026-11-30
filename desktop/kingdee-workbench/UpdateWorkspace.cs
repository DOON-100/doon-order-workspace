using System;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
namespace DoonPanelPreview {
 public sealed partial class Workbench {
  DockPanel UpdateFooter(Func<DateTimeOffset> clock=null,Func<DesktopRelease> fetchRelease=null){
   clock=clock??(()=>DateTimeOffset.UtcNow);
   fetchRelease=fetchRelease??DesktopUpdate.Check;
   var footer=new DockPanel{Background=Brushes.White,Margin=new Thickness(0),LastChildFill=true};
   var status=new TextBlock{Text="v"+AppVersion.Text,VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(20,8,12,8)};
   var button=Btn("一键更新",()=>{});button.Padding=new Thickness(12,5,12,5);button.Margin=new Thickness(8,5,20,5);DockPanel.SetDock(button,Dock.Right);footer.Children.Add(button);footer.Children.Add(status);
   button.ToolTip="工作台运行时，每天北京时间 08:00、12:00 自动检查更新";
   bool busy=false,closed=false;
   Func<bool,Task> check=async install=>{
    if(busy||closed)return;
    busy=true;button.IsEnabled=false;status.Text="正在检查更新…";
    try{
     var release=await Task.Run(fetchRelease);
     if(closed)return;
     if(DesktopUpdate.VersionOf(release.version)<=DesktopUpdate.VersionOf(AppVersion.Text)){
      button.Content="一键更新";status.Text="已是最新版本 v"+AppVersion.Text;return;
     }
     button.Content="更新至 v"+release.version;
     if(!install){status.Text="当前版本 v"+AppVersion.Text;return;}
     string target=Process.GetCurrentProcess().MainModule.FileName,data=store.DirectoryPath,draft=currentDraft==null?"":currentDraft.Id,account=currentDraft==null?"doon":currentDraft.Account;
     status.Text="正在下载 v"+release.version+"…";string plan=await Task.Run(()=>DesktopUpdate.Prepare(release,target,data,draft,account));
     if(closed)return;
     status.Text="正在更新…";DesktopUpdate.Launch(plan);Application.Current.Shutdown();
    }catch(Exception error){
     if(closed)return;
     status.Text=(install?"更新未完成":"自动检查未完成")+" · v"+AppVersion.Text;
     if(install)MessageBox.Show(this,error.Message,"工作台更新",MessageBoxButton.OK,MessageBoxImage.Warning);
    }finally{busy=false;if(!closed)button.IsEnabled=true;}
   };
   button.Click+=async (sender,args)=>await check(true);

   var timer=new DispatcherTimer(DispatcherPriority.Background,Dispatcher);
   DateTimeOffset next=default(DateTimeOffset);
   Action arm=()=>{
    var remaining=next-clock();
    timer.Interval=remaining<=TimeSpan.Zero?TimeSpan.FromSeconds(5):
     remaining>TimeSpan.FromSeconds(30)?TimeSpan.FromSeconds(30):remaining;
   };
   timer.Tick+=async (sender,args)=>{
    var now=clock();
    bool due=now>=next&&!busy;
    if(due)next=DesktopUpdate.NextScheduledCheck(now);
    arm();
    if(due)await check(false);
   };
   Loaded+=(sender,args)=>{
    if(timer.IsEnabled)return;
    next=DesktopUpdate.NextScheduledCheck(clock());
    arm();timer.Start();
   };
   Closed+=(sender,args)=>{closed=true;timer.Stop();};
   return footer;
  }
 }
}
