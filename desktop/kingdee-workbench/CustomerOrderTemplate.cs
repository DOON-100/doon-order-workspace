using System;
using System.IO;
namespace DoonPanelPreview {
 public static class CustomerOrderTemplate {
  public static byte[] Read(){using(var input=typeof(CustomerOrderTemplate).Assembly.GetManifestResourceStream("DoonWorkbench.CustomerOrderTemplate.xlsx")){if(input==null)throw new InvalidOperationException("缺少内置销售订单模板");using(var output=new MemoryStream()){input.CopyTo(output);return output.ToArray();}}}
  public static void Save(string path){var bytes=Read();using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))file.Write(bytes,0,bytes.Length);}
 }
}
