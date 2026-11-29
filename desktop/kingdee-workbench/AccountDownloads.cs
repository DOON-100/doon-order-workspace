using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;
namespace DoonPanelPreview {
 public static class AccountDownloads {
  public static byte[] SalesWorkbook(OrderDraft draft,OrderContext ctx,byte[] template){
   // Reuse the same review and validation contract as the original sales export.
   OrderExporter.BuildSales(draft,ctx,template);
   return KingdeeTemplate.Fill(template,ctx.SalesTemplate,OrderExporter.SalesRows(draft,OrderFlow.Preview(draft,ctx).Lines));
  }
  public static byte[] Pack(IDictionary<string,byte[]> files){if(files.Count!=4)throw new InvalidDataException("应包含两个账套各两份表，共4个文件");
   foreach(string account in new[]{"moni","doon"})foreach(string kind in new[]{"sales","material"})if(!files.ContainsKey(FileName(account,kind)))throw new InvalidDataException("导出文件不完整");
   using(var output=new MemoryStream()){using(var zip=new ZipArchive(output,ZipArchiveMode.Create,true))foreach(var pair in files)using(var stream=zip.CreateEntry(pair.Key,CompressionLevel.Optimal).Open())stream.Write(pair.Value,0,pair.Value.Length);var bytes=output.ToArray();
    using(var input=new MemoryStream(bytes))using(var zip=new ZipArchive(input,ZipArchiveMode.Read)){if(zip.Entries.Count!=4)throw new IOException("压缩包文件数量校验失败");foreach(var entry in zip.Entries)using(var stream=entry.Open())using(var read=new MemoryStream()){stream.CopyTo(read);if(PriceParser.Hash(read.ToArray())!=PriceParser.Hash(files[entry.FullName]))throw new IOException("压缩包内容校验失败");}}return bytes;
   }
  }
  public static string FileName(string account,string kind){if(kind!="sales"&&kind!="material")throw new ArgumentException("未知文件类型");return AccountFlow.Name(account)+(kind=="sales"?"-销售订单导入表.xlsx":"-商品信息表.xlsx");}
  public static void VerifySource(PriceStore store,OrderDraft draft){if(!System.Text.RegularExpressions.Regex.IsMatch(draft.SourceHash??"","^[a-f0-9]{64}$")||PriceParser.Hash(File.ReadAllBytes(Path.Combine(store.DirectoryPath,"originals",draft.SourceHash+".xlsx")))!=draft.SourceHash)throw new IOException("订单原件校验失败");}
  public static string Write(string path,byte[] bytes){string hash=PriceParser.Hash(bytes);using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes,0,bytes.Length);stream.Flush(true);}if(PriceParser.Hash(File.ReadAllBytes(path))!=hash)throw new IOException("导出回读校验失败");return hash;}
 }
}
