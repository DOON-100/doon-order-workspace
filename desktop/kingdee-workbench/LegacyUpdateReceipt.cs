using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Diagnostics;
namespace DoonPanelPreview {
 public sealed class LegacyUpdatePlan {
  public string Root="",DataRoot="",Job="",ExpectedHash="";
  public int ParentPid;public long ParentStarted;public DesktopRelease Release;
 }
 public static class LegacyUpdateReceipt {
  static bool Same(string a,string b){return string.Equals(Path.GetFullPath(a).TrimEnd('\\','/'),Path.GetFullPath(b).TrimEnd('\\','/'),StringComparison.OrdinalIgnoreCase);}
  public static LegacyUpdatePlan Validate(string path,string executable){
   path=Path.GetFullPath(path);string job=Path.GetDirectoryName(path),root=Path.GetDirectoryName(executable);
   if(Path.GetFileName(path)!="plan.json"||!Same(Path.GetDirectoryName(job),Path.Combine(root,".updates"))||!Regex.IsMatch(Path.GetFileName(job),@"^[a-f0-9]{32}$")||new FileInfo(path).Length>65536)throw new InvalidDataException("旧版更新回执路径无效");
   for(var dir=new DirectoryInfo(job);dir!=null;dir=dir.Parent)if((dir.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("更新回执目录不能使用目录联接");
   if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("更新任务不能使用符号链接");
   var plan=PriceParser.Json.Deserialize<LegacyUpdatePlan>(File.ReadAllText(path));
   if(plan==null||!Same(plan.Root,root)||!Same(plan.Job,job)||!Same(executable,Path.Combine(root,"DoonWorkbench.exe"))||!Path.IsPathRooted(plan.DataRoot)||plan.ParentPid<=0||!Regex.IsMatch(plan.ExpectedHash??"",@"^[a-f0-9]{64}$")||plan.Release==null||plan.Release.format!="doon-workbench-update-v1"||plan.Release.version!=AppVersion.Text)throw new InvalidDataException("旧版更新任务与当前程序不一致");
   DesktopUpdate.ValidatePayload(executable,plan.Release);return plan;
  }
  public static void Acknowledge(string path){var plan=Validate(path,Process.GetCurrentProcess().MainModule.FileName);string receipt=Path.Combine(plan.Job,"started"),temporary=receipt+".tmp";using(var stream=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None))using(var writer=new StreamWriter(stream,new UTF8Encoding(false)))writer.Write(plan.Release.sha256);File.Move(temporary,receipt);}
 }
}
