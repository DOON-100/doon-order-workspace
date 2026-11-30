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
   Heading("商品信息表",AccountFlow.Name(currentDraft.Account)+" · 自动生成 "+preview.Rows.Count+" 个商品");
   var actions=new WrapPanel();content.Children.Add(actions);actions.Children.Add(Btn("上一步：销售订单",Orders));actions.Children.Add(Btn("下一步：四文件下载",DownloadHub));actions.Children.Add(Btn("商品模板设置",TemplateSettings));AccountSelector(ProductInformation);
   if(preview.ExistingCodes.Count>0)content.Children.Add(Label("以下编码在本地导入清单已存在，不重复新建，也不改写原名称：\n"+string.Join("\n",preview.ExistingCodes)));
   if(preview.Issues.Count>0)content.Children.Add(Label(string.Join("\n",preview.Issues)));
   var export=Btn("下载"+AccountFlow.Name(currentDraft.Account)+"商品信息表",()=>DownloadFiles(new[]{currentDraft.Account},"material",new Dictionary<string,string>(),new Dictionary<string,string>{{currentDraft.Account,preview.Fingerprint}}));export.IsEnabled=preview.Ready;content.Children.Add(export);
   if(preview.Rows.Count==0){content.Children.Add(Label(preview.ExistingCodes.Count>0?"本次没有需要新建的商品，可返回销售订单。":"请先返回订单生成商品编码。"));return;}
   Table(preview.Rows.Select(ProductMap).ToList(),r=>{var row=preview.Rows.Single(p=>p.Input.Code==r["商品编码"]);Detail("商品资料 · "+row.Input.Code,string.Join("\n\n",ProductMap(row).Select(p=>p.Key+"："+p.Value)),null,()=>EditProductInformation(row,ctx),"修改商品资料");});
  }
  static Dictionary<string,string> ProductMap(ProductInfoRow row){var p=row.Input;return new Dictionary<string,string>{{"商品编码",p.Code},{"商品名称",p.Name},{"商品类别编码",p.ProductClass},{"原单数量",PriceParser.Num(row.OriginalQty)},{"损耗数量",PriceParser.Num(row.LossQty)},{"对应订单数量",PriceParser.Num(row.Quantity)},{"损耗依据",row.LossEvidence},{"单位",p.Unit},{"税率",p.Tax},{"默认仓库",p.Warehouse},{"可为子件",p.Subpart},{"可自制",p.SelfMade},{"可销售",p.Sale},{"可采购",p.Purchase},{"镜架名称参考",row.FrameReference},{"镜片原文",row.Lens},{"名称核对依据",p.NameBasis},{"来源行",row.SourceLines},{"待处理",string.Join("；",row.Issues)}};}
  void EditProductInformation(ProductInfoRow row,OrderContext ctx){var copy=PriceParser.Json.Deserialize<ProductInput>(PriceParser.Json.Serialize(row.Input));var choices=new Dictionary<string,List<string>>();if(ctx.MaterialTemplate!=null){choices["ProductClass"]=ctx.MaterialTemplate.Options("parent.number");choices["Unit"]=ctx.MaterialTemplate.Options("baseunitid.name");choices["Warehouse"]=ctx.MaterialTemplate.Options("stockid.name");}foreach(string f in new[]{"Subpart","SelfMade","Sale","Purchase"})choices[f]=new List<string>{"是","否"};
   if(EditFields("商品资料 · "+row.Input.Code,copy,new[]{new[]{"Name","商品名称（须与报关名称一致）"},new[]{"NameBasis","商品名称核对依据（修改名称时须同时填写）"},new[]{"ProductClass","商品类别编码"},new[]{"Unit","计量单位（须与销售订单一致）"},new[]{"Tax","销项税率 %"},new[]{"Warehouse","默认仓库"},new[]{"Subpart","可为子件"},new[]{"SelfMade","可自制"},new[]{"Sale","可销售"},new[]{"Purchase","可采购"}},choices)){
    if(copy.Name!=row.Input.Name){copy.AutoName=false;if(copy.NameBasis==row.Input.NameBasis)copy.NameBasis="";}AccountFlow.SetProducts(currentDraft,new[]{copy});currentDraft.ProductReviewHash="";currentDraft.ProductReviewedAt="";currentDraft.ProductReviewedBy="";store.SaveDraft(currentDraft);ProductInformation();
   }
  }
 }
}
