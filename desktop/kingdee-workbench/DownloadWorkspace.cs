using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
namespace DoonPanelPreview {
 public sealed partial class Workbench {
  static string MoneyDescription(OrderSettings s){return s.Currency=="人民币"?"美元原价 × "+s.Rate+" × "+s.Factor+" → 人民币（单价4位）":"美元原价直接输出 · "+s.Currency+"（单价4位）";}
  void AccountSelector(Action refresh){if(currentDraft==null)return;var bar=new WrapPanel();bar.Children.Add(Label("当前："+AccountFlow.Name(currentDraft.Account)+" · 订单与商品资料共用"));foreach(string a in new[]{"doon","moni"}){string account=a;var b=Btn("切换"+AccountFlow.Name(account),()=>{AccountFlow.Switch(currentDraft,account);refresh();});b.IsEnabled=account!=currentDraft.Account;bar.Children.Add(b);}content.Children.Add(bar);}
  void OpenAccount(string account,bool product){AccountFlow.Switch(currentDraft,account);if(product)ProductInformation();else Orders();}
  void DownloadHub(){if(currentDraft==null){Orders();return;}Heading("第3步 · 四文件下载","同一订单、同一编码和商品资料；两个账套仅分别计算金额相关字段。可单独下载，也可一次下载4份Excel表。");
   var nav=new WrapPanel();content.Children.Add(nav);nav.Children.Add(Btn("返回销售订单",Orders));nav.Children.Add(Btn("完善共用商品资料",ProductInformation));nav.Children.Add(Btn("模板设置",TemplateSettings));
   var saleHashes=new Dictionary<string,string>();var productHashes=new Dictionary<string,string>();var buttons=new List<Tuple<Button,bool>>();
   var confirm=new CheckBox{Content="我已核对下列账套参数、销售订单明细及商品资料",Margin=new Thickness(0,12,0,12)};
   foreach(string a in new[]{"moni","doon"}){string account=a;var draft=AccountFlow.For(currentDraft,account);var ctx=store.OrderContext(account);var sales=OrderFlow.Preview(draft,ctx);var products=ProductFlow.Preview(draft,ctx);saleHashes[account]=sales.Fingerprint;productHashes[account]=products.Fingerprint;
    content.Children.Add(Label(AccountFlow.Name(account)+"："+MoneyDescription(draft.Settings)+"；税率 "+draft.Settings.Tax+"%\n"+sales.Lines.Count+" 行 · 数量 "+PriceParser.Num(sales.Lines.Sum(l=>l.Qty))+" · 金额 "+sales.Lines.Sum(l=>l.Amount).ToString("0.00")+" "+draft.Settings.Currency+" · 新建商品 "+products.Rows.Count+" 个",18));
    var errors=sales.Errors.Concat(sales.Lines.SelectMany(l=>l.SalesErrors)).Distinct().ToList();if(errors.Count>0)content.Children.Add(Label("销售订单待处理："+string.Join("；",errors)));
    var productErrors=products.Issues.Concat(products.Rows.SelectMany(r=>r.Issues)).Distinct().ToList();if(productErrors.Count>0)content.Children.Add(Label("商品资料待处理："+string.Join("；",productErrors)));if(products.ExistingCodes.Count>0)content.Children.Add(Label("已有商品不重复新建："+string.Join("、",products.ExistingCodes)));
    var actions=new WrapPanel();content.Children.Add(actions);actions.Children.Add(Btn("核对"+AccountFlow.Name(account)+"订单与参数",()=>OpenAccount(account,false)));actions.Children.Add(Btn("核对共用商品资料",()=>OpenAccount(account,true)));
    foreach(string k in new[]{"sales","material"}){string kind=k;bool ready=kind=="sales"?sales.SalesReady:products.Ready;var b=Btn("下载"+AccountFlow.Name(account)+(kind=="sales"?"金蝶销售订单":"商品信息表"),()=>DownloadFiles(new[]{account},kind,saleHashes,productHashes));b.IsEnabled=false;buttons.Add(Tuple.Create(b,ready));actions.Children.Add(b);}
   }
   content.Children.Add(confirm);var all=Btn("一键下载4个文件 (.zip)",()=>DownloadFiles(new[]{"moni","doon"},"both",saleHashes,productHashes));all.IsEnabled=false;content.Children.Add(all);
   Action update=()=>{foreach(var b in buttons)b.Item1.IsEnabled=confirm.IsChecked==true&&b.Item2;all.IsEnabled=confirm.IsChecked==true&&buttons.All(b=>b.Item2);};confirm.Checked+=(s,e)=>update();confirm.Unchecked+=(s,e)=>update();
   content.Children.Add(Label("商品资料只需填写一次，名称、类别、单位、仓库和四项属性同步共用；商品税率按账套保留。缺少资料会在上方列明。销售订单可单独下载。\n先在金蝶建立所需商品，再导入销售订单。数量按实际值导出，整数不显示小数点。"));
   foreach(string a in new[]{"moni","doon"}){var draft=AccountFlow.For(currentDraft,a);content.Children.Add(Label(AccountFlow.Name(a)+" · 销售订单明细",18));Table(OrderFlow.Preview(draft,store.OrderContext(a)).Lines.Select(OrderMap).ToList(),r=>OpenAccount(a,false));}
  }
  void DownloadFiles(string[] accounts,string kind,Dictionary<string,string> saleHashes,Dictionary<string,string> productHashes){bool pack=kind=="both";var dialog=new SaveFileDialog{Title=pack?"保存4份金蝶表":"保存金蝶表",Filter=pack?"ZIP压缩包 (*.zip)|*.zip":"Excel工作簿 (*.xlsx)|*.xlsx",FileName=pack?"度昂与魔你-四文件-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".zip":AccountDownloads.FileName(accounts[0],kind)};if(dialog.ShowDialog()!=true)return;
   AccountDownloads.VerifySource(store,currentDraft);var files=new Dictionary<string,byte[]>();var prepared=new List<OrderDraft>();
   foreach(string account in accounts){var draft=AccountFlow.For(currentDraft,account);var ctx=store.OrderContext(account);var sales=OrderFlow.Preview(draft,ctx);var products=ProductFlow.Preview(draft,ctx);
    if(kind=="sales"||pack){if(!sales.SalesReady||sales.Fingerprint!=saleHashes[account])throw new InvalidOperationException("销售订单已变化或尚未补齐，请重新核对下载页");draft.ReviewHash=sales.Fingerprint;draft.ReviewedBy=PriceStore.Actor;draft.ReviewedAt=DateTime.UtcNow.ToString("o");files.Add(AccountDownloads.FileName(account,"sales"),AccountDownloads.SalesWorkbook(draft,ctx,store.TemplateBytes(ctx.SalesTemplate)));}
    if(kind=="material"||pack){if(!products.Ready||products.Fingerprint!=productHashes[account])throw new InvalidOperationException("商品资料已变化或尚未补齐，请重新核对下载页");AccountFlow.SetProducts(draft,products.Rows.Select(r=>r.Input));draft.ProductReviewHash=products.Fingerprint;draft.ProductReviewedBy=PriceStore.Actor;draft.ProductReviewedAt=DateTime.UtcNow.ToString("o");files.Add(AccountDownloads.FileName(account,"material"),ProductFlow.Build(draft,ctx,store.TemplateBytes(ctx.MaterialTemplate)));}prepared.Add(draft);
   }
   // Persist review versions before writing any requested file. Never overwrite an existing file.
   foreach(var draft in prepared)AccountFlow.Store(currentDraft,draft);store.SaveDraft(currentDraft);byte[] bytes=pack?AccountDownloads.Pack(files):files.Values.Single();string hash=AccountDownloads.Write(dialog.FileName,bytes);
   try{foreach(var draft in prepared){if(kind=="sales"||pack)store.RecordExport(draft,dialog.FileName,hash);if(kind=="material"||pack)store.RecordProductExport(draft,dialog.FileName,hash);}}catch(Exception ex){throw new IOException("文件已生成，但导出记录保存失败，请先检查目标文件。"+ex.Message);}
   Detail("文件已生成",dialog.FileName+"\n\n包含：\n"+string.Join("\n",files.Keys)+"\n\n已回读校验。SHA256："+hash,null,DownloadHub,"返回四文件下载");
  }
 }
}
