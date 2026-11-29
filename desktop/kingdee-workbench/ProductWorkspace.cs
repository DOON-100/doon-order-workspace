using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
namespace DoonPanelPreview {
 public sealed partial class Workbench {
  void ProductInformation(){if(currentDraft==null){Orders();return;}var ctx=store.OrderContext(currentDraft.Account);var preview=ProductFlow.Preview(currentDraft,ctx);
   Heading("第2步 · 商品信息表","按当前订单商品编码去重，准备金蝶商品新建表。原销售订单保留；导出商品表不会直接写入金蝶或本地物料库。");
   var actions=new WrapPanel();content.Children.Add(actions);actions.Children.Add(Btn("上一步：销售订单",Orders));actions.Children.Add(Btn("下一步：四文件下载",DownloadHub));actions.Children.Add(Btn("商品模板设置",TemplateSettings));AccountSelector(ProductInformation);
   content.Children.Add(Label("待新建 "+preview.Rows.Count+" 个商品 · 本地清单已存在 "+preview.ExistingCodes.Count+" 个编码。\n填齐商品名称、类别、单位、税率和默认仓库，再核对导出。"));
   content.Children.Add(Label("商品新建表使用原有10列：编码、名称、类别、单位、销项税率、默认仓库、可为子件、可自制、可销售、可采购。四项属性初始均为“是”，可逐项修改。\n镜架及镜片原文供核对；商品名称须与报关口径一致。未配置名称规则时请编辑填写名称及依据。"));
   if(preview.ExistingCodes.Count>0)content.Children.Add(Label("以下编码在本地导入清单已存在，不重复新建，也不改写原名称：\n"+string.Join("\n",preview.ExistingCodes)));
   if(preview.Issues.Count>0)content.Children.Add(Label(string.Join("\n",preview.Issues)));
   var confirm=new CheckBox{Content="我已核对商品名称、来源依据、类别、单位、税率、仓库及四项属性",IsEnabled=preview.Ready,IsChecked=preview.Ready&&currentDraft.ProductReviewHash==preview.Fingerprint,Margin=new Thickness(0,12,0,12)};
   var export=Btn("导出金蝶商品信息表 (.xlsx)",()=>{var dialog=new SaveFileDialog{Title="保存金蝶商品信息表（新文件名）",Filter="Excel工作簿 (*.xlsx)|*.xlsx",FileName=AccountFlow.Name(currentDraft.Account)+"-商品信息表-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".xlsx"};if(dialog.ShowDialog()!=true)return;string hash=ProductFlow.Save(store,currentDraft,dialog.FileName);Detail("商品信息表已导出",dialog.FileName+"\n\nSHA256："+hash+"\n\n先在金蝶导入并核验商品，再导入销售订单。导出本身不代表商品已建档。",null,DownloadHub,"四文件下载");});export.IsEnabled=confirm.IsChecked==true;
   confirm.Checked+=(s,e)=>{try{var fresh=ProductFlow.Preview(currentDraft,store.OrderContext(currentDraft.Account));if(!fresh.Ready||fresh.Fingerprint!=preview.Fingerprint)throw new InvalidOperationException("资料发生变化，请重新进入商品页核对");AccountFlow.SetProducts(currentDraft,fresh.Rows.Select(r=>r.Input));currentDraft.ProductReviewHash=fresh.Fingerprint;currentDraft.ProductReviewedBy=PriceStore.Actor;currentDraft.ProductReviewedAt=DateTime.UtcNow.ToString("o");store.SaveDraft(currentDraft);export.IsEnabled=true;}catch(Exception ex){confirm.IsChecked=false;MessageBox.Show(this,ex.Message,"核对未保存");}};
   confirm.Unchecked+=(s,e)=>{currentDraft.ProductReviewHash="";currentDraft.ProductReviewedAt="";currentDraft.ProductReviewedBy="";export.IsEnabled=false;try{store.SaveDraft(currentDraft);}catch(Exception ex){MessageBox.Show(this,ex.Message,"取消核对未保存");}};
   content.Children.Add(confirm);content.Children.Add(export);
   if(preview.Rows.Count==0){content.Children.Add(Label(preview.ExistingCodes.Count>0?"本次没有需要新建的商品，可返回销售订单。":"请先返回订单生成商品编码。"));return;}
   Table(preview.Rows.Select(ProductMap).ToList(),r=>{var row=preview.Rows.Single(p=>p.Input.Code==r["商品编码"]);Detail("商品资料 · "+row.Input.Code,string.Join("\n\n",ProductMap(row).Select(p=>p.Key+"："+p.Value)),null,()=>EditProductInformation(row,ctx),"修改商品资料");});
  }
  static Dictionary<string,string> ProductMap(ProductInfoRow row){var p=row.Input;return new Dictionary<string,string>{{"商品编码",p.Code},{"商品名称",p.Name},{"商品类别编码",p.ProductClass},{"单位",p.Unit},{"税率",p.Tax},{"默认仓库",p.Warehouse},{"可为子件",p.Subpart},{"可自制",p.SelfMade},{"可销售",p.Sale},{"可采购",p.Purchase},{"镜架名称参考",row.FrameReference},{"镜片原文",row.Lens},{"名称核对依据",p.NameBasis},{"来源行",row.SourceLines},{"待处理",string.Join("；",row.Issues)}};}
  void EditProductInformation(ProductInfoRow row,OrderContext ctx){var copy=PriceParser.Json.Deserialize<ProductInput>(PriceParser.Json.Serialize(row.Input));var choices=new Dictionary<string,List<string>>();if(ctx.MaterialTemplate!=null){choices["ProductClass"]=ctx.MaterialTemplate.Options("parent.number");choices["Unit"]=ctx.MaterialTemplate.Options("baseunitid.name");choices["Warehouse"]=ctx.MaterialTemplate.Options("stockid.name");}foreach(string f in new[]{"Subpart","SelfMade","Sale","Purchase"})choices[f]=new List<string>{"是","否"};
   if(EditFields("商品资料 · "+row.Input.Code,copy,new[]{new[]{"Name","商品名称（须与报关名称一致）"},new[]{"NameBasis","商品名称核对依据（修改名称时须同时填写）"},new[]{"ProductClass","商品类别编码"},new[]{"Unit","计量单位（须与销售订单一致）"},new[]{"Tax","销项税率 %"},new[]{"Warehouse","默认仓库"},new[]{"Subpart","可为子件"},new[]{"SelfMade","可自制"},new[]{"Sale","可销售"},new[]{"Purchase","可采购"}},choices)){
    if(copy.Name!=row.Input.Name&&copy.NameBasis==row.Input.NameBasis)copy.NameBasis="";AccountFlow.SetProducts(currentDraft,new[]{copy});currentDraft.ProductReviewHash="";currentDraft.ProductReviewedAt="";currentDraft.ProductReviewedBy="";store.SaveDraft(currentDraft);ProductInformation();
   }
  }
 }
}
