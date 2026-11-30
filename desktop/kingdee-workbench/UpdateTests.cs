using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Reflection;
namespace DoonPanelPreview {
 public static class UpdateTests {
  static int count;static void Check(bool value,string text){count++;if(!value)throw new Exception("Update test failed: "+text);}
  static bool Reject(Action action){try{action();return false;}catch(InvalidDataException){return true;}catch(ArgumentException){return true;}}
  public static int Run(){count=0;string binary=typeof(UpdateTests).Assembly.Location;var release=new DesktopRelease{format=DesktopUpdate.Format,version=AppVersion.Text,file="DoonWorkbench-"+AppVersion.Text+".exe",bytes=new FileInfo(binary).Length,sha256=DesktopUpdate.Hash(binary)};DesktopUpdate.ValidatePayload(binary,release);
   Check(DesktopUpdate.VersionOf("0.10.0")>DesktopUpdate.VersionOf("0.9.9"),"numeric semantic versions");
   Check(Reject(()=>DesktopUpdate.VersionOf("0.6"))&&Reject(()=>DesktopUpdate.VersionOf("1.02.3"))&&Reject(()=>DesktopUpdate.VersionOf("1.2.3.exe")),"ambiguous versions rejected");
   Check(Reject(()=>DesktopUpdate.Origin("http://example.invalid/"))&&Reject(()=>DesktopUpdate.Origin("https://user@example.invalid/"))&&Reject(()=>DesktopUpdate.Origin("https://example.invalid/?x=1")),"only strict HTTPS release origins");
   Check(DesktopUpdate.Origin("https://example.invalid/releases/").AbsolutePath=="/releases/","origin retains a separate product channel");
   var version=Assembly.GetExecutingAssembly().GetName().Version;Check(new Version(version.Major,version.Minor,version.Build)==DesktopUpdate.VersionOf(AppVersion.Text),"UI and binary versions agree");
   var morning=new DateTimeOffset(2026,11,30,8,0,0,TimeSpan.FromHours(8));
   var noon=morning.AddHours(4);
   Check(DesktopUpdate.NextScheduledCheck(morning.AddSeconds(-1))==morning,"first daily check is at 08:00 in Beijing");
   Check(DesktopUpdate.NextScheduledCheck(morning)==noon&&DesktopUpdate.NextScheduledCheck(noon.AddSeconds(-1))==noon,"next check after 08:00 is at 12:00");
   Check(DesktopUpdate.NextScheduledCheck(noon)==morning.AddDays(1),"after noon wait for the next day");
   Check(DesktopUpdate.NextScheduledCheck(morning.ToOffset(TimeSpan.FromHours(-8)).AddMinutes(-2))==morning,"schedule is independent of the computer timezone");
   var copy=PriceParser.Json.Deserialize<DesktopRelease>(PriceParser.Json.Serialize(release));copy.format="another-product-update-v1";Check(Reject(()=>DesktopUpdate.Validate(copy)),"unrelated update channels are excluded");copy.format=release.format;copy.file="../DoonWorkbench.exe";Check(Reject(()=>DesktopUpdate.Validate(copy)),"download cannot escape release directory");copy.file=release.file;copy.bytes=long.MaxValue;Check(Reject(()=>DesktopUpdate.Validate(copy)),"unbounded downloads rejected");
   string root=Path.Combine(Path.GetTempPath(),"doon-update-test-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(root);
   try{string staging=Path.Combine(root,".updates",Guid.NewGuid().ToString("N"));Directory.CreateDirectory(staging);string payload=Path.Combine(staging,"new.exe"),target=Path.Combine(root,"DoonWorkbench.exe"),helper=Path.Combine(staging,"updater.exe"),path=Path.Combine(staging,"plan.json");File.Copy(binary,payload);File.Copy(binary,target);File.Copy(binary,helper);var plan=new DesktopUpdatePlan{Target=target,Payload=payload,OldHash=DesktopUpdate.Hash(target),Data=Path.Combine(root,"data"),Parent=Process.GetCurrentProcess().Id,Release=release};
    File.WriteAllText(path,PriceParser.Json.Serialize(plan));Check(DesktopUpdate.Load(path,helper).Target==target,"valid update plan stays in its own executable directory");
    string data=Path.Combine(root,"data");Directory.CreateDirectory(data);string sentinel=Path.Combine(data,"original.txt");File.WriteAllText(sentinel,"synthetic original data");string original=DesktopUpdate.Hash(sentinel);
    plan.Target=Path.Combine(data,"bad.exe");File.WriteAllText(path,PriceParser.Json.Serialize(plan));Check(Reject(()=>DesktopUpdate.Load(path,helper)),"data directory cannot be an update target");plan.Target=target;plan.Payload=target;File.WriteAllText(path,PriceParser.Json.Serialize(plan));Check(Reject(()=>DesktopUpdate.Load(path,helper)),"payload cannot point outside its staging directory");plan.Payload=payload;File.WriteAllText(path,PriceParser.Json.Serialize(plan));
    Check(Reject(()=>DesktopUpdate.Load(path,target)),"helper identity cannot point to installed program");
    var compatible=PriceParser.Json.Deserialize<DesktopRelease>(PriceParser.Json.Serialize(release));compatible.format="doon-workbench-update-v1";compatible.file="doon-workbench-"+AppVersion.Text+"-windows-x64.exe";DesktopUpdate.ValidatePayload(target,compatible);Check(true,"original update feed accepts the new binary identity");
    var legacy=new LegacyUpdatePlan{Root=root,DataRoot=data,Job=staging,ExpectedHash=release.sha256,ParentPid=1,Release=compatible};File.WriteAllText(path,PriceParser.Json.Serialize(legacy));Check(LegacyUpdateReceipt.Validate(path,target).Release.sha256==release.sha256,"legacy helper startup receipt validates new program");legacy.Root=data;File.WriteAllText(path,PriceParser.Json.Serialize(legacy));Check(Reject(()=>LegacyUpdateReceipt.Validate(path,target)),"legacy receipt cannot escape installed directory");File.WriteAllText(path,PriceParser.Json.Serialize(plan));
    using(var file=new FileStream(payload,FileMode.Open,FileAccess.Write)){file.Position=100;file.WriteByte(17);}Check(Reject(()=>DesktopUpdate.Load(path,helper)),"tampered executable refused before installation");Check(DesktopUpdate.Hash(sentinel)==original&&DesktopUpdate.Hash(target)==release.sha256,"failed validation leaves installed program and data intact");
    Check(Reject(()=>DesktopUpdate.Acknowledge(Path.Combine(root,"outside.json")))&&!File.Exists(Path.Combine(root,"outside.json")),"receipt cannot write outside its update staging directory");
   }finally{string full=Path.GetFullPath(root);if(full.StartsWith(Path.GetFullPath(Path.GetTempPath()),StringComparison.OrdinalIgnoreCase)&&Path.GetFileName(full).StartsWith("doon-update-test-"))Directory.Delete(full,true);}
   return count;
  }
 }
}
