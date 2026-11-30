using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using System.Windows;

namespace DoonPanelPreview {
 public sealed class DesktopRelease {
  public string format="",version="",file="",sha256="";
  public long bytes;
 }
 public sealed class DesktopUpdatePlan {
  public string Target="",Payload="",OldHash="",Data="",Draft="",Account="doon";
  public int Parent;
  public long ParentStarted;
  public bool CheckOnly;
  public DesktopRelease Release;
 }
 public static class DesktopUpdate {
  public const string Format="doon-kingdee-workbench-update-v1";
  const int MaxManifest=65536;
  const long MaxBinary=32*1024*1024;
  static readonly TimeSpan BeijingOffset=TimeSpan.FromHours(8);
  public static DateTimeOffset NextScheduledCheck(DateTimeOffset now){
   var today=new DateTimeOffset(now.ToOffset(BeijingOffset).Date,BeijingOffset);
   var morning=today.AddHours(8);
   var noon=today.AddHours(12);
   if(now<morning)return morning;
   if(now<noon)return noon;
   return morning.AddDays(1);
  }
  public static Version VersionOf(string text){
   if(!Regex.IsMatch(text??"",@"^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$"))throw new InvalidDataException("更新版本号无效");
   Version version;if(!Version.TryParse(text,out version))throw new InvalidDataException("更新版本号无效");return version;
  }
  public static Uri Origin(string value){
   Uri uri;if(!Uri.TryCreate(value,UriKind.Absolute,out uri)||uri.Scheme!="https"||uri.UserInfo!=""||uri.Query!=""||uri.Fragment!=""||!uri.AbsolutePath.EndsWith("/"))throw new InvalidDataException("更新入口须为 HTTPS 目录");return uri;
  }
  public static Uri ReadOrigin(){using(var stream=typeof(DesktopUpdate).Assembly.GetManifestResourceStream("DoonWorkbench.DesktopUpdateOrigin.json")){if(stream==null)throw new InvalidOperationException("尚未配置更新服务器");using(var reader=new StreamReader(stream)){var config=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,string>>(reader.ReadToEnd());return Origin(config["origin"]);}}}
  public static void Validate(DesktopRelease release){
   if(release==null||(release.format!=Format&&release.format!="doon-workbench-update-v1"))throw new InvalidDataException("不是当前工作台的更新包");VersionOf(release.version);
   string expected=release.format==Format?"DoonWorkbench-"+release.version+".exe":"doon-workbench-"+release.version+"-windows-x64.exe";
   if(release.file!=expected||!Regex.IsMatch(release.sha256??"",@"^[a-f0-9]{64}$")||release.bytes<4096||release.bytes>MaxBinary)throw new InvalidDataException("更新文件信息无效");
  }
  static HttpWebRequest Request(Uri uri){
   ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
   var request=(HttpWebRequest)WebRequest.Create(uri);request.AllowAutoRedirect=false;request.Timeout=30000;request.ReadWriteTimeout=30000;request.UserAgent="DoonKingdeeWorkbench/"+AppVersion.Text;request.CachePolicy=new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);return request;
  }
  public static DesktopRelease Check(){
   var uri=new Uri(ReadOrigin(),"latest.json");using(var response=(HttpWebResponse)Request(uri).GetResponse()){
    if(response.StatusCode!=HttpStatusCode.OK||response.ContentLength>MaxManifest)throw new InvalidDataException("更新清单不可用");
    using(var input=response.GetResponseStream())using(var output=new MemoryStream()){CopyBounded(input,output,MaxManifest);var release=new JavaScriptSerializer().Deserialize<DesktopRelease>(Encoding.UTF8.GetString(output.ToArray()).TrimStart('\uFEFF'));Validate(release);return release;}
   }
  }
  static void CopyBounded(Stream input,Stream output,long limit){var buffer=new byte[65536];long total=0;int size;var watch=Stopwatch.StartNew();while((size=input.Read(buffer,0,buffer.Length))>0){total+=size;if(total>limit||watch.Elapsed.TotalMinutes>15)throw new InvalidDataException("更新下载超过允许范围");output.Write(buffer,0,size);}}
  public static string Hash(string path){using(var file=File.OpenRead(path))using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant();}
  static bool Same(string a,string b){return string.Equals(Path.GetFullPath(a),Path.GetFullPath(b),StringComparison.OrdinalIgnoreCase);}
  static void Plain(string path){for(var directory=new DirectoryInfo(path);directory!=null;directory=directory.Parent)if((directory.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException("更新目录不能使用目录联接");}
  static void RegularFile(string path){if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("更新文件不能使用符号链接");}
  public static void ValidatePayload(string path,DesktopRelease release){
   Validate(release);RegularFile(path);if(new FileInfo(path).Length!=release.bytes||Hash(path)!=release.sha256)throw new InvalidDataException("更新包校验失败");
   var version=FileVersionInfo.GetVersionInfo(path);var expected=VersionOf(release.version);if(version.FileMajorPart!=expected.Major||version.FileMinorPart!=expected.Minor||version.FileBuildPart!=expected.Build||version.ProductName!="Doon Kingdee Workbench")throw new InvalidDataException("更新包程序身份或版本不符");
  }
  public static bool Another(string target,int except){foreach(var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(target)))using(process){if(process.Id==except)continue;try{if(Same(process.MainModule.FileName,target))return true;}catch(System.ComponentModel.Win32Exception){throw new IOException("无法核对其他工作台窗口，请关闭其他窗口后更新");}catch(InvalidOperationException){}}return false;}
  public static string Prepare(DesktopRelease release,string target,string data,string draft,string account){
   Validate(release);if(VersionOf(release.version)<=VersionOf(AppVersion.Text))throw new InvalidOperationException("当前已是最新版本");
   var process=Process.GetCurrentProcess();target=Path.GetFullPath(target);RegularFile(target);if(!Same(target,process.MainModule.FileName)||Another(target,process.Id))throw new IOException("请先关闭其他工作台窗口");
   string root=Path.GetDirectoryName(target);Plain(root);string staging=Path.Combine(root,".updates",Guid.NewGuid().ToString("N"));Directory.CreateDirectory(staging);Plain(staging);
   string payload=Path.Combine(staging,"new.exe");var uri=new Uri(ReadOrigin(),release.file);
   using(var response=(HttpWebResponse)Request(uri).GetResponse()){
    if(response.StatusCode!=HttpStatusCode.OK||(response.ContentLength>=0&&response.ContentLength!=release.bytes))throw new InvalidDataException("更新下载大小不符");
    using(var input=response.GetResponseStream())using(var output=new FileStream(payload,FileMode.CreateNew,FileAccess.Write,FileShare.None))CopyBounded(input,output,release.bytes);
   }
   ValidatePayload(payload,release);
   var plan=new DesktopUpdatePlan{Target=target,Payload=payload,OldHash=Hash(target),Data=Path.GetFullPath(data),Draft=draft??"",Account=account,Parent=process.Id,ParentStarted=process.StartTime.ToUniversalTime().Ticks,Release=release};
   string path=Path.Combine(staging,"plan.json");File.WriteAllText(path,PriceParser.Json.Serialize(plan),new UTF8Encoding(false));File.Copy(target,Path.Combine(staging,"updater.exe"));return path;
  }
  public static string Argument(string value){if(value.IndexOf('\0')>=0)throw new ArgumentException("参数无效");var output=new StringBuilder("\"");int slashes=0;foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='\"'){output.Append('\\',slashes*2+1).Append(c);slashes=0;continue;}output.Append('\\',slashes).Append(c);slashes=0;}return output.Append('\\',slashes*2).Append('"').ToString();}
  public static void Launch(string plan){string helper=Path.Combine(Path.GetDirectoryName(plan),"updater.exe");Process.Start(new ProcessStartInfo(helper,"--apply-update "+Argument(plan)){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Path.GetDirectoryName(helper)});}
  public static DesktopUpdatePlan Load(string path,string executable){
   path=Path.GetFullPath(path);string staging=Path.GetDirectoryName(path);Plain(staging);string updates=Path.GetDirectoryName(staging);string root=Path.GetDirectoryName(updates);
   if(Path.GetFileName(path)!="plan.json"||Path.GetFileName(updates)!=".updates"||!Regex.IsMatch(Path.GetFileName(staging),@"^[a-f0-9]{32}$")||!Same(executable,Path.Combine(staging,"updater.exe"))||new FileInfo(path).Length>MaxManifest)throw new InvalidDataException("更新任务路径无效");
   RegularFile(path);RegularFile(executable);var plan=PriceParser.Json.Deserialize<DesktopUpdatePlan>(File.ReadAllText(path));if(plan==null||!Same(Path.GetDirectoryName(plan.Target),root)||!string.Equals(Path.GetExtension(plan.Target),".exe",StringComparison.OrdinalIgnoreCase)||!Same(plan.Payload,Path.Combine(staging,"new.exe"))||!Regex.IsMatch(plan.OldHash??"",@"^[a-f0-9]{64}$")||plan.Parent<=0||!Path.IsPathRooted(plan.Data)||!Regex.IsMatch(plan.Draft??"",@"^(?:[a-f0-9]{32})?$"))throw new InvalidDataException("更新任务内容无效");RegularFile(plan.Target);AccountFlow.Key(plan.Account);ValidatePayload(plan.Payload,plan.Release);return plan;
  }
  static Process Start(DesktopUpdatePlan plan,string receipt){
   string arguments="--data "+Argument(plan.Data);if(plan.Draft!="")arguments+=" --open-draft "+Argument(plan.Draft)+" --open-account "+plan.Account;if(receipt!="")arguments+=" --update-receipt "+Argument(receipt);if(plan.CheckOnly)arguments+=" --check-views";
   return Process.Start(new ProcessStartInfo(plan.Target,arguments){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(plan.Target)});
  }
  public static int Apply(string path,bool interactive=true){
   DesktopUpdatePlan plan=null;bool replaced=false;string backup="";Process next=null;
   try{
    plan=Load(path,Process.GetCurrentProcess().MainModule.FileName);string name="Local\\DoonKingdeeUpdate-"+PriceParser.Hash(Encoding.UTF8.GetBytes(plan.Target.ToUpperInvariant())).Substring(0,24);
    using(var mutex=new Mutex(false,name)){if(!mutex.WaitOne(0))throw new IOException("已有更新任务正在执行");try{
     try{using(var parent=Process.GetProcessById(plan.Parent)){if(parent.StartTime.ToUniversalTime().Ticks!=plan.ParentStarted||!Same(parent.MainModule.FileName,plan.Target))throw new IOException("更新窗口已变化");if(!parent.WaitForExit(60000))throw new IOException("原工作台尚未退出");}}catch(ArgumentException){}
     if(Another(plan.Target,Process.GetCurrentProcess().Id)||Hash(plan.Target)!=plan.OldHash)throw new IOException("程序已被其他窗口更新，请重新打开");
     var installed=FileVersionInfo.GetVersionInfo(plan.Target);if(new Version(installed.FileMajorPart,installed.FileMinorPart,installed.FileBuildPart)>=VersionOf(plan.Release.version))throw new IOException("程序版本已变化，不能覆盖较新版本");
     ValidatePayload(plan.Payload,plan.Release);backup=Path.Combine(Path.GetDirectoryName(path),"previous.exe");File.Replace(plan.Payload,plan.Target,backup);replaced=true;
     string receipt=Path.Combine(Path.GetDirectoryName(path),"started.json");next=Start(plan,receipt);var watch=Stopwatch.StartNew();bool started=false;
     while(watch.Elapsed.TotalSeconds<30){if(File.Exists(receipt)){var result=PriceParser.Json.Deserialize<System.Collections.Generic.Dictionary<string,string>>(File.ReadAllText(receipt));if(result["pid"]==next.Id.ToString()&&result["sha256"]==plan.Release.sha256){started=true;break;}}if(next.HasExited)break;Thread.Sleep(200);}
     if(!started)throw new IOException("新版未能正常启动，已保留旧程序");File.WriteAllText(Path.Combine(Path.GetDirectoryName(path),"result.txt"),"updated "+plan.Release.version);return 0;
    }finally{mutex.ReleaseMutex();}}
   }catch(Exception error){
    if(replaced&&plan!=null){try{if(next!=null&&!next.HasExited){next.Kill();next.WaitForExit(10000);}if(Hash(plan.Target)==plan.Release.sha256&&File.Exists(backup)){File.Replace(backup,plan.Target,Path.Combine(Path.GetDirectoryName(path),"failed.exe"));Start(plan,"");}}catch(Exception restore){if(interactive)MessageBox.Show("更新失败，请从保留的旧程序重新启动。\n"+restore.Message,"工作台更新");}}
    if(!replaced&&plan!=null)try{if(Hash(plan.Target)==plan.OldHash&&!Another(plan.Target,Process.GetCurrentProcess().Id))Start(plan,"");}catch(Exception){}
    try{File.WriteAllText(Path.Combine(Path.GetDirectoryName(path),"result.txt"),"failed: "+error.Message);}catch(IOException){}if(interactive)MessageBox.Show(error.Message,"工作台更新未完成");return 1;
   }
  }
  public static void Acknowledge(string receipt){
   if(Path.GetFileName(receipt)=="plan.json"){LegacyUpdateReceipt.Acknowledge(receipt);return;}
   string executable=Process.GetCurrentProcess().MainModule.FileName,root=Path.GetDirectoryName(executable),full=Path.GetFullPath(receipt),staging=Path.GetDirectoryName(full);
   if(!Same(Path.GetDirectoryName(staging),Path.Combine(root,".updates"))||Path.GetFileName(full)!="started.json"||!Regex.IsMatch(Path.GetFileName(staging),@"^[a-f0-9]{32}$"))throw new InvalidDataException("更新启动回执路径无效");Plain(staging);
   string temporary=full+".tmp";using(var file=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None))using(var writer=new StreamWriter(file,new UTF8Encoding(false)))writer.Write(PriceParser.Json.Serialize(new System.Collections.Generic.Dictionary<string,string>{{"pid",Process.GetCurrentProcess().Id.ToString()},{"sha256",Hash(executable)}}));File.Move(temporary,full);
  }
 }
}
